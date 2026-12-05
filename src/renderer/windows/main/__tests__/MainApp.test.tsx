import '@testing-library/jest-dom/vitest'
import { MockUsePreferenceUtils } from '@test-mocks/renderer/usePreference'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { SWRConfig } from 'swr'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createSidebarShortcutId, type SidebarShortcutTarget } from '@shared/data/preference/preferenceTypes'

const getPersonalStatus = vi.hoisted(() => vi.fn(async (_route: string): Promise<unknown> => ({ signedIn: false })))
vi.mock('@renderer/ipc', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/ipc')>()),
  ipcApi: { request: getPersonalStatus }
}))

vi.mock('../privacy/PrivacyPolicyUpdateGate', () => ({
  PrivacyPolicyUpdateGate: () => <div data-testid="privacy-policy-gate">privacy-policy-gate</div>
}))

const tabsProviderMock = vi.hoisted(() => ({ lastInitialDefaultTab: null as unknown }))

vi.mock('@renderer/components/layout/TabsProvider', () => ({
  TabsProvider: ({ children, initialDefaultTab }: { children: ReactNode; initialDefaultTab?: unknown }) => {
    tabsProviderMock.lastInitialDefaultTab = initialDefaultTab
    return <div data-testid="tabs-provider">{children}</div>
  }
}))

vi.mock('@renderer/components/layout/AppShell', () => ({
  AppShell: () => <div data-testid="app-shell">app-shell</div>
}))

vi.mock('@renderer/hooks/useWindowRuntime', () => ({ useWindowRuntime: () => {} }))
vi.mock('@renderer/hooks/tab', () => ({ useMainWindowNavigation: () => {} }))
vi.mock('@renderer/hooks/useStorageMonitorNotification', () => ({ useStorageMonitorNotification: () => {} }))
vi.mock('@renderer/components/ConversationNotificationRuntime', () => ({
  ConversationNotificationRuntime: () => null
}))
vi.mock('../hooks/useAutoBackupEvents', () => ({ useAutoBackupEvents: () => {} }))
vi.mock('../hooks/useTopicNamingErrorNotification', () => ({ useTopicNamingErrorNotification: () => {} }))
vi.mock('../hooks/useAppUpdateHandler', () => ({ useAppUpdateHandler: () => {} }))
vi.mock('@renderer/components/PopupHost', () => ({ PopupHost: () => null }))
vi.mock('@renderer/components/ToastHost', () => ({ default: () => null }))
// Recovery has its own integration tests; this shell harness intentionally omits its providers.
vi.mock('@renderer/windows/WindowFileEditRecovery', () => ({ WindowFileEditRecovery: () => null }))
vi.mock('@renderer/components/ThemeProvider', () => ({
  ThemeProvider: () => {
    throw new Error('theme provider boom')
  }
}))

import MainApp, { MainWindowContent } from '../MainApp'

function appendBootSpinner() {
  const spinner = document.createElement('div')
  spinner.id = 'spinner'
  document.body.appendChild(spinner)
}

function appShortcut(resourceId: string) {
  const target: SidebarShortcutTarget = { kind: 'resource', locator: { providerId: 'core.app', resourceId } }
  return { type: 'shortcut' as const, id: createSidebarShortcutId(target), target }
}

describe('MainWindowContent', () => {
  beforeEach(() => {
    MockUsePreferenceUtils.resetMocks()
    getPersonalStatus.mockResolvedValue({ signedIn: false })
  })

  it('opens the workspace for a signed-in profile with no provider configured', async () => {
    MockUsePreferenceUtils.setPreferenceValue('app.onboarding.provider_setup.status', 'pending')
    getPersonalStatus.mockResolvedValueOnce({ signedIn: true })
    render(<MainWindowContent />)

    expect(await screen.findByTestId('app-shell')).toBeInTheDocument()
    expect(screen.queryByTestId('onboarding-page')).not.toBeInTheDocument()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('requires sign-in even when the old first-run setup was skipped', async () => {
    MockUsePreferenceUtils.setPreferenceValue('app.onboarding.provider_setup.status', 'skipped')
    appendBootSpinner()
    render(<MainWindowContent />)

    expect(await screen.findByRole('heading', { name: 'MEA Cowork' })).toBeInTheDocument()
    expect(screen.queryByTestId('tabs-provider')).not.toBeInTheDocument()
    expect(screen.queryByTestId('app-shell')).not.toBeInTheDocument()
    expect(screen.queryByTestId('privacy-policy-gate')).not.toBeInTheDocument()
    expect(document.getElementById('spinner')).toBeNull()
  })

  it('replaces browser authorization with the migration decision and shows progress after accepting', async () => {
    let phase = 'prompt'
    getPersonalStatus.mockImplementation(async (route) => {
      if (route === 'enterprise.personal.oauth_status') {
        return { attemptId: 'authorized', phase: 'activating', error: null, migration: { username: 'admin', phase } }
      }
      if (route === 'enterprise.personal.legacy_import') {
        phase = 'migrating'
        return true
      }
      return { signedIn: false }
    })

    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <MainWindowContent />
      </SWRConfig>
    )

    const migrate = await screen.findByRole('button', { name: '迁移数据' })
    expect(screen.queryByRole('heading', { name: 'MEA Cowork' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('app-shell')).not.toBeInTheDocument()
    fireEvent.click(migrate)

    expect(await screen.findByRole('heading', { name: '正在迁移本地数据' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '跳过' })).not.toBeInTheDocument()
  })

  it('lands on the new-task page as the startup default tab regardless of sidebar favorites', async () => {
    MockUsePreferenceUtils.setPreferenceValue('app.onboarding.provider_setup.status', 'completed')
    MockUsePreferenceUtils.setPreferenceValue('ui.sidebar_shortcut', [appShortcut('agents'), appShortcut('translate')])
    MockUsePreferenceUtils.setPreferenceValue('feature.paintings.default_provider', 'zhipu')

    getPersonalStatus.mockResolvedValueOnce({ signedIn: true })
    render(<MainWindowContent />)

    await screen.findByTestId('app-shell')
    expect(tabsProviderMock.lastInitialDefaultTab).toMatchObject({ url: '/app/new-task' })
  })

  it('lands on the new-task page when no sidebar app is visible', async () => {
    MockUsePreferenceUtils.setPreferenceValue('app.onboarding.provider_setup.status', 'completed')
    MockUsePreferenceUtils.setPreferenceValue('ui.sidebar_shortcut', [])
    MockUsePreferenceUtils.setPreferenceValue('feature.paintings.default_provider', 'zhipu')

    getPersonalStatus.mockResolvedValueOnce({ signedIn: true })
    render(<MainWindowContent />)

    await screen.findByTestId('app-shell')
    expect(tabsProviderMock.lastInitialDefaultTab).toMatchObject({ url: '/app/new-task' })
  })
})

describe('MainApp top-level error boundary', () => {
  it('shows the window fatal fallback instead of a white screen when a provider throws', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    appendBootSpinner()

    render(<MainApp />)

    expect(screen.getByRole('alert')).toHaveTextContent('theme provider boom')
    expect(document.getElementById('spinner')).toBeNull()
    consoleError.mockRestore()
  })
})
