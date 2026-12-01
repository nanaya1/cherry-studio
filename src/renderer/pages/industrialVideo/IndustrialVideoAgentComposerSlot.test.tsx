import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import IndustrialVideoAgentComposer from './IndustrialVideoAgentComposerSlot'
import IndustrialVideoGenerationLoading, { readGenerationProgress } from './IndustrialVideoGenerationLoading'

function IndustrialVideoAgentComposerSlot(props: ComponentProps<typeof IndustrialVideoAgentComposer>) {
  return (
    <>
      <IndustrialVideoAgentComposer {...props} />
      <IndustrialVideoGenerationLoading
        sessionId={props.sessionId}
        progress={readGenerationProgress({}, 'generating', null)}
      />
    </>
  )
}

const state = vi.hoisted(() => ({
  record: null as {
    sessionId?: string
    run?: string
    state: string
    unknownSubmissions: { operation?: string }[]
    control?: { phase: string; stopRequested: boolean; epoch?: number }
  } | null,
  job: null as { status: string } | null,
  error: '',
  refresh: vi.fn().mockResolvedValue(undefined)
}))
const request = vi.hoisted(() => vi.fn())
const notices = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('@renderer/ipc', () => ({ ipcApi: { request } }))
vi.mock('@renderer/services/toast', () => ({ toast: notices }))
vi.mock('./useIndustrialVideoProduction', () => ({ useIndustrialVideoProduction: () => state }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../agents/AgentComposerSlot', () => ({
  default: ({
    sendDisabled,
    taskBusy,
    taskStopping,
    stop,
    sendMessage,
    beforeSendDraft,
    blockedReasonOverride
  }: ComponentProps<typeof IndustrialVideoAgentComposerSlot>) => (
    <>
      <button
        type="button"
        disabled={sendDisabled}
        onClick={async () => {
          if (!beforeSendDraft || (await beforeSendDraft())) await sendMessage({ text: '重试提交' })
        }}>
        send
      </button>
      <span data-testid="blocked-reason">{blockedReasonOverride}</span>
      {taskBusy && (
        <button type="button" disabled={taskStopping} onClick={() => void stop()}>
          stop
        </button>
      )}
    </>
  )
}))

const baseProps: ComponentProps<typeof IndustrialVideoAgentComposerSlot> = {
  sessionId: 'video-1',
  session: { id: 'video-1' } as ComponentProps<typeof IndustrialVideoAgentComposerSlot>['session'],
  isStreaming: false,
  isMultiSelectMode: false,
  sendDisabled: false,
  stop: vi.fn().mockResolvedValue(undefined),
  sendMessage: vi.fn(),
  resendEditedMessage: vi.fn(),
  cancelEditing: vi.fn(),
  composerContext: {}
}

describe('industrial video server execution guard', () => {
  beforeEach(() => {
    state.record = { state: 'storyboard_submitted', unknownSubmissions: [] }
    state.job = null
    state.error = ''
    state.refresh.mockClear()
    request.mockReset().mockResolvedValue({ epoch: 1, phase: 'stopped', stopRequested: true })
  })

  it('模型已结束时后台制作不显示输入框暂停，保留独立停止及发送门禁', async () => {
    state.record = { state: 'generating', unknownSubmissions: [], control: { phase: 'active', stopRequested: false } }
    state.job = { status: 'running' }
    render(<IndustrialVideoAgentComposerSlot {...baseProps} />)
    expect(await screen.findByRole('button', { name: 'industrial_video.generation.stop' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'stop' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'send' })).toBeDisabled()
  })

  it('查询失败不在输入框展示横幅，发送保护保持，恢复后可发送', async () => {
    state.error = 'offline'
    const view = render(<IndustrialVideoAgentComposerSlot {...baseProps} />)
    await act(async () => {})
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(/状态暂时获取失败/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'send' })).toBeDisabled()
    state.error = ''
    view.rerender(<IndustrialVideoAgentComposerSlot {...baseProps} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'send' })).toBeEnabled())
  })

  it('先持久化停止门禁再中断 Agent，等待时禁止连点', async () => {
    let resolveGate!: (value: unknown) => void
    request.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveGate = resolve
        })
    )
    state.job = { status: 'running' }
    const stop = vi.fn().mockResolvedValue(undefined)
    render(<IndustrialVideoAgentComposerSlot {...baseProps} stop={stop} />)
    const pause = await screen.findByRole('button', { name: 'industrial_video.generation.stop' })
    fireEvent.click(pause)
    fireEvent.click(pause)
    expect(request).toHaveBeenCalledExactlyOnceWith('industrial_video.stop', { sessionId: 'video-1' })
    expect(stop).not.toHaveBeenCalled()
    expect(pause).toBeDisabled()
    await act(async () => resolveGate({ epoch: 1, phase: 'reconcile_required', stopRequested: true }))
    await waitFor(() => expect(stop).toHaveBeenCalledTimes(1))
    expect(state.refresh.mock.calls.length).toBeGreaterThan(1)
    expect(screen.getByRole('button', { name: 'send' })).toBeDisabled()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'stop' })).not.toBeInTheDocument())
  })

  it.each(['ipc', 'agent'])('停止 %s 失败仍阻塞发送并刷新状态', async (failure) => {
    state.job = { status: 'running' }
    const stop = vi.fn().mockResolvedValue(undefined)
    if (failure === 'ipc') request.mockRejectedValueOnce(new Error('offline'))
    else stop.mockRejectedValueOnce(new Error('abort failed'))
    const props = { ...baseProps, stop }
    const { rerender } = render(<IndustrialVideoAgentComposerSlot {...props} />)
    fireEvent.click(await screen.findByRole('button', { name: 'industrial_video.generation.stop' }))
    await waitFor(() => expect(state.refresh.mock.calls.length).toBeGreaterThan(1))
    if (failure === 'ipc') expect(stop).not.toHaveBeenCalled()
    state.job = null
    rerender(<IndustrialVideoAgentComposerSlot {...props} />)
    expect(screen.getByRole('button', { name: 'send' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'stop' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'stop' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'send' })).toBeEnabled())
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('审核返回修改并释放轮次后，暂停消失且允许发送修改意见', async () => {
    state.record = {
      state: 'storyboard_submitted',
      unknownSubmissions: [],
      control: { phase: 'active', stopRequested: false }
    }
    const { rerender } = render(<IndustrialVideoAgentComposerSlot {...baseProps} />)
    await screen.findByRole('button', { name: 'stop' })
    expect(screen.getByRole('button', { name: 'send' })).toBeDisabled()
    state.record.control!.phase = 'idle'
    rerender(<IndustrialVideoAgentComposerSlot {...baseProps} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'send' })).toBeEnabled())
    expect(screen.queryByRole('button', { name: 'stop' })).not.toBeInTheDocument()
  })

  it.each(['blocked', 'canceled'])('%s 已核实终态允许用户发起下一轮', async (status) => {
    state.record = { state: status, unknownSubmissions: [], control: { phase: 'active', stopRequested: false } }
    render(<IndustrialVideoAgentComposerSlot {...baseProps} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'send' })).toBeEnabled())
    expect(screen.queryByRole('button', { name: 'stop' })).not.toBeInTheDocument()
  })

  it('已完成的 active 记录不再阻塞后续发送', async () => {
    state.record = { state: 'done', unknownSubmissions: [], control: { phase: 'active', stopRequested: false } }
    render(<IndustrialVideoAgentComposerSlot {...baseProps} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'send' })).toBeEnabled())
    expect(screen.queryByRole('button', { name: 'stop' })).not.toBeInTheDocument()
  })

  it.each(['not_saved', 'saved', 'unknown'] as const)('发送前对账得到 %s，只有未保存才提交消息', async (outcome) => {
    state.record = {
      sessionId: baseProps.sessionId,
      run: 'run-1',
      state: 'planning',
      unknownSubmissions: [{ operation: 'full_script_task_submit' }],
      control: { phase: 'reconcile_required', stopRequested: false }
    }
    const sendMessage = vi.fn().mockResolvedValue(true)
    request.mockResolvedValueOnce({ outcome })
    render(<IndustrialVideoAgentComposerSlot {...baseProps} sendMessage={sendMessage} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'send' })).toBeEnabled())
    expect(screen.queryByText('industrial_video.task.pending', { selector: '[role="status"]' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'industrial_video.task.refresh' })).not.toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'send' })))
    expect(request).toHaveBeenCalledExactlyOnceWith('industrial_video.recheck_full_script', {
      sessionId: baseProps.sessionId
    })
    if (outcome === 'not_saved') expect(sendMessage).toHaveBeenCalledExactlyOnceWith({ text: '重试提交' })
    else expect(sendMessage).not.toHaveBeenCalled()
  })

  it('停止待对账显示禁用发送按钮，已核实 stopped 才允许发送', async () => {
    state.record!.control = { phase: 'reconcile_required', stopRequested: true }
    const props = { sessionId: 'video-1', isStreaming: false } as ComponentProps<
      typeof IndustrialVideoAgentComposerSlot
    >
    const { rerender } = render(<IndustrialVideoAgentComposerSlot {...props} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'send' })).toBeDisabled())
    expect(screen.queryByRole('button', { name: 'stop' })).not.toBeInTheDocument()
    state.record!.control = { phase: 'stopped', stopRequested: true }
    rerender(<IndustrialVideoAgentComposerSlot {...props} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'send' })).toBeEnabled())
  })
  it('blocks server generation and unknown outcomes even when Agent is idle, allowing review only', async () => {
    const props = { sessionId: 'video-1', isStreaming: false, sendDisabled: false } as ComponentProps<
      typeof IndustrialVideoAgentComposerSlot
    >
    state.record = { state: 'generating', unknownSubmissions: [] }
    const { rerender } = render(<IndustrialVideoAgentComposerSlot {...props} />)
    expect(screen.getByRole('button', { name: 'send' })).toBeDisabled()
    state.record = { state: 'storyboard_submitted', unknownSubmissions: [] }
    rerender(<IndustrialVideoAgentComposerSlot {...props} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'send' })).toBeEnabled())
    state.job = { status: 'running' }
    rerender(<IndustrialVideoAgentComposerSlot {...props} />)
    expect(screen.getByRole('button', { name: 'send' })).toBeDisabled()
    state.job = null
    state.record.unknownSubmissions = [{}]
    rerender(<IndustrialVideoAgentComposerSlot {...props} />)
    expect(screen.getByRole('button', { name: 'send' })).toBeDisabled()
    state.record.unknownSubmissions = []
    state.error = 'offline'
    rerender(<IndustrialVideoAgentComposerSlot {...props} />)
    expect(screen.getByRole('button', { name: 'send' })).toBeDisabled()
  })

  // MEA:composer-waiting 工业 ComposerSlot 透传具体阻止原因，不再一律叫资源准备。
  it('后台制作透传后台原因且不传输入框暂停，停止入口留在进度区', async () => {
    state.record = { state: 'generating', unknownSubmissions: [], control: { phase: 'active', stopRequested: false } }
    state.job = { status: 'running' }
    render(<IndustrialVideoAgentComposerSlot {...baseProps} />)
    expect(await screen.findByTestId('blocked-reason')).toHaveTextContent(
      'agent.composer.send_blocked.background_producing'
    )
    expect(screen.queryByRole('button', { name: 'stop' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'industrial_video.generation.stop' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'send' })).toBeDisabled()
  })

  it('资源查询失败透传查询原因而非资源准备', () => {
    state.error = 'offline'
    render(<IndustrialVideoAgentComposerSlot {...baseProps} />)
    expect(screen.getByTestId('blocked-reason')).toHaveTextContent('agent.composer.send_blocked.resource_query_failed')
    expect(screen.getByRole('button', { name: 'send' })).toBeDisabled()
  })

  it('停止后核实服务端状态透传结果核实原因', async () => {
    state.record!.control = { phase: 'reconcile_required', stopRequested: true }
    render(<IndustrialVideoAgentComposerSlot {...baseProps} />)
    expect(await screen.findByTestId('blocked-reason')).toHaveTextContent(
      'agent.composer.send_blocked.result_verifying'
    )
    expect(screen.getByRole('button', { name: 'send' })).toBeDisabled()
  })
})
