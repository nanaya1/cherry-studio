import { expect, it, vi } from 'vitest'

import { JavaKnowledgeClient } from '../JavaKnowledgeClient'

const id = '11111111-1111-4111-8111-111111111111'
const fileId = 'a'.repeat(32)
const progress = {
  fileId,
  taskId: null,
  status: 'parsing',
  stage: 'parsing',
  progress: 40,
  errorMessage: null,
  updateTime: null
}
function client(responses: unknown[]) {
  const transport = vi.fn<typeof fetch>()
  responses.forEach((data) => transport.mockResolvedValueOnce(Response.json({ code: 200, data })))
  return {
    transport,
    java: new JavaKnowledgeClient({
      baseUrl: 'https://enterprise.test',
      getAccessToken: async () => 'session',
      onSessionExpired: vi.fn(),
      fetchImpl: transport
    })
  }
}

it('重新解析只发送知识库与文件ID，校验响应文件归属', async () => {
  const { java, transport } = client([{ knowledgeId: id, fileId: 'b'.repeat(32), name: 'other', directory: false }])
  await expect(java.reparseFile(id, fileId, () => {})).rejects.toThrow('归属')
  const [url, init] = transport.mock.calls[0]
  expect(String(url)).toBe('https://enterprise.test/api/v1/client/knowledge/file/reparse')
  expect(JSON.parse(String(init?.body))).toEqual({ id, fileId })
  expect(new Headers(init?.headers).get('token')).toBe('session')
})

it('同库进度使用重复fileIds参数，拒绝混入未请求的文件和重复进度', async () => {
  const { java, transport } = client([[progress], [progress, progress], [{ ...progress, fileId: 'b'.repeat(32) }]])
  await expect(java.fileProgress(id, [fileId], () => {})).resolves.toEqual([progress])
  expect(new URL(String(transport.mock.calls[0][0])).searchParams.getAll('fileIds')).toEqual([fileId])
  await expect(java.fileProgress(id, [fileId], () => {})).rejects.toThrow('归属')
  await expect(java.fileProgress(id, [fileId], () => {})).rejects.toThrow('归属')
})
