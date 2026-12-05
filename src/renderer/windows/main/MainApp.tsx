import { useEffect, useMemo, useState } from 'react'

import { loggerService } from '@logger'
import AppLogo from '@renderer/assets/images/logo.png'
import {
  CORE_SIDEBAR_SHORTCUT_PROVIDERS,
  SidebarShortcutRegistry,
  SidebarShortcutRegistryProvider
} from '@renderer/components/app/sidebarShortcuts'
import { CodeStyleProvider } from '@renderer/components/CodeStyleProvider'
import { CommandContextKeyProvider, CommandProvider } from '@renderer/components/command'
import { ConversationNotificationRuntime } from '@renderer/components/ConversationNotificationRuntime'
import { DictationShortcutHost } from '@renderer/components/DictationShortcutHost'
import { ErrorBoundary } from '@renderer/components/ErrorBoundary'
import { FileEditSessionProvider } from '@renderer/components/FileEditSessionProvider'
import { AppShell } from '@renderer/components/layout/AppShell'
import { TabsProvider } from '@renderer/components/layout/TabsProvider'
import { MandatoryGateProvider } from '@renderer/components/MandatoryGateProvider'
import { McpInteractionHost } from '@renderer/components/McpInteractionHost'
import { PersonalOAuthLogin } from '@renderer/components/PersonalOAuthLogin'
import { PopupHost } from '@renderer/components/PopupHost'
import { ResourceEditDialogEventHost } from '@renderer/components/resourceCatalog/dialogs/ResourceEditDialogEventHost'
import { ThemeProvider } from '@renderer/components/ThemeProvider'
import ToastHost from '@renderer/components/ToastHost'
import { VoicePlaybackHost } from '@renderer/components/VoicePlaybackHost'
import { WindowControls } from '@renderer/components/WindowControls'
import { WindowFatalFallback } from '@renderer/components/WindowFatalFallback'
import { useMainWindowNavigation } from '@renderer/hooks/tab'
import { useAutoReadPreferenceSync } from '@renderer/hooks/useAutoReadPreferenceSync'
import { useIsPrivacyUpdateRequired } from '@renderer/hooks/useIsPrivacyUpdateRequired'
import { useStorageMonitorNotification } from '@renderer/hooks/useStorageMonitorNotification'
import { useWindowRuntime } from '@renderer/hooks/useWindowRuntime'
import { ipcApi } from '@renderer/ipc'
import { registerImageModeChooser } from '@renderer/services/imageExportModeChooser'
// MEA 侧栏使用固定工作区入口，不从 Cherry 快捷项推导启动页。
// import { getSidebarDefaultLandingUrl } from '@renderer/utils/sidebar'
import { WindowFileEditRecovery } from '@renderer/windows/WindowFileEditRecovery'
import type { Tab } from '@shared/data/cache/cacheValueTypes'

import { useAutoBackupEvents } from './hooks/useAutoBackupEvents'
import { useTopicNamingErrorNotification } from './hooks/useTopicNamingErrorNotification'
import { PrivacyPolicyUpdateGate } from './privacy/PrivacyPolicyUpdateGate'

const logger = loggerService.withContext('MainApp')
// const OnboardingPage = lazy(() => import('./onboarding/OnboardingPage'))

// MainWindowRuntime removes the HTML boot spinner as soon as it mounts, so a suspended first-run
// screen needs its own stand-in or the window goes blank. Mirrors main/index.html's `#spinner`.
function BootFallback(): React.ReactElement {
  return (
    <div className="fixed inset-0 flex items-center justify-center">
      <img src={AppLogo} alt="" className="w-25 rounded-full" />
    </div>
  )
}
// Behavior leaf inside the providers: the shared window runtime plus the main-only
// concerns, then the popup/toast hosts. It sits inside the providers but outside every
// TabRouter/<Activity>, so these window-scoped subscriptions and DOM sync are never
// torn down when a background tab hides.
//
// useAppUpdateHandler / useAutoBackupEvents / useStorageMonitorNotification / useTopicNamingErrorNotification are
// intentionally main-only (update events only reach the main window; the storage warning and
// topic-naming-failed toast must not duplicate across windows) and intentionally React hooks:
// they depend on React-visible
// cache/toast state and manage their own effect cleanup, and the renderer has no
// service lifecycle container, so a service would only add manual start/stop.
//
// Headless: it runs hooks and renders nothing. The popup/toast hosts are explicit
// siblings in the App JSX below, so a window's host composition is visible there.
function MainWindowRuntime(): null {
  useWindowRuntime()
  useAutoReadPreferenceSync()
  useMainWindowNavigation()

  // Register the real (component-layer) image-mode popup behind the services seam.
  // subWindow registers the same effect (SubWindowApp) — detached tabs render the
  // same route tree and can export too; other windows never reach these exports.
  useEffect(() => {
    registerImageModeChooser((imageCount) =>
      import('@renderer/components/MarkdownImageExportPopup').then((m) => m.default.show({ imageCount }))
    )
  }, [])

  // Main-only: tear down the HTML boot spinner and end the `init` timer. Both are
  // paired with markup only main/index.html creates (`#spinner`, `console.time`), so
  // this must never run in another window.
  useEffect(() => {
    document.getElementById('spinner')?.remove()
    // Paired with `console.time('init')` in index.html's bootstrap script; a DevTools
    // timer for dev DX, not a production log — loggerService is not apt.
    // eslint-disable-next-line no-restricted-syntax
    console.timeEnd('init')
  }, [])

  useAutoBackupEvents()
  useStorageMonitorNotification()
  useTopicNamingErrorNotification()

  return null
}

export function MainWindowContent(): React.ReactElement {
  // MEA:personal-profile-startup The local workspace is mounted only after sign-in.
  /* Former guest onboarding gate:
  const [providerSetupStatus] = usePreference('app.onboarding.provider_setup.status')
  const [isAccountSpace, setIsAccountSpace] = useState<boolean>()
  const needsProfileCheck = providerSetupStatus === 'pending' && isAccountSpace === undefined
  useEffect(() => {
    if (!needsProfileCheck) return
    let active = true
    void ipcApi.request('enterprise.personal.status').then(
      (status) => {
        if (active) setIsAccountSpace(status?.signedIn === true)
      },
      (error: unknown) => {
        logger.warn('Could not read personal profile status', error instanceof Error ? error : { error: String(error) })
        if (active) setIsAccountSpace(false)
      }
    )
    return () => {
      active = false
    }
  }, [needsProfileCheck])
  const showOnboarding = providerSetupStatus === 'pending' && isAccountSpace === false
  */
  const [account, setAccount] = useState<{ signedIn: boolean; expired?: boolean }>()
  useEffect(() => {
    let active = true
    document.getElementById('spinner')?.remove()
    void ipcApi.request('enterprise.personal.status').then(
      (status) => {
        if (active && status) setAccount(status)
      },
      (error: unknown) => {
        logger.warn('Could not read personal profile status', error instanceof Error ? error : { error: String(error) })
        if (active) setAccount({ signedIn: false })
      }
    )
    return () => {
      active = false
    }
  }, [])
  // MEA 初始页固定为新建任务，侧栏收藏只影响 MEA 侧栏自身。
  // const [sidebarShortcuts] = usePreference('ui.sidebar_shortcut')
  // const [defaultPaintingProvider] = usePreference('feature.paintings.default_provider')
  const sidebarShortcutRegistry = useMemo(() => new SidebarShortcutRegistry(CORE_SIDEBAR_SHORTCUT_PROVIDERS), [])
  const privacyUpdateRequired = useIsPrivacyUpdateRequired()
  const privacyGateOpen = account?.signedIn === true && privacyUpdateRequired

  const initialDefaultTab = useMemo<Tab>(
    () => ({
      id: 'home',
      type: 'route',
      // url: getSidebarDefaultLandingUrl(sidebarShortcuts, defaultPaintingProvider) || '/app/launchpad',
      url: '/app/new-task',
      title: '',
      lastAccessTime: Date.now(),
      isDormant: false
    }),
    []
  )

  if (!account) return <BootFallback />
  if (!account.signedIn) {
    return (
      <main className="drag fixed inset-0 grid place-items-center overflow-y-auto bg-background px-6 py-14 text-foreground">
        <div className="absolute top-0 right-0">
          <WindowControls />
        </div>
        <PersonalOAuthLogin expired={account.expired} />
      </main>
    )
  }

  return (
    <TabsProvider initialDefaultTab={initialDefaultTab}>
      <SidebarShortcutRegistryProvider registry={sidebarShortcutRegistry}>
        <MandatoryGateProvider open={privacyGateOpen}>
          <AppShell />
          <MainWindowRuntime />
          <ConversationNotificationRuntime />
          {/* MEA:dual-dialog-fix 窗口级唯一编辑弹窗宿主：composer 变体各自内嵌的宿主会在
              同窗口多 composer 并存（如新建任务页 chat/agent 双 forceMount）时重复响应
              OPEN_RESOURCE_EDIT_DIALOG 广播，渲染出重叠的两个编辑弹窗。 */}
          <ResourceEditDialogEventHost />
          <McpInteractionHost />
          <PopupHost />
          <ToastHost />
          <WindowFileEditRecovery />
          <DictationShortcutHost />
          <VoicePlaybackHost />
          <PrivacyPolicyUpdateGate />
        </MandatoryGateProvider>
      </SidebarShortcutRegistryProvider>
    </TabsProvider>
  )
}

function MainApp(): React.ReactElement {
  logger.info('MainApp initialized')

  return (
    // The boundary must stay the ANCESTOR of every provider so a provider throwing
    // during render (e.g. reading preferences) falls back instead of white-screening.
    <ErrorBoundary fallbackComponent={WindowFatalFallback}>
      <ThemeProvider>
        <CodeStyleProvider>
          <FileEditSessionProvider>
            <CommandContextKeyProvider>
              <CommandProvider>
                <MainWindowContent />
              </CommandProvider>
            </CommandContextKeyProvider>
          </FileEditSessionProvider>
        </CodeStyleProvider>
      </ThemeProvider>
    </ErrorBoundary>
  )
}

export default MainApp
