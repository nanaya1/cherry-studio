import { type BrowserWindow, nativeImage, type WebContents, WebContentsView, type WebPreferences } from 'electron'

import brandLogoPath from '../../../../build/logo.png?asset'

let transitionPage: string | undefined

function getTransitionPage(): string {
  if (transitionPage) return transitionPage
  const logo = nativeImage.createFromPath(brandLogoPath).resize({ width: 144 }).toDataURL()
  transitionPage = `data:text/html,${encodeURIComponent(`<!doctype html><meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<style>
body{height:100vh;margin:0;display:grid;place-items:center;background:Canvas}
.loading{position:relative;display:grid;place-items:center;width:100px;height:100px}
.loading img{width:72px;height:72px;border-radius:50%}
.loading::after{content:"";position:absolute;inset:0;border:2px solid #635bff30;border-top-color:#635bff;
border-radius:50%;animation:spin .9s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.loading::after{animation:none}}
</style><div class="loading" role="status" aria-label="MEA Cowork loading"><img src="${logo}" alt=""></div>`)}`
  return transitionPage
}

const reusedMainWindows = new WeakSet<BrowserWindow>()
let retainedWindow: BrowserWindow | undefined
const transitionLoads = new WeakMap<BrowserWindow, Promise<boolean>>()

export function prepareMainWindowTransition(window: BrowserWindow): Promise<boolean> {
  const existing = transitionLoads.get(window)
  if (existing) return existing

  // Load behind the active view so detaching it never exposes a fresh blank document.
  const load = window.webContents.loadURL(getTransitionPage()).then(
    () => true,
    () => {
      transitionLoads.delete(window)
      return false
    }
  )
  transitionLoads.set(window, load)
  return load
}

export function takeRetainedMainWindow(): BrowserWindow | undefined {
  const window = retainedWindow
  retainedWindow = undefined
  if (!window || window.isDestroyed()) return undefined

  reusedMainWindows.add(window)
  return window
}

export function wasMainWindowRetained(window: BrowserWindow): boolean {
  return reusedMainWindows.has(window)
}

export function retainMainWindow(window: BrowserWindow): void {
  if (window.isDestroyed()) return

  window.removeAllListeners()
  mainContents.get(window)?.close()
  void prepareMainWindowTransition(window)
  retainedWindow = window
}

const mainContents = new WeakMap<BrowserWindow, MainWindowContent>()

export function getWindowRenderer(window: BrowserWindow | null | undefined): WebContents | undefined {
  if (!window || window.isDestroyed()) return undefined

  const main = mainContents.get(window)
  return main ? main.contents : window.webContents
}

export class MainWindowContent {
  private view: WebContentsView | undefined

  public constructor(private readonly window: BrowserWindow) {
    mainContents.set(window, this)
    window.on('resize', this.layout)
    window.on('focus', this.focus)
    window.once('closed', this.close)
  }

  public get contents(): WebContents | undefined {
    return this.view?.webContents
  }

  public create(preferences: WebPreferences): WebContents {
    this.close()
    const view = new WebContentsView({ webPreferences: preferences })
    view.setVisible(false)
    this.window.contentView.addChildView(view)
    this.view = view
    this.layout()
    return view.webContents
  }

  public show(contents: WebContents): boolean {
    const view = this.view
    if (!view || view.webContents !== contents || contents.isDestroyed() || this.window.isDestroyed()) return false

    view.setVisible(true)
    if (this.window.isFocused()) this.focus()
    return true
  }

  public readonly close = (): void => {
    const view = this.view
    if (!view) return

    this.view = undefined
    if (!this.window.isDestroyed()) this.window.contentView.removeChildView(view)
    if (!view.webContents.isDestroyed()) view.webContents.close({ waitForBeforeUnload: false })
  }

  private readonly focus = (): void => {
    if (this.view?.getVisible() && !this.view.webContents.isDestroyed()) this.view.webContents.focus()
  }

  private readonly layout = (): void => {
    if (!this.view || this.window.isDestroyed()) return

    const { width, height } = this.window.getContentBounds()
    this.view.setBounds({ x: 0, y: 0, width, height })
  }
}
