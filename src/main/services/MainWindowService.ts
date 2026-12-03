import { randomUUID } from 'node:crypto'
import path from 'path'

import { optimizer } from '@electron-toolkit/utils'
import type { BrowserWindow } from 'electron'
import { app, dialog, nativeImage, nativeTheme, shell } from 'electron'

import { application } from '@application'
import { loggerService } from '@logger'
import { installDevtoolsExtensions } from '@main/core/devtools'
import { BaseService, Emitter, type Event, Injectable, Phase, ServicePhase } from '@main/core/lifecycle'
import { isLinux, isMac, isWin } from '@main/core/platform'
import { isAppRendererUrl } from '@main/core/security/validateSender'
import { getWindowRenderer, wasMainWindowRetained } from '@main/core/window/MainWindowContent'
import { WindowType } from '@main/core/window/types'
import { isMiniAppPartition } from '@main/features/miniApp/runtime/partition'
import { t } from '@main/i18n'
import { openTabInMainWindow, resetMainRendererTabAttachDelivery } from '@main/services/mainWindowNavigation'
import {
  AgentDevPreviewRequestPolicy,
  AgentHtmlArtifactRequestPolicy,
  isAllowedAgentDevPreviewEntryUrl,
  isAllowedAgentHtmlArtifactEntryUrl
} from '@main/utils/agentWebviewRequest'
import { isAllowedHtmlArtifactRequest } from '@main/utils/htmlArtifactRequest'
import { getWindowsBackgroundMaterial, replaceDevtoolsFont } from '@main/utils/windowUtil'
import { IpcChannel } from '@shared/IpcChannel'
import type { MainWindowInitData } from '@shared/types/mainWindow'
import { normalizeBrowserEntryUrl, normalizeBrowserUrl } from '@shared/utils/browserUrl'
import { HTML_ARTIFACT_PREVIEW_DATA_URL_PREFIX, HTML_ARTIFACT_PREVIEW_PARTITION } from '@shared/utils/htmlArtifact'
import { getWebviewPartition, getWebviewSecurityProfile, WebviewSecurityProfile } from '@shared/utils/webviewSecurity'
import { MIN_WINDOW_HEIGHT, MIN_WINDOW_WIDTH } from '@shared/utils/window'

import iconPath from '../../../build/icon.png?asset'
import { isSafeExternalUrl } from '../utils/externalUrlSafety'
import { contextMenu } from './ContextMenu'
import { getBusinessSession, getProfilePartitionSession, getScopedProfilePartitionSession } from './profileSession'

const logger = loggerService.withContext('MainWindowService')

// Create nativeImage for Linux window icon (required for Wayland)
const linuxIcon = isLinux ? nativeImage.createFromPath(iconPath) : undefined

@Injectable('MainWindowService')
@ServicePhase(Phase.WhenReady)
export class MainWindowService extends BaseService {
  private readonly _onMainWindowCreated: Emitter<BrowserWindow>
  public readonly onMainWindowCreated: Event<BrowserWindow>

  private readonly externalWebsiteCleanups = new Set<() => void>()

  // Direct BrowserWindow reference, kept in sync with WindowManager's lifecycle
  // events (onWindowCreatedByType / onWindowDestroyedByType). External callers
  // should NOT touch this field — use WindowManager.broadcastToType() / showMainWindow()
  // / getWindowsByType().
  private mainWindow: BrowserWindow | null = null
  private lastRendererProcessCrashTime: number = 0
  private readonly agentDevPreviewRequestPolicy = new AgentDevPreviewRequestPolicy()
  private readonly agentHtmlArtifactRequestPolicy = new AgentHtmlArtifactRequestPolicy()
  /**
   * Armed only between onReady and the initial window's ready-to-show:
   * launch-to-tray suppresses exactly one show — the process's first Main
   * window. Runtime rebuilds (showMainWindow with init data) always show.
   */
  private suppressInitialLaunchShow = false
  private architectureWarningShown = false

  /**
   * Stable, account-scoped partition for the business main renderer. Derived from
   * the active profile root so the same account reuses one session across
   * same-process relogins, and a different account gets an isolated session. This
   * is preferred over mutating `app.setPath('sessionData')` after the default
   * session has been used — the partition is assigned at window creation.
   */
  // 原命名 partition 改为显式账号 sessionData 路径，避免 Electron 缓存登录前的存储根。
  private getMainWindowSession(): Electron.Session {
    return getBusinessSession()
  }

  constructor() {
    super()
    this._onMainWindowCreated = this.registerDisposable(new Emitter<BrowserWindow>())
    this.onMainWindowCreated = (listener) => {
      const disposable = this._onMainWindowCreated.event(listener)
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        try {
          listener(this.mainWindow)
        } catch (error) {
          // Keep replay semantics aligned with Emitter.fire(): one listener must not break service init.
          logger.error('Failed to replay main window listener', error as Error)
        }
      }
      return disposable
    }
  }

  protected async onInit() {
    const windowManager = application.get('WindowManager')
    this.setupHtmlArtifactPreviewSession()
    this.setupAgentWebviewSessions()
    this.setupSpellCheck()

    this.registerDisposable(() => {
      for (const cleanup of this.externalWebsiteCleanups) cleanup()
    })
    this.registerDisposable(
      windowManager.onWindowCreated(({ type, window }) => {
        if (type !== WindowType.Main) this.setupExternalWebsiteHandlers(window)
      })
    )

    // Wire business listeners onto fresh main windows. Reuse paths (singleton reopen)
    // do not fire onWindowCreatedByType — by design, since listeners are already attached.
    this.registerDisposable(
      windowManager.onWindowCreatedByType(WindowType.Main, ({ window }) => {
        this.mainWindow = window
        this.setupMainWindow(window)
        this._onMainWindowCreated.fire(window)
        // Tab attach delivery is only valid while the renderer's listener is
        // mounted; a reload or crash tears it down. Mirrors ProtocolService's
        // readiness reset wiring.
        getWindowRenderer(window)?.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
          if (isMainFrame && !isInPlace) resetMainRendererTabAttachDelivery()
        })
        getWindowRenderer(window)?.on('render-process-gone', resetMainRendererTabAttachDelivery)
      })
    )
    this.registerDisposable(
      windowManager.onWindowDestroyedByType(WindowType.Main, () => {
        this.mainWindow = null
        // Destroyed-before-ready leaves the launch flag armed; clear it so the
        // next rebuild is not suppressed. Also drops tab delivery readiness
        // (queue is kept — it flushes into the next ready renderer).
        this.suppressInitialLaunchShow = false
        resetMainRendererTabAttachDelivery()
      })
    )

    this.registerWindowShortcuts()
    this.registerContextMenu()
    this.registerIpcHandlers()
    this.registerActivateHandler()
    this.registerSecondInstanceHandler()
  }

  private registerWindowShortcuts() {
    const handler = (_: Electron.Event, window: BrowserWindow) => {
      optimizer.watchWindowShortcuts(window)
    }
    app.on('browser-window-created', handler)
    this.registerDisposable(() => app.removeListener('browser-window-created', handler))
  }

  private registerContextMenu() {
    // App-level so every webContents gets the menu — the main window's own
    // (web-contents-created fires during BrowserWindow construction, before
    // onWindowCreatedByType) and all webviews like miniapp. Must stay a single
    // registration here: a per-window one would stack one app listener per
    // singleton main-window rebuild and pop duplicate menus.
    const handler = (_: Electron.Event, webContents: Electron.WebContents) => {
      contextMenu.contextMenu(webContents)
    }
    app.on('web-contents-created', handler)
    this.registerDisposable(() => app.removeListener('web-contents-created', handler))
  }

  protected async onReady() {
    // Mac: when launching into tray, suppress the Dock icon up-front by telling
    // WindowManager that Main-type windows do not contribute to Dock visibility.
    // WindowManager reads this override when the first Main window is created
    // (in createWindow's trailing updateDockVisibility), so the Dock is hidden
    // from the moment the app finishes launching.
    const isLaunchToTray = application.get('PreferenceService').get('app.tray.on_launch')
    if (isLaunchToTray) {
      application.get('WindowManager').behavior.setMacShowInDockByType(WindowType.Main, false)
      // Suppress only the process-launch window; runtime rebuilds must show.
      this.suppressInitialLaunchShow = true
    }

    // Dev-only: load DevTools extensions before the main window's page loads so
    // they attach to it. Fire-and-forget — a slow/failed install (React DevTools
    // may download on first run) must never delay window creation. No-op in prod.
    void installDevtoolsExtensions()

    this.openMainWindow()
  }

  private requireMainWindow(): BrowserWindow {
    const mainWindow = this.mainWindow
    if (!mainWindow || mainWindow.isDestroyed()) {
      throw new Error('Main window does not exist or has been destroyed')
    }
    return mainWindow
  }

  private registerActivateHandler() {
    // showMainWindow's fallback re-opens via WindowManager when the previous window
    // has been destroyed; reuse path falls through to focus + restore.
    const handler = () => this.showMainWindow()
    app.on('activate', handler)
    this.registerDisposable(() => app.removeListener('activate', handler))
  }

  private registerSecondInstanceHandler() {
    // Protocol URL dispatch is handled by ProtocolService on the same event.
    // Multiple listeners on 'second-instance' are intentional: ProtocolService
    // dispatches the URL, MainWindowService restores the window.
    // const handler = () => this.showMainWindow()
    // MEA:second-instance-window-reveal 协议处理器自行决定焦点，避免 OAuth 回调额外显示窗口。
    const handler = (_event: Electron.Event, argv: string[]) => {
      if (argv.some((arg) => /^[a-z][a-z\d+.-]*:\/\//i.test(arg))) return
      this.showMainWindow()
    }
    app.on('second-instance', handler)
    this.registerDisposable(() => app.removeListener('second-instance', handler))
  }

  private registerIpcHandlers() {
    this.ipcHandle(IpcChannel.App_QuoteToMain, (event, text: string) => {
      this.quoteToMainWindow(text, event.sender)
    })
  }

  /** Set the main window's minimum size (window.main.set_minimum_size). */
  public setMainWindowMinimumSize(width: number, height: number): void {
    this.requireMainWindow().setMinimumSize(width, height)
  }

  /** Reset the main window's minimum size, growing it back if it shrank below the floor. */
  public resetMainWindowMinimumSize(): void {
    const mainWindow = this.requireMainWindow()
    mainWindow.setMinimumSize(MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT)
    const [width, height] = mainWindow.getSize() ?? [MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT]
    if (width < MIN_WINDOW_WIDTH) {
      mainWindow.setSize(MIN_WINDOW_WIDTH, height)
    }
  }

  /** Reload the main window if present (read at call time for singleton-reopen safety). */
  public reloadMainWindow(): void {
    getWindowRenderer(this.mainWindow)?.reload()
  }

  /** Start the native close flow when `windowId` identifies the current main window. */
  public requestClose(windowId: string): boolean {
    const mainWindow = this.mainWindow
    if (!mainWindow || mainWindow.isDestroyed()) return false
    if (application.get('WindowManager').getWindowId(mainWindow) !== windowId) return false

    mainWindow.close()
    return true
  }

  /**
   * Open the main window via WindowManager.
   * Singleton lifecycle: reuses an existing main window if present (show + focus),
   * otherwise constructs a fresh one. Dynamic options (theme-driven
   * backgroundColor / titleBarOverlay / backgroundMaterial / Linux frame and
   * icon, zoom factor) are injected here at the call site, since the registry
   * only carries static defaults. Position/size are restored by WindowManager
   * (rememberBounds), not injected here.
   */
  private openMainWindow(initData?: MainWindowInitData): void {
    const preferenceService = application.get('PreferenceService')
    const windowManager = application.get('WindowManager')

    const windowsBackgroundMaterial = getWindowsBackgroundMaterial()
    let mainWindowBackgroundColor: string | undefined
    if (!isMac && !windowsBackgroundMaterial) {
      mainWindowBackgroundColor = nativeTheme.shouldUseDarkColors ? '#181818' : '#FFFFFF'
    }

    // onWindowCreatedByType fires synchronously during open() on fresh-create,
    // and does nothing on singleton reuse (where this.mainWindow is already set).
    windowManager.open(WindowType.Main, {
      initData,
      options: {
        darkTheme: nativeTheme.shouldUseDarkColors,
        ...(isLinux && {
          frame: preferenceService.get('app.use_system_title_bar'),
          icon: linuxIcon
        }),
        ...(windowsBackgroundMaterial ? { backgroundMaterial: windowsBackgroundMaterial } : {}),
        ...(mainWindowBackgroundColor ? { backgroundColor: mainWindowBackgroundColor } : {}),
        webPreferences: {
          zoomFactor: preferenceService.get('app.zoom_factor'),
          session: this.getMainWindowSession()
        }
      }
    })
  }

  private setupMainWindow(mainWindow: BrowserWindow) {
    // Position/size are restored declaratively by WindowManager (rememberBounds);
    // re-apply the saved maximized state here, on our own show schedule (tray
    // launch defers it to first show — see setupMaximize).
    const saved = application.get('WindowManager').peekWindowBounds(WindowType.Main)
    if (!wasMainWindowRetained(mainWindow)) this.setupMaximize(mainWindow, saved?.isMaximized ?? false)

    this.setupWebviewSecurityProfiles(mainWindow)
    this.setupWindowEvents(mainWindow)
    this.setupWebContentsHandlers(mainWindow)
    this.setupWindowLifecycleEvents(mainWindow)
    this.setupMainWindowMonitor(mainWindow)
    const contents = getWindowRenderer(mainWindow)
    if (contents) replaceDevtoolsFont(contents)
    // Content loading is handled by WindowManager via the registry's htmlPath.
  }

  /**
   * Spell check is preference-driven and not window-scoped: `defaultSession` is shared by
   * every app window, so it converges once here and on every subsequent preference change.
   * Miniapp webviews live in their own partition and reconcile themselves.
   */
  private setupSpellCheck() {
    const preferenceService = application.get('PreferenceService')
    const apply = () => {
      try {
        const enabled = preferenceService.get('app.spell_check.enabled')
        const languages = preferenceService.get('app.spell_check.languages')
        const sessions = [this.getMainWindowSession()]
        for (const target of sessions) {
          target.setSpellCheckerEnabled(enabled)
          if (enabled && languages.length > 0) {
            target.setSpellCheckerLanguages(languages)
          }
        }
      } catch (error) {
        logger.error('Failed to apply spell check settings:', error as Error)
      }
    }
    apply()
    this.registerDisposable(
      preferenceService.subscribeMultipleChanges(['app.spell_check.enabled', 'app.spell_check.languages'], apply)
    )
  }

  private setupMainWindowMonitor(mainWindow: BrowserWindow) {
    const contents = getWindowRenderer(mainWindow)
    contents?.on('render-process-gone', (_, details) => {
      logger.error(`Renderer process crashed with: ${JSON.stringify(details)}`)
      // A window being torn down can report its renderer gone after the webContents is
      // destroyed, where reload() throws and hides the real crash behind a dialog.
      if (mainWindow.isDestroyed() || !contents || contents.isDestroyed()) return
      const currentTime = Date.now()
      const lastCrashTime = this.lastRendererProcessCrashTime
      this.lastRendererProcessCrashTime = currentTime
      if (currentTime - lastCrashTime > 60 * 1000) {
        // 如果大于1分钟，则重启渲染进程
        contents.reload()
      } else {
        // 如果小于1分钟，则退出应用, 可能是连续crash，需要退出应用
        application.forceExit(1)
      }
    })
  }

  private setupMaximize(mainWindow: BrowserWindow, isMaximized: boolean) {
    if (isMaximized) {
      // 如果是从托盘启动，则需要延迟最大化，否则显示的就不是重启前的最大化窗口了
      application.get('PreferenceService').get('app.tray.on_launch')
        ? mainWindow.once('show', () => {
            mainWindow.maximize()
          })
        : mainWindow.maximize()
    }
  }

  private setupHtmlArtifactPreviewSession() {
    this.setupRestrictedWebviewSession(HTML_ARTIFACT_PREVIEW_PARTITION, ({ url }) => isAllowedHtmlArtifactRequest(url))
  }

  private setupAgentWebviewSessions() {
    this.setupRestrictedWebviewSession(
      getWebviewPartition(WebviewSecurityProfile.AgentBrowser),
      ({ url, resourceType }) => {
        if (url === 'about:blank') return true
        const protocol = new URL(url).protocol
        if (resourceType !== 'mainFrame' && ['data:', 'blob:', 'ws:', 'wss:'].includes(protocol)) return true
        normalizeBrowserUrl(url)
        return true
      },
      undefined,
      true
    )
    this.setupRestrictedWebviewSession(
      getWebviewPartition(WebviewSecurityProfile.AgentDevPreview),
      (details) => this.agentDevPreviewRequestPolicy.isAllowed(details),
      () => this.agentDevPreviewRequestPolicy.clear()
    )
    this.setupRestrictedWebviewSession(
      getWebviewPartition(WebviewSecurityProfile.AgentHtmlArtifact),
      (details) => this.agentHtmlArtifactRequestPolicy.isAllowed(details),
      () => this.agentHtmlArtifactRequestPolicy.clear()
    )
  }

  private setupRestrictedWebviewSession(
    partition: string,
    isAllowed: (details: Electron.OnBeforeRequestListenerDetails) => boolean | Promise<boolean>,
    clearPolicy?: () => void,
    allowDownloads = false
  ) {
    const restrictedSession = getProfilePartitionSession(partition)
    const handleWillDownload = (event: Electron.Event) => event.preventDefault()
    const userAgent = restrictedSession
      .getUserAgent()
      .replace(/CherryStudio\/\S+\s/, '')
      .replace(/Electron\/\S+\s/, '')

    restrictedSession.setUserAgent(userAgent)
    restrictedSession.setPermissionCheckHandler(() => false)
    restrictedSession.setPermissionRequestHandler((_, __, callback) => callback(false))
    if (!allowDownloads) restrictedSession.on('will-download', handleWillDownload)
    restrictedSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
      try {
        const result = isAllowed(details)
        if (typeof result === 'boolean') {
          callback({ cancel: !result })
          return
        }
        void result.then(
          (allowed) => callback({ cancel: !allowed }),
          () => callback({ cancel: true })
        )
      } catch {
        callback({ cancel: true })
      }
    })

    this.registerDisposable(() => {
      restrictedSession.setPermissionCheckHandler(null)
      restrictedSession.setPermissionRequestHandler(null)
      restrictedSession.removeListener('will-download', handleWillDownload)
      restrictedSession.webRequest.onBeforeRequest(null)
      clearPolicy?.()
    })
  }

  private isBrowserEntryUrl(url: string): boolean {
    try {
      normalizeBrowserUrl(url)
      return true
    } catch {
      return false
    }
  }

  private setupWebviewSecurityProfiles(mainWindow: BrowserWindow) {
    const previewSession = getProfilePartitionSession(HTML_ARTIFACT_PREVIEW_PARTITION)
    const agentBrowserSession = getProfilePartitionSession(getWebviewPartition(WebviewSecurityProfile.AgentBrowser))
    const agentDevSession = getProfilePartitionSession(getWebviewPartition(WebviewSecurityProfile.AgentDevPreview))
    const agentArtifactSession = getProfilePartitionSession(
      getWebviewPartition(WebviewSecurityProfile.AgentHtmlArtifact)
    )

    getWindowRenderer(mainWindow)?.on('will-attach-webview', (event, webPreferences, params) => {
      const securityProfile = getWebviewSecurityProfile(params.partition ?? '')
      // Mini app partitions carry their own gate (installMiniAppWebviewHost) and the
      // shared `persist:webview` lockdown lives in WebviewService.attachWebviewPreload.
      if (!securityProfile) {
        if (!isMiniAppPartition(params.partition)) event.preventDefault()
        return
      }
      if (securityProfile === WebviewSecurityProfile.MiniApp) return

      if (
        (securityProfile === WebviewSecurityProfile.AgentBrowser &&
          // params.src !== 'about:blank' &&
          params.src !== '' &&
          params.src !== 'about:blank' &&
          !this.isBrowserEntryUrl(params.src)) ||
        (securityProfile === WebviewSecurityProfile.HtmlArtifactPreview &&
          !params.src.startsWith(HTML_ARTIFACT_PREVIEW_DATA_URL_PREFIX)) ||
        (securityProfile === WebviewSecurityProfile.AgentDevPreview && !isAllowedAgentDevPreviewEntryUrl(params.src)) ||
        (securityProfile === WebviewSecurityProfile.AgentHtmlArtifact &&
          !isAllowedAgentHtmlArtifactEntryUrl(params.src))
      ) {
        event.preventDefault()
        return
      }

      const scopedSession = getScopedProfilePartitionSession(params.partition)
      if (scopedSession) webPreferences.session = scopedSession
      if (securityProfile === WebviewSecurityProfile.HtmlArtifactPreview) {
        delete webPreferences.preload
      } else {
        webPreferences.preload = application.getPath('feature.webview.preload_file')
      }
      webPreferences.nodeIntegration = false
      webPreferences.nodeIntegrationInSubFrames = false
      webPreferences.contextIsolation = true
      webPreferences.sandbox = true
      webPreferences.webSecurity = true
      webPreferences.allowRunningInsecureContent = false
      webPreferences.safeDialogs = true
      if (securityProfile === WebviewSecurityProfile.AgentBrowser) webPreferences.enableBlinkFeatures = 'WebMCP'
    })

    getWindowRenderer(mainWindow)?.on('did-attach-webview', (_, webContents) => {
      if (
        webContents.session === agentBrowserSession ||
        webContents.session === agentDevSession ||
        webContents.session === agentArtifactSession
      ) {
        webContents.on('destroyed', () => {
          this.agentDevPreviewRequestPolicy.forget(webContents.id)
          this.agentHtmlArtifactRequestPolicy.forget(webContents.id)
        })
        return
      }
      if (webContents.session !== previewSession) return

      webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      webContents.on('will-navigate', (event, url) => {
        if (!url.startsWith(HTML_ARTIFACT_PREVIEW_DATA_URL_PREFIX)) {
          event.preventDefault()
        }
      })
    })
  }

  private async showArchitectureWarning(mainWindow: BrowserWindow) {
    if (!isMac || !app.runningUnderARM64Translation || this.architectureWarningShown) return
    this.architectureWarningShown = true

    await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      message: t('dialog.architecture_mismatch.title'),
      detail: t('dialog.architecture_mismatch.detail'),
      buttons: [t('dialog.architecture_mismatch.later')],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    })
  }

  private setupWindowEvents(mainWindow: BrowserWindow) {
    mainWindow.once('show', () => {
      void this.showArchitectureWarning(mainWindow).catch((error) => {
        logger.error('Failed to show architecture warning or open download page', error)
      })
    })

    mainWindow.once('ready-to-show', () => {
      const preferenceService = application.get('PreferenceService')
      getWindowRenderer(mainWindow)?.setZoomFactor(preferenceService.get('app.zoom_factor'))

      // showMode is 'manual' for the main window — first show is owned here.
      // Launch-to-tray suppresses only the process's initial window (armed in
      // onReady, consumed once); runtime rebuilds must always become visible.
      const suppressShow = this.suppressInitialLaunchShow
      this.suppressInitialLaunchShow = false
      if (!suppressShow) {
        //[mac]hacky-fix: quickAssistant set visibleOnFullScreen:true will cause dock icon disappeared
        void app.dock?.show()
        mainWindow.show()
      }
    })

    // Workaround for electron#10572: zoom factor resets to the cached value when
    // the main window is resized after navigating to a new route. Re-apply the
    // user-configured zoom factor on every resize / restore so the page does not
    // visibly snap to the wrong scale.
    mainWindow.on('will-resize', () => {
      getWindowRenderer(mainWindow)?.setZoomFactor(application.get('PreferenceService').get('app.zoom_factor'))
    })

    mainWindow.on('restore', () => {
      getWindowRenderer(mainWindow)?.setZoomFactor(application.get('PreferenceService').get('app.zoom_factor'))
    })

    // Windows: opacity is zeroed by minimize-to-tray; restore on show/restore for taskbar/Alt-Tab paths bypassing showMainWindow.
    if (isWin) {
      const restoreOpacity = () => {
        if (!mainWindow.isDestroyed()) {
          mainWindow.setOpacity(1)
          mainWindow.setSkipTaskbar(false)
        }
      }
      mainWindow.on('restore', restoreOpacity)
      mainWindow.on('show', restoreOpacity)
    }

    // `will-resize` only fires on Win & Mac; Linux uses `resize` instead (which
    // can cause UI flicker but is the only available signal).
    if (isLinux) {
      mainWindow.on('resize', () => {
        getWindowRenderer(mainWindow)?.setZoomFactor(application.get('PreferenceService').get('app.zoom_factor'))
      })
    }
  }

  async openWebsite(url: string, external = false): Promise<void> {
    if (!isSafeExternalUrl(url)) {
      logger.warn('Blocked website URL with an unsupported scheme')
      return
    }
    const parsed = new URL(url)
    if (
      !external &&
      ['http:', 'https:'].includes(parsed.protocol) &&
      application.get('PreferenceService').get('app.browser.open_links_in_browser')
    ) {
      this.openBrowserTab(url)
      return
    }
    await shell.openExternal(url)
  }

  openBrowserTab(url: string): void {
    const normalized = normalizeBrowserEntryUrl(url)
    openTabInMainWindow({
      id: randomUUID(),
      type: 'route',
      url: `/app/browser?${new URLSearchParams({ url: normalized })}`,
      title: new URL(normalized).hostname
    })
  }

  private setupExternalWebsiteHandlers(window: BrowserWindow) {
    const contents = window.webContents
    const openWebsite = (url: string) => {
      void this.openWebsite(url).catch((error) => logger.warn('Failed to open website', { error }))
    }
    contents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('http:') || url.startsWith('https:')) openWebsite(url)
      return { action: 'deny' }
    })
    const navigate = (_event: Electron.Event, url: string) => {
      if (!url.startsWith('http:') && !url.startsWith('https:')) return
      const currentUrl = contents.getURL()
      if (currentUrl && new URL(url).origin !== new URL(currentUrl).origin) openWebsite(url)
    }
    contents.on('will-navigate', navigate)
    const dispose = () => {
      this.externalWebsiteCleanups.delete(dispose)
      window.removeListener('closed', dispose)
      contents.removeListener('will-navigate', navigate)
      if (!contents.isDestroyed()) contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    }
    this.externalWebsiteCleanups.add(dispose)
    window.once('closed', dispose)
  }

  private setupWebContentsHandlers(mainWindow: BrowserWindow) {
    // Fix for Electron bug where zoom resets during in-page navigation (route changes)
    // This complements the resize-based workaround by catching navigation events
    getWindowRenderer(mainWindow)?.on('did-navigate-in-page', () => {
      getWindowRenderer(mainWindow)?.setZoomFactor(application.get('PreferenceService').get('app.zoom_factor'))
    })

    getWindowRenderer(mainWindow)?.on('will-navigate', (event, url) => {
      // In-app navigation (dev-server origin, or a packaged page under the app root).
      if (isAppRendererUrl(url)) {
        return
      }

      event.preventDefault()
      if (isSafeExternalUrl(url)) {
        void this.openWebsite(url).catch((error) => logger.warn('Failed to open website', { error }))
      } else {
        logger.warn(`Blocked navigation to untrusted URL scheme: ${url}`)
      }
    })

    getWindowRenderer(mainWindow)?.setWindowOpenHandler((details) => {
      const { url } = details

      const oauthProviderUrls = [
        'https://account.siliconflow.cn/oauth',
        'https://cloud.siliconflow.cn/bills',
        'https://cloud.siliconflow.cn/expensebill',
        'https://console.inferera.com/token',
        'https://console.inferera.com/topup',
        'https://console.inferera.com/statistics',
        'https://dash.302.ai/sso/login',
        'https://dash.302.ai/charge',
        'https://maas.aiionly.com/login'
      ]

      if (oauthProviderUrls.some((link) => url.startsWith(link))) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            webPreferences: {
              partition: getWebviewPartition(WebviewSecurityProfile.MiniApp),
              ...(getScopedProfilePartitionSession(getWebviewPartition(WebviewSecurityProfile.MiniApp)) && {
                session: getScopedProfilePartitionSession(getWebviewPartition(WebviewSecurityProfile.MiniApp))
              })
            }
          }
        }
      }

      if (url.includes('http://file/')) {
        const fileName = url.replace('http://file/', '')
        if (!fileName) {
          logger.warn('Blocked empty file name in http://file/ URL')
          return { action: 'deny' }
        }
        const storageDir = application.getPath('feature.files.data')
        const filePath = path.resolve(storageDir, fileName)
        // Prevent path traversal: ensure resolved path is within storageDir
        if (!filePath.startsWith(path.resolve(storageDir) + path.sep)) {
          logger.warn(`Blocked path traversal attempt: ${fileName}`)
        } else {
          shell.openPath(filePath).catch((err) => logger.error('Failed to open file:', err))
        }
      } else if (isSafeExternalUrl(details.url)) {
        void this.openWebsite(details.url).catch((error) => logger.warn('Failed to open website', { error }))
      } else {
        logger.warn(`Blocked shell.openExternal for untrusted URL scheme: ${details.url}`)
      }

      return { action: 'deny' }
    })
  }

  private setupWindowLifecycleEvents(mainWindow: BrowserWindow) {
    mainWindow.on('close', (event) => {
      // 如果已经触发退出，直接放行窗口关闭
      if (application.isQuitting) {
        return
      }

      // 托盘及关闭行为设置
      const preferenceService = application.get('PreferenceService')
      const isShowTray = preferenceService.get('app.tray.enabled')
      const isTrayOnClose = preferenceService.get('app.tray.on_close')

      // 没有开启托盘，或者开启了托盘，但设置了直接关闭，应执行直接退出
      if (!isShowTray || (isShowTray && !isTrayOnClose)) {
        // 如果是Windows或Linux，直接退出
        // mac按照系统默认行为，不退出
        if (isWin || isLinux) {
          return application.quit()
        }
      }

      /**
       * 上述逻辑以下:
       * win/linux: 是"开启托盘+设置关闭时最小化到托盘"的情况
       * mac: 任何情况都会到这里，因此需要单独处理mac
       */

      if (!mainWindow.isFullScreen()) {
        event.preventDefault()
      }

      // macOS close-to-tray: opt Main windows out of Dock contribution BEFORE hiding.
      // This tells WindowManager "the app is now in tray mode" so the Dock icon goes
      // away too. Unlike the previous hard-coded app.dock?.hide(), this cooperates
      // with multi-window scenarios: if a SubWindow (or any other Dock-contributing
      // window) is still alive, it will keep the Dock visible. The override is lifted
      // in showMainWindow/toggleMainWindow when the user brings Main back.
      if (isMac && isTrayOnClose) {
        application.get('WindowManager').behavior.setMacShowInDockByType(WindowType.Main, false)
      }

      // Windows: minimize() refocuses previous window unlike hide(); opacity 0 suppresses animation.
      if (isWin) {
        this.minimizeToTrayOnWindows(mainWindow)
        return
      }

      mainWindow.hide()
    })
    // No 'closed' handler — WM emits onWindowDestroyedByType which clears this.mainWindow.
  }

  public showMainWindow(initData?: MainWindowInitData) {
    // Lift any close-to-tray override so the Dock icon reappears as the user
    // brings the main window back. Idempotent when the app is not currently
    // in tray mode — WM deduplicates via its dockShouldBeVisible flag.
    application.get('WindowManager').behavior.setMacShowInDockByType(WindowType.Main, true)

    const mainWindow = this.mainWindow
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) {
        // Windows: restore opacity before restore() to avoid flash; listeners cover out-of-band restores.
        if (isWin) {
          mainWindow.setOpacity(1)
          mainWindow.setSkipTaskbar(false)
        }
        mainWindow.restore()
        mainWindow.focus()
        this.pushMainWindowInitData(initData)
        return
      }

      /**
       * [Linux] Special handling for window activation
       * When the window is visible but covered by other windows, simply calling show() and focus()
       * is not enough to bring it to the front. We need to hide it first, then show it again.
       * This mimics the "close to tray and reopen" behavior which works correctly.
       */
      if (isLinux && mainWindow.isVisible() && !mainWindow.isFocused()) {
        mainWindow.hide()
        setImmediate(() => {
          // Re-check through the field — the window may have been destroyed
          // between hide() and this tick (e.g. user quit via tray).
          const w = this.mainWindow
          if (w && !w.isDestroyed()) {
            w.show()
            w.focus()
          }
        })
        this.pushMainWindowInitData(initData)
        return
      }

      // Windows uses this toggle to raise covered windows. On macOS it briefly hides the window
      // and Dock while transforming the process type; Linux compositors also handle it poorly.
      if (isWin) {
        mainWindow.setVisibleOnAllWorkspaces(true)
      }

      /**
       * [macOS] After being closed in fullscreen, the fullscreen behavior will become strange when window shows again
       * So we need to set it to FALSE explicitly.
       * althougle other platforms don't have the issue, but it's a good practice to do so
       *
       *  Check if window is visible to prevent interrupting fullscreen state when clicking dock icon
       */
      if (mainWindow.isFullScreen() && !mainWindow.isVisible()) {
        mainWindow.setFullScreen(false)
      }

      mainWindow.show()
      mainWindow.focus()
      if (isWin) {
        mainWindow.setVisibleOnAllWorkspaces(false)
      }
      this.pushMainWindowInitData(initData)
    } else {
      // Singleton: WM creates a fresh window when none exists; openMainWindow re-injects
      // the dynamic options (windowState bounds, theme, zoom) since the registry only carries statics.
      this.openMainWindow(initData)
    }
  }

  private pushMainWindowInitData(initData?: MainWindowInitData) {
    if (!initData) return

    application.get('WindowManager').pushInitDataToType(WindowType.Main, initData)
  }

  public toggleMainWindow() {
    const mainWindow = this.mainWindow
    // should not toggle main window when in full screen
    // but if the main window is close to tray when it's in full screen, we can show it again
    // (it's a bug in macos, because we can close the window when it's in full screen, and the state will be remained)
    if (mainWindow?.isFullScreen() && mainWindow?.isVisible()) {
      return
    }

    // isVisible() true for minimized; focus() can't restore it (opacity 0 on Windows) — treat as hidden.
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()) {
      if (mainWindow.isFocused()) {
        // Same pattern as the close handler when the user opted into tray-close:
        // tell WM to stop counting Main toward Dock visibility BEFORE hiding.
        if (isMac && application.get('PreferenceService').get('app.tray.on_close')) {
          application.get('WindowManager').behavior.setMacShowInDockByType(WindowType.Main, false)
        }

        // Windows: minimize() refocuses previous window; opacity 0 suppresses animation.
        if (isWin) {
          this.minimizeToTrayOnWindows(mainWindow)
        } else {
          mainWindow.hide()
        }
      } else {
        mainWindow.focus()
      }
      return
    }

    this.showMainWindow()
  }

  private minimizeToTrayOnWindows(win: BrowserWindow) {
    win.setOpacity(0)
    win.setSkipTaskbar(true)
    win.minimize()
  }

  /**
   * 引用文本到发起窗口（子窗口）或主窗口
   * @param text 原始文本（未格式化）
   * @param sourceWebContents 发起引用的 webContents（IPC 调用方）。当它属于一个
   *   detached SubWindow（独立标签窗口）时，引用插入该子窗口自己的输入框，避免
   *   内容总是落到主窗口；其余情况（主窗口、selection toolbar 等）保持发往主窗口。
   */
  public quoteToMainWindow(text: string, sourceWebContents?: Electron.WebContents): void {
    // Track the intended landing spot so a failure log names the right window:
    // quotes either go to a detached SubWindow (identified by id) or fall back
    // to the main window — debugging them requires telling the two paths apart.
    let quoteTarget = 'main window'
    try {
      const sourceWindow = this.resolveQuoteSourceWindow(sourceWebContents)
      if (sourceWindow) {
        quoteTarget = `sub window ${sourceWindow.id}`
        // SubWindow already has a composer mounted with the same App_QuoteToMain
        // listener, so sending here inserts the quote into the detached window.
        // Deliberately no Dock-visibility side effects: quoting into a detached
        // window must not undo the user's close-to-tray choice (macOS keeps the
        // Dock icon hidden while Main stays hidden; the tray still shows the app).
        getWindowRenderer(sourceWindow)?.send(IpcChannel.App_QuoteToMain, text)
        return
      }

      this.showMainWindow()

      const mainWindow = this.mainWindow
      if (mainWindow && !mainWindow.isDestroyed()) {
        setTimeout(() => {
          // Re-check at fire time: the window can be destroyed during the 100ms
          // gap (e.g. user quits via tray), and sending to destroyed webContents
          // would throw outside the enclosing try/catch.
          if (!mainWindow.isDestroyed()) {
            getWindowRenderer(mainWindow)?.send(IpcChannel.App_QuoteToMain, text)
          }
        }, 100)
      }
    } catch (error) {
      logger.error(`Failed to quote to ${quoteTarget}:`, error as Error)
    }
  }

  /**
   * Resolve the BrowserWindow that hosts a quote IPC sender, when it is a detached
   * SubWindow. Returns null otherwise — including when that window is already
   * destroyed — so callers need no further liveness check on the result.
   */
  private resolveQuoteSourceWindow(sourceWebContents?: Electron.WebContents): BrowserWindow | null {
    if (!sourceWebContents) return null
    const windowManager = application.get('WindowManager')
    const sourceWindowId = windowManager.getWindowIdByWebContents(sourceWebContents)
    if (!sourceWindowId) return null
    if (windowManager.getWindowType(sourceWindowId) !== WindowType.SubWindow) return null
    const sourceWindow = windowManager.getWindow(sourceWindowId)
    return sourceWindow && !sourceWindow.isDestroyed() ? sourceWindow : null
  }
}
