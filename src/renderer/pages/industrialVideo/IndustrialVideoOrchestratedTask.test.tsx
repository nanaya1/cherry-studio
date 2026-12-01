import { MockCacheUtils } from '@test-mocks/renderer/CacheService'
import { render, screen, cleanup } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { cacheService } from '@data/CacheService'

import IndustrialVideoOrchestratedTask, {
  IndustrialVideoTaskComposer,
  IndustrialVideoTaskSurface
} from './IndustrialVideoOrchestratedTask'
import { createIndustrialVideoSettings } from './industrialVideoSettings'
vi.mock('@renderer/data/hooks/useCache', async (original) => await original())
vi.mock('@renderer/ipc', () => ({ ipcApi: { request: vi.fn(async () => null) } }))
vi.mock('./IndustrialVideoTaskPanel', () => ({ default: () => <div>Review controls</div> }))
beforeEach(() => MockCacheUtils.resetMocks())
afterEach(cleanup)
const host = (container: HTMLElement, name: string) => container.querySelector<HTMLElement>(`[data-ui="${name}"]`)

it.each(['analyzing', 'parsing', 'planning', 'failed'] as const)(
  'reflects %s preparation without a false running state',
  (stage) => {
    const draft = {
      orchestration: 'dedicated' as const,
      requirement: 'Loading regression',
      modelId: 'test::model' as const,
      settings: createIndustrialVideoSettings('marketing')
    }
    cacheService.setPersist('industrial_video.session_draft.s1', draft)
    cacheService.setPersist('industrial_video.preparation.s1', {
      input: draft,
      stage,
      result: '',
      error: stage === 'failed' ? 'Rejected parse' : '',
      startedAt: 1,
      updatedAt: 1
    })
    const { container } = render(
      <IndustrialVideoOrchestratedTask
        sessionId="s1"
        preview={<div>Review controls</div>}
        messageFlow={<div>Original messages</div>}
      />
    )
    expect(host(container, 'industrial-video.review-message')).toBeInTheDocument()
    expect(host(container, 'industrial-video.review-preview')).toBeInTheDocument()
    if (stage === 'failed') {
      expect(screen.getByRole('alert')).toHaveTextContent('Rejected parse')
    }
  }
)
it('keeps legacy chat and composer when a task has no dedicated enrollment', () => {
  render(
    <>
      <IndustrialVideoTaskSurface sessionId="s1">
        <div>Original messages</div>
      </IndustrialVideoTaskSurface>
      <IndustrialVideoTaskComposer sessionId="s1">
        <button type="button">Send message</button>
      </IndustrialVideoTaskComposer>
    </>
  )
  expect(screen.getByText('Original messages')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeInTheDocument()
})
it('opens the shared conversation when an older task still has a dedicated draft', () => {
  cacheService.setPersist('industrial_video.session_draft.s1', {
    orchestration: 'dedicated',
    requirement: 'BT-800 设备视频',
    modelId: 'test::model' as const,
    settings: createIndustrialVideoSettings('marketing')
  })
  const { container } = render(
    <>
      <IndustrialVideoTaskSurface sessionId="s1" preview={<div>Review controls</div>}>
        <div>Original messages</div>
      </IndustrialVideoTaskSurface>
      <IndustrialVideoTaskComposer sessionId="s1">
        <button type="button">Send message</button>
      </IndustrialVideoTaskComposer>
    </>
  )
  expect(screen.getByText('Original messages')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeInTheDocument()
  expect(host(container, 'industrial-video.review-preview')).toBeNull()
})
