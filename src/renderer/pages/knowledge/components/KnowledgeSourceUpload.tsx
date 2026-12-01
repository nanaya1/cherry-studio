// import { ChevronDown } from 'lucide-react'
import { FolderUp, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@cherrystudio/ui'
// import { CommandPopupMenu } from '@renderer/components/command'
import { ipcApi } from '@renderer/ipc'

/** 只提交用户本次选择；结果未知时锁住入口，刷新目录核对后再人工操作。 */
export default function KnowledgeSourceUpload({
  baseId,
  parentId,
  onChanged
}: {
  baseId: string
  parentId: string | null
  // onChanged: () => Promise<unknown>
  onChanged: () => Promise<boolean>
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [completed, setCompleted] = useState(false)
  const active = useRef(true)
  const inFlight = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const upload = async (kind: 'file' | 'directory') => {
    if (inFlight.current || error) return
    inFlight.current = true
    setBusy(true)
    setCompleted(false)
    try {
      const submitted = await ipcApi.request('enterprise.knowledge.upload_source', { baseId, parentId, kind })
      if (active.current && submitted) {
        setCompleted(true)
        await Promise.resolve(onChanged()).catch(() => {})
      }
    } catch (cause) {
      if (active.current) {
        setError(cause instanceof Error ? cause.message : String(cause))
        await Promise.resolve(onChanged()).catch(() => {})
      }
    } finally {
      inFlight.current = false
      if (active.current) setBusy(false)
    }
  }
  return (
    <div className="flex max-w-96 flex-wrap items-center justify-end gap-2">
      {error ? (
        <>
          <p role="alert" className="text-xs text-error">
            {error} · {t('knowledge.org.native_upload_review')}
          </p>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={async () => {
              if (inFlight.current) return
              inFlight.current = true
              setBusy(true)
              try {
                // await onChanged()
                // if (active.current) setError(null)
                // 目录刷新可能以 false 报告失败，确认刷新成功后才能解除未知结果锁。
                const refreshed = await onChanged()
                if (active.current && refreshed) setError(null)
              } catch (cause) {
                if (active.current) setError(cause instanceof Error ? cause.message : String(cause))
              } finally {
                inFlight.current = false
                if (active.current) setBusy(false)
              }
            }}>
            {t('knowledge.org.refresh')}
          </Button>
        </>
      ) : null}
      {busy || completed ? (
        <span role="status" className="text-xs text-muted-foreground">
          {t(busy ? 'common.loading' : 'knowledge.org.native_upload_submitted')}
        </span>
      ) : null}
      {/* 原添加菜单保留，文件维护操作改为直接可见的按钮。
      <CommandPopupMenu
        location="webcontents.context"
        align="end"
        side="bottom"
        disabled={busy || !!error}
        extraItems={(['file', 'directory'] as const).map((kind) => ({
          type: 'item' as const,
          id: kind,
          label: t(
            kind === 'file'
              ? 'knowledge.data_source.add_dialog.sources.file'
              : 'knowledge.data_source.add_dialog.sources.directory'
          ),
          onSelect: () => {
            void upload(kind)
          }
        }))}>
        <Button variant="outline" size="sm" disabled={busy || !!error}>
          {t('knowledge.data_source.toolbar.add')}
          <ChevronDown className="size-3.5" />
        </Button>
      </CommandPopupMenu>
      */}
      {/* MEA:enterprise-knowledge-page 两个入口共用上传互斥和未知结果锁，避免切换类型重复提交。 */}
      <Button type="button" disabled={busy || !!error} onClick={() => void upload('file')}>
        <Upload className="size-4" />
        {t('knowledge.org.files.upload_file')}
      </Button>
      {/* MEA:enterprise-knowledge-page 目录上传使用实底次级样式，避免深色背景下描边入口不醒目。 */}
      <Button
        type="button"
        // variant="outline"
        variant="secondary"
        disabled={busy || !!error}
        onClick={() => void upload('directory')}>
        <FolderUp className="size-4" />
        {t('knowledge.org.files.upload_directory')}
      </Button>
    </div>
  )
}
