import { beforeEach, expect, it, vi } from 'vitest'

import { JavaKnowledgeError, type JavaKnowledgeClient } from '../JavaKnowledgeClient'
import { mutateKnowledgeFiles } from '../KnowledgeFileCommands'

const baseId = '11111111-1111-4111-8111-111111111111'
const fileIds = ['a', 'b', 'c'].map((id) => id.repeat(32))
const client = {
  getSpace: vi.fn(),
  getFile: vi.fn(),
  removeFile: vi.fn(),
  reparseFile: vi.fn()
}
const java = client as unknown as JavaKnowledgeClient
beforeEach(() => {
  vi.resetAllMocks()
  client.getSpace.mockResolvedValue({ id: baseId, editable: true })
  client.getFile.mockImplementation(async (_id, fileId) => ({
    knowledgeId: baseId,
    fileId,
    directory: false,
    hasOriginalFile: true,
    parseStatus: 'ready'
  }))
  client.reparseFile.mockImplementation(async (_id, _file, beforeSend) => {
    beforeSend()
  })
  client.removeFile.mockImplementation(async (_id, _file, beforeSend) => {
    beforeSend()
  })
})

// 捕获伪造角色或绕过页面后未核查editable即写入的回归。
it('只读成员直接调用不能写入，后续文件不再发送', async () => {
  client.getSpace.mockResolvedValue({ id: baseId, editable: false, knowledgeRole: 2 })
  const result = await mutateKnowledgeFiles(java, baseId, fileIds, 'reparse', () => {})
  expect(result.permissionLost).toBe(true)
  expect(result.files.map((file) => file.status)).toEqual(['failed', 'not_sent', 'not_sent'])
  expect(client.reparseFile).not.toHaveBeenCalled()
})

it('可维护库中他人文件可以重新解析，缺少原件和处理中项逐项跳过', async () => {
  client.getFile.mockImplementation(async (_id, fileId) => ({
    knowledgeId: baseId,
    fileId,
    directory: false,
    hasOriginalFile: fileId !== fileIds[1],
    parseStatus: fileId === fileIds[2] ? 'indexing' : 'ready'
  }))
  const result = await mutateKnowledgeFiles(java, baseId, fileIds, 'reparse', () => {})
  expect(result.files).toMatchObject([
    { fileId: fileIds[0], status: 'submitted' },
    { fileId: fileIds[1], status: 'skipped', reason: 'no_original' },
    { fileId: fileIds[2], status: 'skipped', reason: 'busy' }
  ])
})

it('首项完成后撤权，保留完成项且停止后续删除', async () => {
  client.getSpace
    .mockResolvedValueOnce({ id: baseId, editable: true })
    .mockResolvedValue({ id: baseId, editable: false })
  const result = await mutateKnowledgeFiles(java, baseId, fileIds, 'delete', () => {})
  expect(result.files.map((file) => file.status)).toEqual(['deleted', 'failed', 'not_sent'])
  expect(result.permissionLost).toBe(true)
})

it('服务端明确拒绝单项时可以继续，写入超时则不重发并停止批次', async () => {
  client.reparseFile
    .mockImplementationOnce(async (_id, _file, beforeSend) => {
      beforeSend()
      throw new JavaKnowledgeError(10001)
    })
    .mockImplementationOnce(async (_id, _file, beforeSend) => {
      beforeSend()
      throw new Error('timeout')
    })
  const result = await mutateKnowledgeFiles(java, baseId, fileIds, 'reparse', () => {})
  expect(result.files.map((file) => file.status)).toEqual(['failed', 'unknown', 'not_sent'])
  expect(client.reparseFile).toHaveBeenCalledTimes(2)
})

it('跨库文件在发送写入前被阻止', async () => {
  client.getFile.mockResolvedValue({ knowledgeId: 'other', fileId: fileIds[0] })
  const result = await mutateKnowledgeFiles(java, baseId, fileIds, 'delete', () => {})
  expect(result.files.map((file) => file.status)).toEqual(['failed', 'not_sent', 'not_sent'])
  expect(client.removeFile).not.toHaveBeenCalled()
})

it('取凭据期间切号，旧批次不能以新身份发送或返回结果', async () => {
  let current = true
  const active = () => {
    if (!current) throw new Error('stale identity')
  }
  const sent = vi.fn()
  client.reparseFile.mockImplementation(async (_id, _file, beforeSend) => {
    current = false
    beforeSend()
    sent()
  })
  await expect(mutateKnowledgeFiles(java, baseId, fileIds, 'reparse', active)).rejects.toThrow('stale identity')
  expect(sent).not.toHaveBeenCalled()
})
