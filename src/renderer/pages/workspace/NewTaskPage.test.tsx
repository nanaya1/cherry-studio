// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { QuickPanelProvider } from '@renderer/components/QuickPanel'

type SkillFixture = {
  id: string
  name: string
  description: string
  folderName: string
  isGlobalEnabled: boolean
  isEnabled: boolean
}

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  reuseOrCreateTopic: vi.fn(),
  reuseOrCreateSession: vi.fn(),
  streamOpen: vi.fn(),
  seedChatMessages: vi.fn(),
  seedAgentMessages: vi.fn(),
  invalidateCache: vi.fn(),
  closeConversationTabs: vi.fn(),
  toastError: vi.fn(),
  updateModel: vi.fn(),
  updateSession: vi.fn(),
  preferenceValues: {} as Record<string, unknown>,
  agentModel: null as string | null,
  assistants: [{ id: 'assistant-1' }, { id: 'assistant-2' }],
  agents: [
    { id: 'agent-1', name: 'Custom agent', configuration: {} },
    { id: 'craftsman-agent', name: 'User-renamed builtin', configuration: { builtin_role: 'assistant' } }
  ],
  lastUsedAssistantId: 'assistant-2' as string | null,
  setLastUsedAssistantId: vi.fn(),
  routeSearch: {} as { mode?: 'chat' | 'agent'; skillId?: string },
  globalSkills: [] as SkillFixture[],
  agentSkillsByAgent: {} as Record<string, SkillFixture[]>,
  updateAgent: vi.fn(),
  updateGlobalEnabled: vi.fn(),
  refreshAgentSkills: vi.fn(),
  renderQuickPanelHarness: false,
  chatProps: undefined as Record<string, unknown> | undefined,
  agentProps: undefined as Record<string, unknown> | undefined
}))

vi.mock('@renderer/components/VirtualList', async () => {
  const React = await import('react')
  return {
    DynamicVirtualList: ({
      children,
      list,
      ref
    }: {
      children: (item: { id?: string }, index: number) => ReactNode
      list: Array<{ id?: string }>
      ref?: React.Ref<{ scrollToIndex: () => void; scrollToOffset: () => void }>
    }) => {
      React.useImperativeHandle(ref, () => ({ scrollToIndex: vi.fn(), scrollToOffset: vi.fn() }))
      return React.createElement(
        'div',
        null,
        list.map((item, index) => React.createElement(React.Fragment, { key: item.id ?? index }, children(item, index)))
      )
    }
  }
})

vi.mock('@cherrystudio/ui', async () => {
  const React = await import('react')
  return {
    Alert: ({ action, message }: { action?: ReactNode; message?: ReactNode }) =>
      React.createElement('div', { role: 'alert' }, message, action),
    Button: ({
      children,
      loading,
      size,
      variant,
      ...props
    }: ComponentProps<'button'> & { loading?: boolean; size?: string; variant?: string }) => {
      void loading
      void size
      void variant
      return React.createElement('button', props, children)
    },
    Tabs: ({ children, onValueChange }: { children: ReactNode; onValueChange?: () => void }) => {
      void onValueChange
      return React.createElement('div', null, children)
    },
    TabsContent: ({ children }: { children: ReactNode }) => React.createElement('div', null, children),
    TabsList: ({ children }: { children: ReactNode }) => React.createElement('div', null, children),
    TabsTrigger: ({ children }: { children: ReactNode }) => React.createElement('button', null, children),
    Kbd: ({ children }: { children: ReactNode }) => React.createElement('kbd', null, children)
  }
})

vi.mock('@logger', () => ({
  loggerService: {
    withContext: () => ({ error: vi.fn() })
  }
}))

vi.mock('@renderer/assets/images/logo.png', () => ({ default: 'logo.png' }))

vi.mock('@renderer/components/composer/variants/ChatComposer', async () => {
  const React = await import('react')
  const { QuickPanelView, useQuickPanel } = await import('@renderer/components/QuickPanel')
  const chatInputAdapter = {
    deleteTriggerRange: vi.fn(),
    focus: vi.fn(),
    getCursorOffset: () => 1,
    getText: () => '/',
    insertText: vi.fn(),
    subscribeInput: vi.fn()
  }

  return {
    ChatPlacementComposer: (props: Record<string, unknown>) => {
      mocks.chatProps = props
      if (!mocks.renderQuickPanelHarness) return React.createElement('div', { 'aria-label': 'chat-composer' })

      const ChatQuickPanelHarness = () => {
        const quickPanel = useQuickPanel()
        return React.createElement(
          React.Fragment,
          null,
          React.createElement('output', { 'aria-label': 'quick-panel-visible' }, String(quickPanel.isVisible)),
          React.createElement(
            'output',
            { 'aria-label': 'chat-quick-panel-fill' },
            String(quickPanel.fillToAvailableHeight)
          ),
          React.createElement(
            'button',
            {
              onClick: () =>
                quickPanel.open({
                  list: Array.from({ length: 10 }, (_, index) => ({
                    id: `chat-action-${index}`,
                    label: index === 0 ? 'Chat action' : `Chat action ${index + 1}`,
                    icon: undefined
                  })),
                  symbol: '/',
                  queryAnchor: 0,
                  trackInputQuery: true,
                  triggerInfo: { type: 'input', position: 0, originalText: '/' }
                })
            },
            'Type slash'
          ),
          React.createElement(QuickPanelView, { inputAdapter: chatInputAdapter })
        )
      }

      return React.createElement(ChatQuickPanelHarness)
    }
  }
})

vi.mock('@renderer/components/composer/variants/AgentComposer', async () => {
  const React = await import('react')
  const { QuickPanelView, useQuickPanel } = await import('@renderer/components/QuickPanel')
  const agentInputAdapter = {
    deleteTriggerRange: vi.fn(),
    focus: vi.fn(),
    getCursorOffset: () => 0,
    getText: () => '',
    insertText: vi.fn(),
    subscribeInput: vi.fn()
  }

  return {
    AgentHomeComposer: (props: Record<string, unknown>) => {
      mocks.agentProps = props
      const quickPanel = useQuickPanel()
      React.useEffect(() => {
        if (quickPanel.isVisible && quickPanel.triggerInfo?.type === 'input') {
          quickPanel.close('input_trigger_removed')
        }
      }, [quickPanel])

      return React.createElement(
        'div',
        { 'aria-label': 'agent-composer' },
        React.createElement(
          'button',
          { onClick: () => (props.onAgentChange as (id: string) => void)('agent-1') },
          'Select agent'
        ),
        mocks.renderQuickPanelHarness
          ? React.createElement(
              React.Fragment,
              null,
              React.createElement(
                'output',
                { 'aria-label': 'agent-quick-panel-fill' },
                String(quickPanel.fillToAvailableHeight)
              ),
              React.createElement(QuickPanelView, { inputAdapter: agentInputAdapter })
            )
          : null
      )
    }
  }
})

vi.mock('@renderer/data/hooks/useCache', () => ({
  usePersistCache: () => [mocks.lastUsedAssistantId, mocks.setLastUsedAssistantId]
}))

vi.mock('@renderer/data/hooks/usePreference', () => ({
  usePreference: (key: string) => [mocks.preferenceValues[key] ?? null, vi.fn()]
}))

vi.mock('@renderer/data/hooks/useDataApi', () => ({
  useInvalidateCache: () => mocks.invalidateCache,
  useQuery: (path: string) => ({
    data: path === '/agents' ? { items: mocks.agents } : path === '/skills' ? mocks.globalSkills : [],
    isLoading: false,
    isRefreshing: false,
    error: undefined
  })
}))

vi.mock('@renderer/hooks/agent/useAgent', () => ({
  useAgent: (id: string | null) => ({
    agent: id ? { ...mocks.agents.find((agent) => agent.id === id), id, model: mocks.agentModel } : undefined,
    isLoading: false
  }),
  useUpdateAgent: () => ({ updateModel: mocks.updateModel })
}))

vi.mock('@renderer/hooks/agent/useSession', () => ({
  useUpdateSession: () => ({ updateSession: mocks.updateSession })
}))

vi.mock('@renderer/hooks/resourceCatalog', () => ({
  useAgentMutationsById: () => ({ updateAgent: mocks.updateAgent }),
  useSkillMutationsById: () => ({ updateGlobalEnabled: mocks.updateGlobalEnabled })
}))

vi.mock('@renderer/hooks/resourceViewSources', () => ({
  useAssistantTopicsSource: () => ({ reuseOrCreateTopic: mocks.reuseOrCreateTopic }),
  useAgentSessionsSource: () => ({ reuseOrCreateSession: mocks.reuseOrCreateSession })
}))

vi.mock('@renderer/hooks/tab', () => ({
  useCurrentTabId: () => 'tab-1',
  useCloseConversationTabs: () => mocks.closeConversationTabs
}))

vi.mock('@renderer/hooks/useAgentSessionParts', () => ({
  useAgentSessionParts: () => ({ seedReservedMessages: mocks.seedAgentMessages })
}))

vi.mock('@renderer/hooks/useAssistant', () => ({
  useAssistant: () => ({ assistant: undefined, model: undefined }),
  useAssistants: () => ({
    assistants: mocks.assistants,
    hasLoaded: true,
    isLoading: false,
    isRefreshing: false
  })
}))

vi.mock('@renderer/hooks/useModel', () => ({
  useModelById: () => ({ model: { id: 'model' }, isLoading: false })
}))

vi.mock('@renderer/hooks/useProvider', () => ({
  useProviders: () => ({ providers: [] })
}))

vi.mock('@renderer/hooks/useSkills', () => ({
  useInstalledSkills: (agentId?: string) => ({
    skills: agentId ? (mocks.agentSkillsByAgent[agentId] ?? []) : [],
    loading: false,
    refreshing: false,
    error: null,
    refresh: mocks.refreshAgentSkills
  })
}))

vi.mock('@renderer/hooks/useTopicMessages', () => ({
  useTopicMessages: () => ({ mutate: vi.fn() })
}))

vi.mock('@renderer/ipc', () => ({
  ipcApi: {
    request: (...args: unknown[]) => mocks.streamOpen(...args)
  }
}))

vi.mock('@renderer/hooks/useTopicMessagesCache', () => ({
  useTopicMessagesCache: () => ({ seedReservedMessages: mocks.seedChatMessages })
}))

vi.mock('@renderer/services/aiTransport', () => ({
  getStreamBlockedMessage: () => 'Blocked'
}))

vi.mock('@renderer/services/toast', () => ({
  toast: { error: mocks.toastError }
}))

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
  useSearch: () => mocks.routeSearch
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'zh-CN', resolvedLanguage: 'zh-CN' }
  })
}))

import NewTaskPage from './NewTaskPage'

type ChatOnSend = (text: string, options?: Record<string, unknown>) => Promise<boolean>
type AgentOnSend = (message?: { text: string }, options?: Record<string, unknown>) => Promise<boolean>

const getChatOnSend = () => mocks.chatProps?.onSend as ChatOnSend
const getChatOnAssistantChange = () => mocks.chatProps?.onDraftAssistantChange as (id: string | null) => void
const getAgentOnSend = () => mocks.agentProps?.sendMessage as AgentOnSend
const getAgentOnChange = () => mocks.agentProps?.onAgentChange as (id: string | null) => void
const getAgentOnWorkspaceChange = () => mocks.agentProps?.onWorkspaceChange as (id: string | null) => void

async function selectAgent() {
  await userEvent.click(screen.getByRole('button', { name: 'Select agent' }))
  expect(mocks.agentProps?.agentId).toBe('agent-1')
}

beforeEach(() => {
  mocks.assistants = [{ id: 'assistant-1' }, { id: 'assistant-2' }]
  mocks.agents = [
    { id: 'agent-1', name: 'Custom agent', configuration: {} },
    { id: 'craftsman-agent', name: 'User-renamed builtin', configuration: { builtin_role: 'assistant' } }
  ]
  mocks.lastUsedAssistantId = 'assistant-2'
  mocks.renderQuickPanelHarness = false
  mocks.routeSearch = {}
  mocks.globalSkills = []
  mocks.agentSkillsByAgent = {}
  mocks.updateAgent.mockResolvedValue({})
  mocks.updateGlobalEnabled.mockResolvedValue({})
  mocks.refreshAgentSkills.mockResolvedValue(undefined)
  mocks.preferenceValues = { 'chat.default_model_id': 'provider:model' }
  mocks.agentModel = null
  mocks.updateModel.mockResolvedValue({ id: 'craftsman-agent' })
  mocks.updateSession.mockResolvedValue({ id: 'session-1', model: 'provider::draft' })
  mocks.reuseOrCreateTopic.mockResolvedValue({ topic: { id: 'topic-1' } })
  mocks.reuseOrCreateSession.mockResolvedValue({
    session: { id: 'session-1' },
    deletedDuplicateSessionIds: []
  })
  mocks.streamOpen.mockResolvedValue({ mode: 'started', reservedMessages: [] })
  mocks.seedChatMessages.mockResolvedValue(undefined)
  mocks.seedAgentMessages.mockResolvedValue(undefined)
  mocks.invalidateCache.mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  mocks.chatProps = undefined
  mocks.agentProps = undefined
})

describe('NewTaskPage', () => {
  it('keeps the MEA new-task composer layout switches enabled', () => {
    render(<NewTaskPage />)

    expect(mocks.chatProps?.showAssistantControl).toBe(false)
    expect(mocks.chatProps?.modelControlInSendAccessory).toBe(true)
    expect(mocks.chatProps?.hideBelowControls).toBe(true)
    expect(mocks.agentProps?.showAgentControl).toBe(false)
    expect(mocks.agentProps?.modelControlInSendAccessory).toBe(true)
    expect(mocks.agentProps?.toolShortcutsBeforeContextControls).toBe(true)
  })

  it('keeps the chat slash panel open while the inactive agent composer is mounted', async () => {
    mocks.renderQuickPanelHarness = true
    const user = userEvent.setup()

    render(
      <QuickPanelProvider>
        <NewTaskPage />
      </QuickPanelProvider>
    )

    await user.click(screen.getByRole('button', { name: 'Type slash' }))

    await waitFor(() => expect(screen.getByLabelText('quick-panel-visible')).toHaveTextContent('true'))
    expect(screen.getByText('Chat action')).toBeVisible()
  })

  it('caps both new-task quick panels to the height available above their composers', async () => {
    mocks.renderQuickPanelHarness = true
    const user = userEvent.setup()
    const getRectSpy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function rectFor(this: HTMLElement) {
        const top = this.dataset.composerDockLayer !== undefined ? 100 : 0
        const bottom = this.dataset.testid === 'quick-panel' ? 400 : top
        return {
          x: 0,
          y: top,
          top,
          right: 0,
          bottom,
          left: 0,
          width: 0,
          height: bottom - top,
          toJSON: () => ({})
        }
      })

    try {
      render(<NewTaskPage />)
      await user.click(screen.getByRole('button', { name: 'Type slash' }))

      await waitFor(() => {
        expect(screen.getByLabelText('chat-quick-panel-fill')).toHaveTextContent('true')
        expect(screen.getByLabelText('agent-quick-panel-fill')).toHaveTextContent('true')
        expect(screen.getAllByTestId('quick-panel')[0]).toHaveStyle({ maxHeight: '292px' })
      })
      expect(screen.getAllByTestId('quick-panel')).toHaveLength(2)
      expect(screen.getAllByTestId('quick-panel').every((panel) => panel.closest('[data-composer-dock-layer]'))).toBe(
        true
      )
    } finally {
      getRectSpy.mockRestore()
    }
  })

  it('uses the shared default assistant priority for new chat tasks', () => {
    render(<NewTaskPage />)

    expect(mocks.chatProps?.assistantId).toBe('assistant-2')
  })

  it('selects the builtin craftsman agent by role for new agent tasks', async () => {
    render(<NewTaskPage />)

    await waitFor(() => expect(mocks.agentProps?.agentId).toBe('craftsman-agent'))
    expect(mocks.agentProps?.sendDisabled).toBe(false)
  })

  it('provisions the default model onto the builtin craftsman agent without one', async () => {
    render(<NewTaskPage />)

    await waitFor(() =>
      expect(mocks.updateModel).toHaveBeenCalledWith(
        { agentId: 'craftsman-agent', modelId: 'provider:model' },
        { showSuccessToast: false }
      )
    )
  })

  it('does not provision a model when the default model is unset or the managed CherryAI default', () => {
    mocks.preferenceValues = { 'chat.default_model_id': null }
    render(<NewTaskPage />)
    expect(mocks.updateModel).not.toHaveBeenCalled()

    cleanup()
    mocks.preferenceValues = { 'chat.default_model_id': 'cherryai::qwen' }
    render(<NewTaskPage />)
    expect(mocks.updateModel).not.toHaveBeenCalled()
  })

  it('does not provision a model when the craftsman agent already has one or a custom agent is selected', async () => {
    mocks.agentModel = 'provider:custom'
    render(<NewTaskPage />)
    await waitFor(() => expect(mocks.agentProps?.agentId).toBe('craftsman-agent'))
    expect(mocks.updateModel).not.toHaveBeenCalled()

    cleanup()
    mocks.agentModel = null
    mocks.agents = [{ id: 'agent-1', name: 'Custom agent', configuration: {} }]
    render(<NewTaskPage />)
    await userEvent.click(screen.getByRole('button', { name: 'Select agent' }))
    await waitFor(() => expect(mocks.agentProps?.agentId).toBe('agent-1'))
    expect(mocks.updateModel).not.toHaveBeenCalled()
  })

  it('keeps the same agent composer visible before and after selecting an agent', async () => {
    render(<NewTaskPage />)

    const composer = screen.getByLabelText('agent-composer')
    expect(mocks.chatProps?.scopeKey).toBe('new-task:tab-1:chat')
    // v2.1.4 uses the temporary session id as the agent draft boundary.
    expect(mocks.agentProps?.sessionId).toBe('new-task:tab-1:agent:pending')
    await waitFor(() => expect(mocks.agentProps?.agentId).toBe('craftsman-agent'))

    await selectAgent()

    expect(screen.getByLabelText('agent-composer')).toBe(composer)
    expect(mocks.agentProps?.sessionId).toBe('new-task:tab-1:agent:pending')
    expect(mocks.agentProps?.sendDisabled).toBe(false)
    expect(screen.getByLabelText('chat-composer')).toBeInTheDocument()
  })

  it('restores global enablement and binds an unbound launch skill before injecting it', async () => {
    const skill = {
      id: 'skill-1',
      name: 'Review Helper',
      description: 'Review changes',
      folderName: 'review-helper',
      isGlobalEnabled: false,
      isEnabled: false
    }
    mocks.routeSearch = { mode: 'agent', skillId: skill.id }
    mocks.globalSkills = [skill]
    mocks.updateGlobalEnabled.mockImplementation(async () => {
      skill.isGlobalEnabled = true
      return skill
    })
    mocks.updateAgent.mockImplementation(async () => {
      mocks.agentSkillsByAgent['craftsman-agent'] = [{ ...skill, isEnabled: true }]
      return {}
    })
    render(<NewTaskPage />)

    await waitFor(() => expect(mocks.agentProps?.agentId).toBe('craftsman-agent'))
    expect(mocks.agentProps?.sendDisabled).toBe(true)
    expect(mocks.agentProps?.launchOptions).toBeUndefined()

    await userEvent.click(screen.getByRole('button', { name: 'workspace.newTask.skill.bindAction' }))

    await waitFor(() => expect(mocks.agentProps?.sendDisabled).toBe(false))
    expect(mocks.updateGlobalEnabled).toHaveBeenCalledWith(true)
    expect(mocks.updateAgent).toHaveBeenCalledWith({ skillUpdates: [{ skillId: 'skill-1', isEnabled: true }] })
    expect(mocks.updateGlobalEnabled.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.updateAgent.mock.invocationCallOrder[0]
    )
    expect(mocks.agentProps?.launchOptions).toBeDefined()
  })

  it('rechecks the launch skill when the user switches agents', async () => {
    const skill = {
      id: 'skill-1',
      name: 'Review Helper',
      description: 'Review changes',
      folderName: 'review-helper',
      isGlobalEnabled: true,
      isEnabled: true
    }
    mocks.routeSearch = { mode: 'agent', skillId: skill.id }
    mocks.globalSkills = [skill]
    mocks.agentSkillsByAgent['craftsman-agent'] = [skill]
    render(<NewTaskPage />)

    await waitFor(() => expect(mocks.agentProps?.launchOptions).toBeDefined())
    await selectAgent()

    expect(mocks.agentProps?.sendDisabled).toBe(true)
    expect(mocks.agentProps?.launchOptions).toBeUndefined()
    expect(screen.getByRole('button', { name: 'workspace.newTask.skill.bindAction' })).toBeInTheDocument()
  })

  it('keeps an unavailable launch skill out of the composer', async () => {
    mocks.routeSearch = { mode: 'agent', skillId: 'missing-skill' }
    render(<NewTaskPage />)

    await waitFor(() => expect(mocks.agentProps?.agentId).toBe('craftsman-agent'))
    expect(screen.getByText('workspace.newTask.skill.unavailable')).toBeInTheDocument()
    expect(mocks.agentProps?.sendDisabled).toBe(true)
    expect(mocks.agentProps?.launchOptions).toBeUndefined()
  })

  it('replaces the current tab after a successful chat send is synchronized', async () => {
    render(<NewTaskPage />)

    const send = getChatOnSend()('hello')

    await waitFor(() => expect(mocks.seedChatMessages).toHaveBeenCalledWith([], { preserveActiveNode: undefined }))
    await expect(send).resolves.toBe(true)
    expect(mocks.streamOpen).toHaveBeenCalledWith('ai.stream.open', {
      trigger: 'submit-message',
      topicId: 'topic-1',
      mentionedModelIds: undefined,
      userMessageParts: [{ type: 'text', text: 'hello' }],
      targetMode: undefined,
      reasoningEffort: undefined,
      serviceTier: undefined
    })
    expect(mocks.navigate).not.toHaveBeenCalled()
    act(() => (mocks.chatProps!.onDraftCleared as () => void)())
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/app/chat',
      search: { topicId: 'topic-1' },
      replace: true
    })
  })

  it('replaces the current tab after a successful agent send is synchronized', async () => {
    render(<NewTaskPage />)
    await selectAgent()

    const send = getAgentOnSend()(undefined, {
      body: { userMessageParts: [{ type: 'text', text: 'hello' }] }
    })

    await waitFor(() => expect(mocks.seedAgentMessages).toHaveBeenCalledWith([]))
    await expect(send).resolves.toBe(true)
    expect(mocks.streamOpen).toHaveBeenCalledWith('ai.stream.open', {
      trigger: 'submit-message',
      topicId: 'agent-session:session-1',
      userMessageParts: [{ type: 'text', text: 'hello' }],
      reasoningEffort: undefined,
      serviceTier: undefined
    })
    expect(mocks.navigate).not.toHaveBeenCalled()
    act(() => (mocks.agentProps!.onDraftCleared as () => void)())
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/app/agents',
      search: { sessionId: 'session-1' },
      replace: true
    })
  })

  it('finishes a started chat send without reopening the stream when local synchronization fails', async () => {
    mocks.seedChatMessages.mockRejectedValueOnce(new Error('seed failed'))
    render(<NewTaskPage />)

    const first = getChatOnSend()('first')
    await waitFor(() => expect(mocks.seedChatMessages).toHaveBeenCalled())
    await expect(first).resolves.toBe(true)
    await expect(getChatOnSend()('second')).resolves.toBe(false)

    expect(mocks.streamOpen).toHaveBeenCalledTimes(1)
    // MEA:new-task-draft-clearing 已受理发送即使同步失败，也要在清理后导航。
    act(() => ((mocks.chatProps?.onDraftCleared ?? mocks.agentProps?.onDraftCleared) as (() => void) | undefined)?.())
    expect(mocks.navigate).toHaveBeenCalledTimes(1)
  })

  it('finishes a started agent send without reopening the stream when local synchronization fails', async () => {
    mocks.invalidateCache.mockRejectedValueOnce(new Error('invalidate failed'))
    render(<NewTaskPage />)
    await selectAgent()
    const options = { body: { userMessageParts: [{ type: 'text', text: 'hello' }] } }

    const first = getAgentOnSend()(undefined, options)
    await waitFor(() => expect(mocks.seedAgentMessages).toHaveBeenCalled())
    await expect(first).resolves.toBe(true)
    await expect(getAgentOnSend()(undefined, options)).resolves.toBe(false)

    expect(mocks.streamOpen).toHaveBeenCalledTimes(1)
    // MEA:new-task-draft-clearing 已受理发送即使同步失败，也要在清理后导航。
    act(() => ((mocks.chatProps?.onDraftCleared ?? mocks.agentProps?.onDraftCleared) as (() => void) | undefined)?.())
    expect(mocks.navigate).toHaveBeenCalledTimes(1)
  })

  it('saves the draft model on the first session before opening its stream', async () => {
    mocks.agentModel = 'provider::default'
    render(<NewTaskPage />)
    act(() => (mocks.agentProps?.onDraftModelChange as (model: { id: string }) => void)({ id: 'provider::draft' }))
    expect(mocks.updateSession).not.toHaveBeenCalled()
    mocks.updateSession.mockImplementationOnce(async () => {
      expect(mocks.streamOpen).not.toHaveBeenCalled()
      return { id: 'session-1', model: 'provider::draft' }
    })

    await expect(
      getAgentOnSend()(undefined, { body: { userMessageParts: [{ type: 'text', text: 'hello' }] } })
    ).resolves.toBe(true)
    expect(mocks.updateSession).toHaveBeenCalledWith(
      { id: 'session-1', model: 'provider::draft' },
      { showSuccessToast: false }
    )
    expect(mocks.updateModel).not.toHaveBeenCalled()
  })

  it.each([
    ['topic creation fails', () => mocks.reuseOrCreateTopic.mockRejectedValueOnce(new Error('create failed'))],
    ['stream opening fails', () => mocks.streamOpen.mockRejectedValueOnce(new Error('open failed'))],
    ['stream opening is blocked', () => mocks.streamOpen.mockResolvedValueOnce({ mode: 'blocked', message: 'blocked' })]
  ])('keeps the chat draft when %s', async (_name, arrange) => {
    arrange()
    render(<NewTaskPage />)

    await expect(getChatOnSend()('hello')).resolves.toBe(false)

    expect(mocks.seedChatMessages).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it.each([
    ['session creation fails', () => mocks.reuseOrCreateSession.mockRejectedValueOnce(new Error('create failed'))],
    ['stream opening fails', () => mocks.streamOpen.mockRejectedValueOnce(new Error('open failed'))],
    ['stream opening is blocked', () => mocks.streamOpen.mockResolvedValueOnce({ mode: 'blocked', message: 'blocked' })]
  ])('keeps the agent draft when %s', async (_name, arrange) => {
    arrange()
    render(<NewTaskPage />)
    await selectAgent()

    await expect(
      getAgentOnSend()(undefined, { body: { userMessageParts: [{ type: 'text', text: 'hello' }] } })
    ).resolves.toBe(false)

    expect(mocks.seedAgentMessages).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('prevents duplicate chat creation and stream opening while the first send is pending', async () => {
    let resolveCreation: ((value: { topic: { id: string } }) => void) | undefined
    mocks.reuseOrCreateTopic.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCreation = resolve
      })
    )
    render(<NewTaskPage />)

    const first = getChatOnSend()('first')
    const second = getChatOnSend()('second')

    await expect(second).resolves.toBe(false)
    expect(mocks.reuseOrCreateTopic).toHaveBeenCalledTimes(1)

    await act(async () => resolveCreation?.({ topic: { id: 'topic-1' } }))
    await expect(first).resolves.toBe(true)
    expect(mocks.streamOpen).toHaveBeenCalledTimes(1)
  })

  it('ignores assistant changes after chat acknowledgement while seed synchronization is pending', async () => {
    let resolveSeed: (() => void) | undefined
    mocks.seedChatMessages.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveSeed = resolve
      })
    )
    render(<NewTaskPage />)

    const send = getChatOnSend()('hello')
    await waitFor(() => expect(mocks.seedChatMessages).toHaveBeenCalled())
    act(() => getChatOnAssistantChange()('assistant-1'))

    expect(mocks.chatProps?.assistantId).toBe('assistant-2')
    expect(mocks.setLastUsedAssistantId).not.toHaveBeenCalled()

    await act(async () => resolveSeed?.())
    await expect(send).resolves.toBe(true)
    expect(mocks.navigate).not.toHaveBeenCalled()
    act(() => (mocks.chatProps!.onDraftCleared as () => void)())
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/app/chat',
      search: { topicId: 'topic-1' },
      replace: true
    })
  })

  it('abandons a pending chat send when the page unmounts', async () => {
    let resolveCreation: ((value: { topic: { id: string } }) => void) | undefined
    mocks.reuseOrCreateTopic.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCreation = resolve
      })
    )
    const view = render(<NewTaskPage />)

    const send = getChatOnSend()('hello')
    view.unmount()
    await act(async () => resolveCreation?.({ topic: { id: 'stale-topic' } }))

    await expect(send).resolves.toBe(false)
    expect(mocks.streamOpen).not.toHaveBeenCalled()
    expect(mocks.seedChatMessages).not.toHaveBeenCalled()
  })

  it('reuses the created chat topic when stream opening fails and the user retries', async () => {
    mocks.streamOpen.mockRejectedValueOnce(new Error('open failed'))
    render(<NewTaskPage />)

    await expect(getChatOnSend()('first')).resolves.toBe(false)
    const retry = getChatOnSend()('second')
    await waitFor(() => expect(mocks.seedChatMessages).toHaveBeenCalled())
    await expect(retry).resolves.toBe(true)

    expect(mocks.reuseOrCreateTopic).toHaveBeenCalledTimes(1)
    expect(mocks.streamOpen).toHaveBeenCalledTimes(2)
  })

  it('prevents duplicate agent creation and stream opening while the first send is pending', async () => {
    let resolveCreation:
      | ((value: { session: { id: string }; deletedDuplicateSessionIds: string[] }) => void)
      | undefined
    mocks.reuseOrCreateSession.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCreation = resolve
      })
    )
    render(<NewTaskPage />)
    await selectAgent()
    const options = { body: { userMessageParts: [{ type: 'text', text: 'hello' }] } }

    const first = getAgentOnSend()(undefined, options)
    const second = getAgentOnSend()(undefined, options)

    await expect(second).resolves.toBe(false)
    expect(mocks.reuseOrCreateSession).toHaveBeenCalledTimes(1)

    await act(async () => resolveCreation?.({ session: { id: 'session-1' }, deletedDuplicateSessionIds: [] }))
    await expect(first).resolves.toBe(true)
    expect(mocks.streamOpen).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['agent', () => getAgentOnChange()('agent-2')],
    ['workspace', () => getAgentOnWorkspaceChange()('workspace-1')]
  ])(
    'ignores %s changes after agent acknowledgement while seed synchronization is pending',
    async (_target, changeTarget) => {
      let resolveSeed: (() => void) | undefined
      mocks.seedAgentMessages.mockReturnValueOnce(
        new Promise<void>((resolve) => {
          resolveSeed = resolve
        })
      )
      render(<NewTaskPage />)
      await selectAgent()

      const send = getAgentOnSend()(undefined, {
        body: { userMessageParts: [{ type: 'text', text: 'hello' }] }
      })
      await waitFor(() => expect(mocks.seedAgentMessages).toHaveBeenCalled())
      act(changeTarget)

      expect(mocks.agentProps?.agentId).toBe('agent-1')
      expect(mocks.agentProps?.workspaceId).toBeNull()

      await act(async () => resolveSeed?.())
      await expect(send).resolves.toBe(true)
      act(() => (mocks.agentProps!.onDraftCleared as () => void)())
      expect(mocks.navigate).toHaveBeenCalledWith({
        to: '/app/agents',
        search: { sessionId: 'session-1' },
        replace: true
      })
    }
  )

  it('reuses the created agent session after an open failure', async () => {
    render(<NewTaskPage />)
    await selectAgent()
    const options = { body: { userMessageParts: [{ type: 'text', text: 'hello' }] } }
    mocks.streamOpen.mockRejectedValueOnce(new Error('open failed'))

    await expect(getAgentOnSend()(undefined, options)).resolves.toBe(false)
    const retry = getAgentOnSend()(undefined, options)
    await waitFor(() => expect(mocks.seedAgentMessages).toHaveBeenCalled())
    await expect(retry).resolves.toBe(true)

    expect(mocks.reuseOrCreateSession).toHaveBeenCalledTimes(1)
    expect(mocks.streamOpen).toHaveBeenCalledTimes(2)
  })
})
