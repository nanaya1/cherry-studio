// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { MockUseCacheUtils } from '@test-mocks/renderer/useCache'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { type ReactNode, useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useQuickPanel } from '@renderer/components/QuickPanel'
import { MIN_WINDOW_HEIGHT, SECOND_MIN_WINDOW_WIDTH } from '@shared/utils/window'

const mocks = vi.hoisted(() => ({
  closeTab: vi.fn(),
  closeTabs: vi.fn(),
  detachTab: vi.fn(),
  setActiveTab: vi.fn(),
  commandHandlers: new Map<string, { handler: () => void; options?: { enabled?: boolean } }>(),
  ipcHandlers: new Map<string, (value: unknown) => void>(),
  ipcRequest: vi.fn(() => Promise.resolve(false)),
  activeTabId: 'home',
  platformState: { isMac: false },
  tabs: [
    {
      id: 'home',
      isDormant: false,
      title: 'Chat',
      type: 'route' as const,
      url: '/app/chat'
    }
  ],
  tabBarProps: undefined as Record<string, unknown> | undefined,
  showSearchPopup: vi.fn(),
  hideSearchPopup: vi.fn(),
  providerMounts: 0,
  providerUnmounts: 0
}))

vi.mock('@renderer/hooks/useMacTransparentWindow', () => ({
  default: () => false
}))

vi.mock('@renderer/utils/platform', () => ({
  get isMac() {
    return mocks.platformState.isMac
  }
}))

vi.mock('@renderer/hooks/command', () => ({
  useCommandHandler: (command: string, handler: () => void, options?: { enabled?: boolean }) => {
    mocks.commandHandlers.set(command, { handler, options })
  }
}))

vi.mock('@renderer/ipc', () => ({
  ipcApi: {
    request: mocks.ipcRequest
  },
  useIpcOn: (event: string, handler: (value: unknown) => void) => {
    mocks.ipcHandlers.set(event, handler)
  }
}))

vi.mock('@renderer/components/GlobalSearch/GlobalSearchPopup', () => ({
  default: {
    show: mocks.showSearchPopup,
    hide: mocks.hideSearchPopup
  }
}))

vi.mock('../../../hooks/tab', () => ({
  useMainWindowNavigation: vi.fn(),
  useTabs: () => ({
    activeTabId: mocks.activeTabId,
    closeTab: mocks.closeTab,
    closeTabs: mocks.closeTabs,
    detachTab: mocks.detachTab,
    openTab: vi.fn(),
    pinTab: vi.fn(),
    reorderTabs: vi.fn(),
    setActiveTab: mocks.setActiveTab,
    tabs: mocks.tabs,
    unpinTab: vi.fn(),
    updateTab: vi.fn()
  })
}))

vi.mock('@renderer/utils/tabMode', () => ({ SINGLE_TAB_MODE: false }))

vi.mock('../../app/Sidebar', () => ({
  default: function Sidebar({ showTitleBar }: { showTitleBar?: boolean }) {
    useQuickPanel()
    return <aside data-testid="sidebar" data-show-title-bar={showTitleBar || undefined} />
  },
  SidebarTitleBarIdentity: () => <div data-testid="sidebar-title-bar-identity">MEA Cowork</div>
}))

vi.mock('../../GlobalSearch/globalSearchGroups', () => ({
  createRecentRouteEntryFromTab: () => null,
  upsertGlobalSearchRecentEntry: (items: unknown[]) => items
}))

vi.mock('../../MiniApp/MiniAppTabsPool', () => ({
  default: () => <div data-testid="mini-app-pool" />
}))

vi.mock('../../ResourceViewSourceProvider', () => ({
  ResourceViewSourceProvider: ({ children }: { children: ReactNode }) => {
    useEffect(() => {
      mocks.providerMounts += 1
      return () => {
        mocks.providerUnmounts += 1
      }
    }, [])
    return <div data-testid="resource-view-source-provider">{children}</div>
  }
}))

vi.mock('../AppShellTabBar', () => ({
  AppShellTabBar: (props: Record<string, unknown>) => {
    mocks.tabBarProps = props
    return <header data-testid="tab-bar">{props.leadingActions as ReactNode}</header>
  }
}))

vi.mock('../ShellTabBarActions', () => ({
  GlobalSearchButton: () => <button type="button" aria-label="Open global search" onClick={mocks.showSearchPopup} />,
  SidebarCollapseButton: ({ onClick }: { onClick: () => void }) => (
    <button type="button" aria-label="Hide Sidebar" onClick={onClick} />
  ),
  SidebarExpandButton: ({ onClick }: { onClick: () => void }) => (
    <button type="button" aria-label="Show Sidebar" onClick={onClick} />
  )
}))

vi.mock('../TabRouter', () => ({
  TabRouter: ({ tab }: { tab: { id: string } }) => {
    useQuickPanel()
    return <section data-testid="tab-router" data-tab-id={tab.id} />
  }
}))

import { AppShell } from '../AppShell'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  MockUseCacheUtils.resetMocks()
  mocks.commandHandlers.clear()
  mocks.ipcHandlers.clear()
  mocks.ipcRequest.mockResolvedValue(false)
  mocks.activeTabId = 'home'
  mocks.platformState.isMac = false
  mocks.tabs = [
    {
      id: 'home',
      isDormant: false,
      title: 'Chat',
      type: 'route',
      url: '/app/chat'
    }
  ]
  mocks.tabBarProps = undefined
  mocks.providerMounts = 0
  mocks.providerUnmounts = 0
})

describe('AppShell', () => {
  it('shares the resource source provider between the sidebar and route content', () => {
    render(<AppShell />)

    const provider = screen.getByTestId('resource-view-source-provider')

    expect(provider).toContainElement(screen.getByTestId('sidebar'))
    expect(provider).toContainElement(screen.getByTestId('tab-router'))
  })

  it('keeps the resource source provider mounted while switching between workspace and Settings', () => {
    const { rerender } = render(<AppShell />)

    mocks.tabs = [
      ...mocks.tabs,
      {
        id: 'settings',
        isDormant: false,
        title: 'Settings',
        type: 'route',
        url: '/settings/provider'
      }
    ]
    mocks.activeTabId = 'settings'
    rerender(<AppShell />)
    mocks.activeTabId = 'home'
    rerender(<AppShell />)

    expect(mocks.providerMounts).toBe(1)
    expect(mocks.providerUnmounts).toBe(0)
  })

  it('applies the compact minimum window size for the active chat tab and resets it on leaving', async () => {
    mocks.tabs = [
      ...mocks.tabs,
      {
        id: 'agents',
        isDormant: false,
        title: 'Agents',
        type: 'route',
        url: '/app/agents'
      },
      {
        id: 'files',
        isDormant: false,
        title: 'Files',
        type: 'route',
        url: '/app/files'
      }
    ]

    const { rerender } = render(<AppShell />)

    await waitFor(() => {
      expect(mocks.ipcRequest).toHaveBeenCalledWith('window.main.set_minimum_size', {
        width: SECOND_MIN_WINDOW_WIDTH,
        height: MIN_WINDOW_HEIGHT
      })
    })
    expect(mocks.ipcRequest).not.toHaveBeenCalledWith('window.main.reset_minimum_size')

    // Switching between two compact tabs must not re-issue the IPC pair.
    mocks.ipcRequest.mockClear()
    mocks.activeTabId = 'agents'
    rerender(<AppShell />)
    expect(mocks.ipcRequest).not.toHaveBeenCalledWith('window.main.set_minimum_size', expect.anything())

    mocks.activeTabId = 'files'
    rerender(<AppShell />)
    await waitFor(() => {
      expect(mocks.ipcRequest).toHaveBeenCalledWith('window.main.reset_minimum_size')
    })
  })

  it('opens global search from the shell-level shortcut', () => {
    render(<AppShell />)

    mocks.commandHandlers.get('app.search')?.handler()

    expect(mocks.showSearchPopup).toHaveBeenCalledTimes(1)
  })

  it('focuses the active Settings tab and hides workspace navigation', () => {
    const settingsTab = {
      id: 'settings',
      isDormant: false,
      title: 'Settings',
      type: 'route' as const,
      url: '/settings/provider'
    }
    mocks.tabs = [...mocks.tabs, settingsTab]
    mocks.activeTabId = settingsTab.id

    render(<AppShell />)

    expect(screen.queryByTestId('sidebar')).not.toBeInTheDocument()
    expect(mocks.tabBarProps).toMatchObject({
      activeTabId: settingsTab.id,
      isFocusedTab: true,
      tabs: mocks.tabs
    })
    expect(screen.getAllByTestId('tab-router').map((router) => router.dataset.tabId)).toEqual(['home', 'settings'])
  })

  it('keeps a background Settings tab in the positional tab-bar list', () => {
    mocks.tabs = [
      ...mocks.tabs,
      {
        id: 'settings',
        isDormant: false,
        title: 'Settings',
        type: 'route',
        url: '/settings/provider'
      },
      {
        id: 'files',
        isDormant: false,
        title: 'Files',
        type: 'route',
        url: '/app/files'
      }
    ]
    mocks.activeTabId = 'files'

    render(<AppShell />)

    // AppShellTabBar sends positional reorder indices to TabsProvider, so this list must stay unfiltered.
    const tabBarTabs = mocks.tabBarProps?.tabs as Array<{ id: string }> | undefined
    expect(tabBarTabs?.map((tab) => tab.id)).toEqual(['home', 'settings', 'files'])
  })

  it('restores the tab that was active before Settings when the focused tab closes or detaches', () => {
    const workspaceTabs = [
      { id: 'first', isDormant: false, title: 'First', type: 'route' as const, url: '/app/chat' },
      { id: 'second', isDormant: false, title: 'Second', type: 'route' as const, url: '/app/files' },
      { id: 'third', isDormant: false, title: 'Third', type: 'route' as const, url: '/app/notes' }
    ]
    const settingsTab = {
      id: 'settings',
      isDormant: false,
      title: 'Settings',
      type: 'route' as const,
      url: '/settings/provider'
    }
    mocks.tabs = workspaceTabs
    mocks.activeTabId = 'first'
    const view = render(<AppShell />)

    mocks.tabs = [...workspaceTabs, settingsTab]
    mocks.activeTabId = settingsTab.id
    view.rerender(<AppShell />)

    const closeFocusedTab = mocks.tabBarProps?.closeTab as ((id: string) => void) | undefined
    closeFocusedTab?.(settingsTab.id)

    expect(mocks.closeTabs).toHaveBeenCalledWith([settingsTab.id], 'first')
    expect(mocks.closeTab).not.toHaveBeenCalled()

    const detachFocusedTab = mocks.tabBarProps?.detachTab as ((id: string) => void) | undefined
    detachFocusedTab?.(settingsTab.id)

    expect(mocks.detachTab).toHaveBeenCalledWith(settingsTab.id)
    expect(mocks.setActiveTab).toHaveBeenCalledWith('first')
  })

  it('restores the most recently accessed workspace tab when Settings is restored active', () => {
    const settingsTab = {
      id: 'settings',
      isDormant: false,
      lastAccessTime: 400,
      title: 'Settings',
      type: 'route' as const,
      url: '/settings/provider'
    }
    mocks.tabs = [
      { id: 'home', isDormant: true, lastAccessTime: 300, title: 'Home', type: 'route', url: '/app/chat' },
      { id: 'files', isDormant: true, lastAccessTime: 100, title: 'Files', type: 'route', url: '/app/files' },
      settingsTab,
      {
        id: 'translate',
        isDormant: true,
        lastAccessTime: 200,
        title: 'Translate',
        type: 'route',
        url: '/app/translate'
      }
    ]
    mocks.activeTabId = settingsTab.id

    render(<AppShell />)

    const closeFocusedTab = mocks.tabBarProps?.closeTab as ((id: string) => void) | undefined
    closeFocusedTab?.(settingsTab.id)
    expect(mocks.closeTabs).toHaveBeenCalledWith([settingsTab.id], 'home')

    const detachFocusedTab = mocks.tabBarProps?.detachTab as ((id: string) => void) | undefined
    detachFocusedTab?.(settingsTab.id)
    expect(mocks.detachTab).toHaveBeenCalledWith(settingsTab.id)
    expect(mocks.setActiveTab).toHaveBeenCalledWith('home')
  })

  it('blocks and dismisses global search while the Settings tab is focused', () => {
    mocks.tabs = [
      ...mocks.tabs,
      {
        id: 'settings',
        isDormant: false,
        title: 'Settings',
        type: 'route',
        url: '/settings/provider'
      }
    ]
    mocks.activeTabId = 'settings'

    render(<AppShell />)
    mocks.commandHandlers.get('app.search')?.handler()

    expect(mocks.showSearchPopup).not.toHaveBeenCalled()
    expect(mocks.hideSearchPopup).toHaveBeenCalledTimes(1)
  })

  it('renders one window-wide title bar above the Windows and Linux sidebar and content', () => {
    render(<AppShell />)

    const root = screen.getByTestId('resource-view-source-provider').firstElementChild
    const sidebar = screen.getByTestId('sidebar')
    const tabBar = screen.getByTestId('tab-bar')
    const body = screen.getByTestId('app-shell-body')
    const tabRouter = screen.getByTestId('tab-router')

    if (!(root instanceof HTMLElement)) {
      throw new Error('Expected AppShell to render a root')
    }

    expect(Array.from(root.children)).toEqual([tabBar, body])
    expect(body).toContainElement(sidebar)
    expect(body).toContainElement(tabRouter)
    expect(body.querySelector('main')).toHaveAttribute('data-ui', 'app.content')
    expect(sidebar).not.toHaveAttribute('data-show-title-bar')
    expect(mocks.tabBarProps).not.toHaveProperty('leftInset')
  })

  it.each([
    [210, 'justify-between'],
    [50, 'justify-center']
  ])('keeps the Windows sidebar collapse action in the window title bar at width %i', (width, alignment) => {
    MockUseCacheUtils.setPersistCacheValue('ui.sidebar.width', width)

    render(<AppShell />)

    const actions = screen.getByTestId('sidebar-title-bar-actions')
    const tabBar = screen.getByTestId('tab-bar')
    const sidebar = screen.getByTestId('sidebar')

    const collapseButton = screen.getByRole('button', { name: 'Hide Sidebar' })

    expect(actions).toHaveClass(alignment, '[-webkit-app-region:no-drag]')
    expect(actions).toHaveStyle({ width: 'var(--sidebar-width)' })
    expect(tabBar).toContainElement(actions)
    expect(sidebar).not.toContainElement(actions)

    if (width === 210) {
      const identity = screen.getByTestId('sidebar-title-bar-identity')
      expect(actions).toContainElement(identity)
      expect(Array.from(actions.children)).toEqual([identity, collapseButton])
    } else {
      expect(screen.queryByTestId('sidebar-title-bar-identity')).toBeNull()
    }

    fireEvent.click(collapseButton)
    expect(MockUseCacheUtils.getPersistCacheValue('ui.sidebar.width')).toBe(0)
  })

  it('moves macOS title-bar actions into the sidebar and removes the workspace header', () => {
    mocks.platformState.isMac = true

    render(<AppShell />)

    const root = screen.getByTestId('resource-view-source-provider').firstElementChild
    const sidebar = screen.getByTestId('sidebar')
    const tabRouter = screen.getByTestId('tab-router')
    const trafficLightDragRegion = screen.getByTestId('macos-traffic-light-drag-region')
    const leftColumn = sidebar.parentElement
    const contentColumn = tabRouter.parentElement?.parentElement?.parentElement

    if (
      !(root instanceof HTMLElement) ||
      !(leftColumn instanceof HTMLElement) ||
      !(contentColumn instanceof HTMLElement)
    ) {
      throw new Error('Expected AppShell to render macOS left and content columns')
    }

    expect(trafficLightDragRegion.parentElement).toBe(root)
    expect(trafficLightDragRegion).toHaveClass('absolute', 'top-0', 'left-0')
    expect(trafficLightDragRegion).toHaveClass('w-[var(--macos-traffic-light-inset)]')
    expect(leftColumn.parentElement).toBe(root)
    expect(leftColumn).not.toHaveClass('min-w-[88px]')
    expect(contentColumn.parentElement).toBe(root)
    expect(Array.from(leftColumn.children)).toEqual([sidebar])
    expect(sidebar).toHaveAttribute('data-show-title-bar', 'true')
    expect(screen.queryByTestId('tab-bar')).toBeNull()
    expect(contentColumn).toContainElement(tabRouter)
    expect(Array.from(root.children)).toEqual([trafficLightDragRegion, leftColumn, contentColumn])
  })

  it('keeps a Windows sidebar expand action in the title bar after the sidebar is collapsed', () => {
    MockUseCacheUtils.setPersistCacheValue('ui.sidebar.width', 0)

    const view = render(<AppShell />)

    const actions = screen.getByTestId('collapsed-sidebar-title-bar-actions')
    const tabBar = screen.getByTestId('tab-bar')
    const body = screen.getByTestId('app-shell-body')
    const hiddenSidebarHost = screen.getByTestId('hidden-sidebar-host')

    expect(actions).toHaveClass('ml-2', '[-webkit-app-region:no-drag]')
    expect(tabBar).toContainElement(actions)
    expect(body).toContainElement(hiddenSidebarHost)
    expect(hiddenSidebarHost).toHaveClass('absolute', 'left-0')
    expect(screen.queryByTestId('sidebar-title-bar-actions')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open global search' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Show Sidebar' }))

    expect(MockUseCacheUtils.getPersistCacheValue('ui.sidebar.width')).toBe(210)

    view.rerender(<AppShell />)
    expect(screen.queryByTestId('collapsed-sidebar-title-bar-actions')).toBeNull()
  })

  it('removes the collapsed macOS sidebar and keeps expand and search actions in the title bar', () => {
    mocks.platformState.isMac = true
    MockUseCacheUtils.setPersistCacheValue('ui.sidebar.width', 0)

    const view = render(<AppShell />)

    const actions = screen.getByTestId('collapsed-sidebar-title-bar-actions')
    const tabBar = screen.getByTestId('tab-bar')
    const tabRouter = screen.getByTestId('tab-router')
    const contentColumn = tabBar.parentElement

    expect(screen.queryByTestId('sidebar')).toBeNull()
    expect(actions).toHaveClass('ml-[var(--macos-traffic-light-inset)]', '[-webkit-app-region:no-drag]')
    expect(tabBar).toContainElement(actions)
    expect(contentColumn).toContainElement(tabBar)
    expect(contentColumn).toContainElement(tabRouter)
    expect(Array.from(contentColumn?.children ?? [])).toEqual([tabBar, tabRouter.parentElement?.parentElement])

    fireEvent.click(screen.getByRole('button', { name: 'Open global search' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show Sidebar' }))

    expect(mocks.showSearchPopup).toHaveBeenCalledOnce()
    expect(MockUseCacheUtils.getPersistCacheValue('ui.sidebar.width')).toBe(210)

    view.rerender(<AppShell />)
    expect(screen.getByTestId('sidebar')).toBeInTheDocument()
    expect(screen.queryByTestId('collapsed-sidebar-title-bar-actions')).toBeNull()
  })

  it('removes macOS traffic light placeholders when the window is fullscreen', async () => {
    mocks.platformState.isMac = true
    mocks.ipcRequest.mockResolvedValue(true)

    render(<AppShell />)

    await waitFor(() => {
      expect(screen.queryByTestId('macos-traffic-light-drag-region')).toBeNull()
    })

    const root = screen.getByTestId('resource-view-source-provider').firstElementChild
    const sidebar = screen.getByTestId('sidebar')
    const tabRouter = screen.getByTestId('tab-router')
    const contentColumn = tabRouter.parentElement?.parentElement?.parentElement

    if (!(root instanceof HTMLElement) || !(contentColumn instanceof HTMLElement)) {
      throw new Error('Expected AppShell to render a root and content column')
    }

    expect(mocks.ipcRequest).toHaveBeenCalledWith('window.is_full_screen')
    expect(screen.queryByTestId('macos-traffic-light-drag-region')).toBeNull()
    expect(sidebar.parentElement?.children).toHaveLength(1)
    expect(contentColumn.parentElement).toBe(root)
    expect(screen.queryByTestId('tab-bar')).toBeNull()
  })

  it('updates macOS traffic light placeholders from fullscreen events', async () => {
    mocks.platformState.isMac = true

    render(<AppShell />)

    expect(await screen.findByTestId('macos-traffic-light-drag-region')).toBeInTheDocument()

    act(() => {
      mocks.ipcHandlers.get('window.fullscreen_changed')?.(true)
    })

    await waitFor(() => {
      expect(screen.queryByTestId('macos-traffic-light-drag-region')).toBeNull()
    })

    expect(screen.queryByTestId('tab-bar')).toBeNull()

    act(() => {
      mocks.ipcHandlers.get('window.fullscreen_changed')?.(false)
    })

    expect(await screen.findByTestId('macos-traffic-light-drag-region')).toBeInTheDocument()
    expect(screen.queryByTestId('tab-bar')).toBeNull()
  })

  it('clears the split state when the last mini-app tab closes', () => {
    MockUseCacheUtils.setCacheValue('mini_app.split_open', true)
    MockUseCacheUtils.setCacheValue('mini_app.split_id', 'right-app')
    mocks.tabs = [
      ...mocks.tabs,
      { id: 'mini-left', isDormant: false, title: 'Left', type: 'route', url: '/app/mini-app/left-app' }
    ]

    render(<AppShell />)
    const closeTab = mocks.tabBarProps?.closeTab as ((id: string) => void) | undefined
    closeTab?.('mini-left')

    // A surviving split would reopen the next mini app straight into the stale
    // pane and keep `right-app` pinned in the keep-alive pool.
    expect(MockUseCacheUtils.getCacheValue('mini_app.split_open')).toBe(false)
    expect(MockUseCacheUtils.getCacheValue('mini_app.split_id')).toBe('')
    expect(mocks.closeTab).toHaveBeenCalledWith('mini-left')
  })

  it('keeps the split state while another mini-app tab is still open', () => {
    MockUseCacheUtils.setCacheValue('mini_app.split_open', true)
    MockUseCacheUtils.setCacheValue('mini_app.split_id', 'right-app')
    mocks.tabs = [
      ...mocks.tabs,
      { id: 'mini-left', isDormant: false, title: 'Left', type: 'route', url: '/app/mini-app/left-app' },
      { id: 'mini-other', isDormant: false, title: 'Other', type: 'route', url: '/app/mini-app/other-app' }
    ]

    render(<AppShell />)
    const closeTab = mocks.tabBarProps?.closeTab as ((id: string) => void) | undefined
    closeTab?.('mini-left')

    // The remaining mini-app tab still renders the split, so collapsing it here
    // would drop the pane out from under the user.
    expect(MockUseCacheUtils.getCacheValue('mini_app.split_open')).toBe(true)
    expect(MockUseCacheUtils.getCacheValue('mini_app.split_id')).toBe('right-app')
  })

  it('leaves non mini-app tab closes untouched', () => {
    MockUseCacheUtils.setCacheValue('mini_app.split_open', true)
    MockUseCacheUtils.setCacheValue('mini_app.split_id', 'right-app')

    render(<AppShell />)
    const closeTab = mocks.tabBarProps?.closeTab as ((id: string) => void) | undefined
    closeTab?.('home')

    expect(MockUseCacheUtils.getCacheValue('mini_app.split_open')).toBe(true)
    expect(MockUseCacheUtils.getCacheValue('mini_app.split_id')).toBe('right-app')
  })

  it('clears the split state when the last mini-app tab detaches', () => {
    MockUseCacheUtils.setCacheValue('mini_app.split_open', true)
    MockUseCacheUtils.setCacheValue('mini_app.split_id', 'right-app')
    mocks.tabs = [
      ...mocks.tabs,
      { id: 'mini-left', isDormant: false, title: 'Left', type: 'route', url: '/app/mini-app/left-app' }
    ]

    render(<AppShell />)
    const detachTab = mocks.tabBarProps?.detachTab as ((id: string) => void) | undefined
    detachTab?.('mini-left')

    // Split state does not follow the tab to the new window, so leaving it set
    // here reopens the next mini app straight into a split nobody asked for.
    expect(MockUseCacheUtils.getCacheValue('mini_app.split_open')).toBe(false)
    expect(MockUseCacheUtils.getCacheValue('mini_app.split_id')).toBe('')
    expect(mocks.detachTab).toHaveBeenCalledWith('mini-left')
  })

  it('keeps the split state when detaching leaves another mini-app tab behind', () => {
    MockUseCacheUtils.setCacheValue('mini_app.split_open', true)
    MockUseCacheUtils.setCacheValue('mini_app.split_id', 'right-app')
    mocks.tabs = [
      ...mocks.tabs,
      { id: 'mini-left', isDormant: false, title: 'Left', type: 'route', url: '/app/mini-app/left-app' },
      { id: 'mini-other', isDormant: false, title: 'Other', type: 'route', url: '/app/mini-app/other-app' }
    ]

    render(<AppShell />)
    const detachTab = mocks.tabBarProps?.detachTab as ((id: string) => void) | undefined
    detachTab?.('mini-left')

    // The mini-app tab still in this window keeps rendering the split.
    expect(MockUseCacheUtils.getCacheValue('mini_app.split_open')).toBe(true)
    expect(MockUseCacheUtils.getCacheValue('mini_app.split_id')).toBe('right-app')
  })

  it('leaves non mini-app tab detaches untouched', () => {
    MockUseCacheUtils.setCacheValue('mini_app.split_open', true)
    MockUseCacheUtils.setCacheValue('mini_app.split_id', 'right-app')

    render(<AppShell />)
    const detachTab = mocks.tabBarProps?.detachTab as ((id: string) => void) | undefined
    detachTab?.('home')

    expect(MockUseCacheUtils.getCacheValue('mini_app.split_open')).toBe(true)
    expect(MockUseCacheUtils.getCacheValue('mini_app.split_id')).toBe('right-app')
  })

  it('cycles tabs via command handlers', () => {
    mocks.tabs = [
      ...mocks.tabs,
      { id: 'tab2', isDormant: false, title: 'Tab 2', type: 'route', url: '/app/files' },
      { id: 'tab3', isDormant: false, title: 'Tab 3', type: 'route', url: '/app/agents' }
    ]

    // home -> next -> tab2
    const { rerender } = render(<AppShell />)
    mocks.commandHandlers.get('tab.next')?.handler()
    expect(mocks.setActiveTab).toHaveBeenCalledWith('tab2')

    // tab3 -> next -> home
    mocks.activeTabId = 'tab3'
    rerender(<AppShell />)
    mocks.setActiveTab.mockClear()
    mocks.commandHandlers.get('tab.next')?.handler()
    expect(mocks.setActiveTab).toHaveBeenCalledWith('home')

    // tab2 -> prev -> home
    mocks.activeTabId = 'tab2'
    rerender(<AppShell />)
    mocks.setActiveTab.mockClear()
    mocks.commandHandlers.get('tab.prev')?.handler()
    expect(mocks.setActiveTab).toHaveBeenCalledWith('home')

    // home -> prev -> tab3
    mocks.activeTabId = 'home'
    rerender(<AppShell />)
    mocks.setActiveTab.mockClear()
    mocks.commandHandlers.get('tab.prev')?.handler()
    expect(mocks.setActiveTab).toHaveBeenCalledWith('tab3')
  })

  it('disables tab cycling commands when there is no reachable next tab', () => {
    const { rerender } = render(<AppShell />)

    expect(mocks.commandHandlers.get('tab.next')?.options).toEqual({ enabled: false })
    expect(mocks.commandHandlers.get('tab.prev')?.options).toEqual({ enabled: false })

    mocks.tabs = [...mocks.tabs, { id: 'tab2', isDormant: false, title: 'Tab 2', type: 'route', url: '/app/files' }]
    mocks.activeTabId = 'missing'
    rerender(<AppShell />)

    expect(mocks.commandHandlers.get('tab.next')?.options).toEqual({ enabled: false })
    expect(mocks.commandHandlers.get('tab.prev')?.options).toEqual({ enabled: false })

    mocks.activeTabId = 'home'
    rerender(<AppShell />)

    expect(mocks.commandHandlers.get('tab.next')?.options).toEqual({ enabled: true })
    expect(mocks.commandHandlers.get('tab.prev')?.options).toEqual({ enabled: true })
  })
})
