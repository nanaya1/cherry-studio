import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ipcApi } from '@renderer/ipc'
import type {
  OrgKnowledgeItem,
  OrgKnowledgeFileProgress,
  OrgKnowledgeFileBatchResult,
  OrgKnowledgeFileOperation
} from '@shared/data/types/enterpriseKnowledge'

const activeStatuses = new Set(['pending', 'parsing', 'parsed', 'indexing', 'running'])
const terminalStatuses = new Set(['succeeded', 'ready', 'failed'])

/** MEA:enterprise-knowledge-page 任务只属于当前详情会话，切号与撤权由外层key销毁。 */
export function useKnowledgeFileOperations({
  baseId,
  editable,
  items,
  onChanged,
  onAuthorizationLost
}: {
  baseId: string
  editable: boolean
  items: OrgKnowledgeItem[]
  onChanged: () => Promise<boolean>
  onAuthorizationLost: () => void
}) {
  const { t } = useTranslation()
  const active = useRef(true)
  const inFlight = useRef(false)
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [confirmation, setConfirmation] = useState<OrgKnowledgeItem[] | null>(null)
  const [result, setResult] = useState<
    (OrgKnowledgeFileBatchResult & { operation: OrgKnowledgeFileOperation; names: Record<string, string> }) | null
  >(null)
  const [progress, setProgress] = useState<Record<string, OrgKnowledgeFileProgress>>({})
  const [watched, setWatched] = useState<Record<string, string>>({})
  const [progressError, setProgressError] = useState<string | null>(null)
  useLayoutEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])

  useEffect(() => {
    if (!editable) return
    setWatched((previous) => {
      const added = items.filter(
        (item) => item.type !== 'directory' && item.fileId && activeStatuses.has(item.status) && !previous[item.fileId]
      )
      return added.length
        ? { ...previous, ...Object.fromEntries(added.map((item) => [item.fileId!, item.title])) }
        : previous
    })
    // 服务端观察到较新的处理状态时，旧任务的终态不能覆盖新任务。
    setProgress((previous) => {
      const reset = items.filter(
        (item) =>
          item.fileId &&
          activeStatuses.has(item.status) &&
          terminalStatuses.has(previous[item.fileId]?.status) &&
          Date.parse(item.updatedAt) > Date.parse(previous[item.fileId]?.updateTime ?? '')
      )
      if (!reset.length) return previous
      const next = { ...previous }
      for (const item of reset) delete next[item.fileId!]
      return next
    })
  }, [items, editable])

  const pendingIds = useMemo(
    () =>
      Object.keys(watched)
        .filter((id) => !terminalStatuses.has(progress[id]?.status))
        .sort()
        .join(','),
    [watched, progress]
  )
  useEffect(() => {
    if (!editable || busy || progressError || !pendingIds) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => {
      try {
        const ids = pendingIds.split(',')
        const next: OrgKnowledgeFileProgress[] = []
        for (let offset = 0; offset < ids.length; offset += 100) {
          if (stopped || !active.current) return
          next.push(
            ...(await ipcApi.request('enterprise.knowledge.file_progress', {
              baseId,
              fileIds: ids.slice(offset, offset + 100)
            }))
          )
        }
        if (stopped || !active.current) return
        if (
          next.length !== ids.length ||
          next.some((file) => !activeStatuses.has(file.status) && !terminalStatuses.has(file.status))
        )
          throw new Error(t('knowledge.org.files.progress_unconfirmed'))
        setProgress((previous) => ({ ...previous, ...Object.fromEntries(next.map((file) => [file.fileId, file])) }))
        if (next.some((file) => terminalStatuses.has(file.status))) await onChanged()
        if (!stopped && active.current) timer = setTimeout(() => void poll(), 2000)
      } catch (error) {
        if (stopped || !active.current) return
        setProgressError(error instanceof Error ? error.message : String(error))
        // 查询失败不能冒充完成；撤权时同步刷新目录权限并收起写入口。
        if (
          error &&
          typeof error === 'object' &&
          'code' in error &&
          ['ORGKB_FORBIDDEN', 'ORGKB_UNAUTHORIZED'].includes(String(error.code))
        ) {
          setBlocked(true)
          onAuthorizationLost()
        }
      }
    }
    void poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [baseId, editable, busy, pendingIds, progressError, onChanged, onAuthorizationLost, t])

  const mutate = async (operation: OrgKnowledgeFileOperation, selected: OrgKnowledgeItem[]) => {
    if (!editable || blocked || inFlight.current || !selected.length) return
    if (selected.some((item) => !item.fileId)) throw new Error(t('common.error'))
    inFlight.current = true
    setBusy(true)
    const files: OrgKnowledgeFileBatchResult['files'] = []
    let permissionLost = false
    let attempted = 0
    try {
      for (let offset = 0; offset < selected.length; offset += 100) {
        if (!active.current) return
        const fileIds = selected.slice(offset, offset + 100).map((file) => file.fileId!)
        attempted = offset + fileIds.length
        const batch = await ipcApi.request('enterprise.knowledge.mutate_files', {
          baseId,
          operation,
          fileIds
        })
        if (!active.current) return
        if (
          batch.files.length !== fileIds.length ||
          new Set(batch.files.map((file) => file.fileId)).size !== fileIds.length ||
          batch.files.some((file) => !fileIds.includes(file.fileId))
        )
          throw new Error(t('knowledge.org.files.progress_unconfirmed'))
        files.push(...batch.files)
        permissionLost ||= batch.permissionLost
        if (permissionLost || batch.files.some((file) => ['unknown', 'not_sent'].includes(file.status))) {
          files.push(
            ...selected
              .slice(offset + 100)
              .map((file) => ({ fileId: file.fileId!, status: 'not_sent' as const, error: null }))
          )
          break
        }
      }
    } catch (error) {
      if (!active.current) return
      // IPC失联也可能发生在写入之后，未确认项必须由用户刷新核查。
      const completed = new Set(files.map((file) => file.fileId))
      files.push(
        ...selected
          .map((file, index) => ({ file, index }))
          .filter(({ file }) => !completed.has(file.fileId!))
          .map(({ file, index }) => ({
            fileId: file.fileId!,
            status: index < attempted ? ('unknown' as const) : ('not_sent' as const),
            error: error instanceof Error ? error.message : String(error)
          }))
      )
    } finally {
      inFlight.current = false
      if (active.current) setBusy(false)
    }
    if (!active.current) return
    setConfirmation(null)
    setResult({
      operation,
      permissionLost,
      files,
      names: Object.fromEntries(selected.map((file) => [file.fileId, file.title]))
    })
    setBlocked(permissionLost || files.some((file) => file.status === 'unknown'))
    if (operation === 'delete') {
      const deleted = new Set(files.filter((file) => file.status === 'deleted').map((file) => file.fileId))
      setWatched((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => !deleted.has(id))))
    }
    const submitted = files.filter((file) => file.status === 'submitted')
    if (submitted.length) {
      setWatched((previous) => ({
        ...previous,
        ...Object.fromEntries(
          submitted.map((file) => [file.fileId, selected.find((item) => item.fileId === file.fileId)!.title])
        )
      }))
      setProgress((previous) => ({
        ...previous,
        ...Object.fromEntries(
          submitted.map((file) => [
            file.fileId,
            {
              fileId: file.fileId,
              taskId: null,
              status: 'pending',
              stage: null,
              progress: null,
              errorMessage: null,
              updateTime: null
            }
          ])
        )
      }))
      setProgressError(null)
    }
    await onChanged()
    if (active.current && permissionLost) onAuthorizationLost()
  }

  const review = useCallback(async () => {
    if (inFlight.current) return
    const refreshed = await onChanged()
    if (!active.current || !refreshed) return
    setBlocked(false)
    setProgressError(null)
    onAuthorizationLost()
  }, [onChanged, onAuthorizationLost])

  const reparseAction = (item: OrgKnowledgeItem) => {
    if (!editable || item.type === 'directory') return null
    const state = item.fileId ? progress[item.fileId]?.status : undefined
    const reason = busy
      ? t('common.loading')
      : blocked
        ? t('knowledge.org.files.review_required')
        : !item.hasOriginalFile
          ? t('knowledge.org.files.no_original')
          : activeStatuses.has(state ?? item.status)
            ? t('knowledge.org.files.busy')
            : !['ready', 'completed', 'failed', 'succeeded'].includes(state ?? item.status)
              ? t('knowledge.org.files.unknown_status')
              : undefined
    return {
      label: t(item.status === 'failed' ? 'knowledge.org.files.retry' : 'knowledge.org.files.reparse'),
      disabled: !!reason,
      reason
    }
  }

  return {
    busy,
    blocked,
    confirmation,
    setConfirmation,
    result,
    progress,
    watched,
    progressError,
    review,
    dismiss: () => {
      // 未完成或未确认的任务必须保留，不能通过关闭提示解除写入锁。
      if (
        busy ||
        blocked ||
        progressError ||
        Object.keys(watched).some((id) => !terminalStatuses.has(progress[id]?.status))
      )
        return
      setResult(null)
      setWatched({})
      setProgress({})
    },
    reparseAction,
    requestReparse: (selected: OrgKnowledgeItem[]) => {
      if (editable && !busy && !blocked) setConfirmation(selected)
    },
    confirmReparse: () => (confirmation ? mutate('reparse', confirmation) : Promise.resolve()),
    deleteFiles: (selected: OrgKnowledgeItem[]) => mutate('delete', selected)
  }
}
