import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

import type { OrgKnowledgeItem } from '@shared/data/types/enterpriseKnowledge'

import { useKnowledgeFileOperations } from '../useKnowledgeFileOperations'

const { request } = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('@renderer/ipc', () => ({ ipcApi: { request } }))
const item: OrgKnowledgeItem = {
  id: 'item',
  baseId: 'base',
  fileId: 'file',
  type: 'file',
  title: '说明.pdf',
  status: 'ready',
  hasOriginalFile: true,
  parentId: null,
  documentId: 'file',
  createdAt: '',
  updatedAt: ''
}
const onChanged = vi.fn(async () => true)
const onAuthorizationLost = vi.fn()
const props = { baseId: 'base', editable: true, items: [item], onChanged, onAuthorizationLost }
beforeEach(() => {
  vi.clearAllMocks()
  onChanged.mockResolvedValue(true)
})

// 捕获批量操作结果未知后仍提交后续批次，或刷新失败后重新开放写入的回归。
it('未知结果停止后续批次，核查失败不能解除写入锁定', async () => {
  request.mockImplementation(async (_route, input) => ({
    permissionLost: false,
    files: input.fileIds.map((fileId: string, index: number) => ({
      fileId,
      status: index === 0 ? 'unknown' : 'not_sent',
      error: index === 0 ? 'timeout' : null
    }))
  }))
  const { result } = renderHook(() => useKnowledgeFileOperations(props))
  const items = Array.from({ length: 101 }, (_, i) => ({ ...item, fileId: `file-${i}`, id: `item-${i}` }))
  await act(() => result.current.deleteFiles(items))
  expect(result.current.blocked).toBe(true)
  act(() => result.current.dismiss())
  expect(result.current.blocked).toBe(true)
  expect(result.current.result?.files).not.toHaveLength(0)
  expect(result.current.result?.files.at(-1)?.status).toBe('not_sent')
  expect(request.mock.calls.filter(([route]) => route === 'enterprise.knowledge.mutate_files')).toHaveLength(1)
  onChanged.mockResolvedValueOnce(false)
  await act(() => result.current.review())
  expect(result.current.blocked).toBe(true)
  await act(() => result.current.review())
  expect(result.current.blocked).toBe(false)
})

it('筛选导致文件离开列表时仍跟踪解析，只有服务端就绪才完成', async () => {
  let finish!: (value: unknown) => void
  request.mockImplementation((route) =>
    route === 'enterprise.knowledge.mutate_files'
      ? Promise.resolve({ permissionLost: false, files: [{ fileId: item.fileId, status: 'submitted', error: null }] })
      : new Promise((resolve) => {
          finish = resolve
        })
  )
  const { result, rerender } = renderHook((value) => useKnowledgeFileOperations(value), { initialProps: props })
  act(() => result.current.requestReparse([item]))
  await act(() => result.current.confirmReparse())
  rerender({ ...props, items: [] })
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('enterprise.knowledge.file_progress', { baseId: 'base', fileIds: ['file'] })
  )
  expect(result.current.progress.file.status).toBe('pending')
  act(() => result.current.dismiss())
  expect(result.current.watched.file).toBe(item.title)
  await act(async () =>
    finish([
      {
        fileId: 'file',
        taskId: 'task',
        status: 'succeeded',
        stage: 'ready',
        progress: 100,
        errorMessage: null,
        updateTime: null
      }
    ])
  )
  expect(result.current.progress.file.status).toBe('succeeded')
  expect(result.current.watched.file).toBe(item.title)
  act(() => result.current.dismiss())
  expect(result.current.watched).toEqual({})
  expect(result.current.result).toBeNull()
})

it('撤权销毁会话后旧解析响应不能刷新目录或污染新身份', async () => {
  let finish!: (value: unknown) => void
  request.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve
      })
  )
  const { result, unmount } = renderHook(() => useKnowledgeFileOperations(props))
  act(() => result.current.requestReparse([item]))
  let pending!: Promise<void>
  act(() => {
    pending = result.current.confirmReparse()
  })
  unmount()
  await act(async () => {
    finish({ permissionLost: false, files: [{ fileId: 'file', status: 'submitted', error: null }] })
    await pending
  })
  expect(onChanged).not.toHaveBeenCalled()
  expect(request.mock.calls.some(([route]) => route === 'enterprise.knowledge.file_progress')).toBe(false)
})
