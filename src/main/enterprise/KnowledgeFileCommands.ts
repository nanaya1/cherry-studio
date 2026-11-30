import type { OrgKnowledgeFileBatchResult, OrgKnowledgeFileOperation } from '@shared/data/types/enterpriseKnowledge'

import { JavaKnowledgeError, type JavaKnowledgeClient } from './JavaKnowledgeClient'
import { requireEditableKnowledge } from './KnowledgeContentCommands'

/** MEA:enterprise-knowledge-page 写入结果未知即停止，保留已完成结果，不重发旧请求。 */
export async function mutateKnowledgeFiles(
  client: JavaKnowledgeClient,
  baseId: string,
  fileIds: string[],
  operation: OrgKnowledgeFileOperation,
  active: () => void
): Promise<OrgKnowledgeFileBatchResult> {
  const result: OrgKnowledgeFileBatchResult = { permissionLost: false, files: [] }
  let stopped = false
  for (const fileId of fileIds) {
    active()
    if (stopped) {
      result.files.push({ fileId, status: 'not_sent', error: null })
      continue
    }
    let sent = false
    try {
      await requireEditableKnowledge(client, baseId, active)
      const file = await client.getFile(baseId, fileId)
      active()
      if (file.knowledgeId !== baseId || file.fileId !== fileId) throw new Error('文件不属于当前知识库')
      if (operation === 'reparse') {
        const reason = file.directory
          ? 'directory'
          : file.hasOriginalFile !== true
            ? 'no_original'
            : ['pending', 'parsing', 'parsed', 'indexing'].includes(file.parseStatus ?? '')
              ? 'busy'
              : !['ready', 'failed'].includes(file.parseStatus ?? '')
                ? 'unknown_status'
                : undefined
        if (reason) {
          result.files.push({ fileId, status: 'skipped', reason, error: null })
          continue
        }
      }
      const beforeSend = () => {
        active()
        sent = true
      }
      if (operation === 'delete') await client.removeFile(baseId, fileId, beforeSend)
      else await client.reparseFile(baseId, fileId, beforeSend)
      active()
      result.files.push({ fileId, status: operation === 'delete' ? 'deleted' : 'submitted', error: null })
    } catch (error) {
      // 切号响应必须整体丢弃，不能把旧身份的进度带到新会话。
      active()
      result.permissionLost = error instanceof JavaKnowledgeError && [10007, 10008].includes(error.code)
      const rejected = error instanceof JavaKnowledgeError && [10001, 10007, 10008].includes(error.code)
      result.files.push({
        fileId,
        status: sent && !rejected ? 'unknown' : 'failed',
        error: error instanceof Error ? error.message : String(error)
      })
      stopped = result.permissionLost || !rejected
    }
  }
  return result
}
