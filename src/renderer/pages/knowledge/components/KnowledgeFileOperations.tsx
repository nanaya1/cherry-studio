import { Check, ChevronDown, CircleAlert, LoaderCircle, RefreshCw, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button, CircularProgress, ConfirmDialog } from '@cherrystudio/ui'

import type { useKnowledgeFileOperations } from '../hooks/useKnowledgeFileOperations'
import { fileOperationStatusKeys, fileOperationReasonKeys, fileStatusLabel } from '../utils/fileOperationLabels'

type FileOperationRow = {
  id: string
  name: string
  label: string
  pending: boolean
  issue: boolean
  percent: number | null
  detail: string | null
}

export default function KnowledgeFileOperations({
  operations
}: {
  operations: ReturnType<typeof useKnowledgeFileOperations>
}) {
  const { t } = useTranslation()
  const { result, progress, watched } = operations
  // MEA:enterprise-knowledge-page 同一文件合并提交结果和解析状态，避免重复展示“已提交”和“就绪”。
  const rows = new Map<string, FileOperationRow>()
  for (const file of result?.files ?? []) {
    rows.set(file.fileId, {
      id: file.fileId,
      name: result!.names[file.fileId],
      label: t(fileOperationStatusKeys[file.status]),
      pending: file.status === 'submitted',
      issue: ['skipped', 'failed', 'unknown', 'not_sent'].includes(file.status),
      percent: null,
      detail: file.error ?? (file.reason ? t(fileOperationReasonKeys[file.reason]) : null)
    })
  }
  for (const [fileId, name] of Object.entries(watched)) {
    const submitted = result?.files.find((file) => file.fileId === fileId)
    if (submitted && submitted.status !== 'submitted') continue
    const file = progress[fileId]
    const status = file?.status ?? 'pending'
    const pending = !['succeeded', 'ready', 'failed'].includes(status)
    rows.set(fileId, {
      id: fileId,
      name,
      label: fileStatusLabel(status, t),
      pending,
      issue: status === 'failed',
      percent: pending ? (file?.progress ?? null) : null,
      detail: file?.errorMessage ?? null
    })
  }
  const files = [...rows.values()]
  const pending = operations.busy || files.some((file) => file.pending)
  const hasIssues = !!operations.progressError || operations.blocked || files.some((file) => file.issue)
  const single = files.length === 1 ? files[0] : undefined
  const showDetails = files.length > 1 || files.some((file) => file.detail)
  const canDismiss = !pending && !operations.blocked && !operations.progressError
  const StatusIcon = hasIssues ? CircleAlert : pending ? LoaderCircle : Check
  const statusClass = hasIssues ? 'text-warning' : pending ? 'text-muted-foreground' : 'text-success'
  const heading = (
    <>
      {single?.pending && single.percent != null ? (
        <CircularProgress value={single.percent} size={16} strokeWidth={2} />
      ) : (
        <StatusIcon className={`size-3.5 shrink-0 ${statusClass} ${pending && !hasIssues ? 'animate-spin' : ''}`} />
      )}
      <span
        className="min-w-0 flex-1 truncate text-foreground"
        title={
          single?.name ??
          t('knowledge.org.files.summary', {
            completed: files.filter((file) => !file.pending && !file.issue).length,
            skipped: result?.files.filter((file) => file.status === 'skipped').length ?? 0,
            failed: result?.files.filter((file) => ['failed', 'unknown', 'not_sent'].includes(file.status)).length ?? 0
          })
        }>
        {single?.name ?? t('knowledge.org.files.results')}
      </span>
      <span role="status" className={`shrink-0 whitespace-nowrap tabular-nums ${statusClass}`}>
        {single ? single.label : `${files.filter((file) => !file.pending && !file.issue).length} / ${files.length}`}
        {single?.pending && single.percent != null ? ` · ${single.percent}%` : ''}
      </span>
    </>
  )

  return (
    <>
      <ConfirmDialog
        open={!!operations.confirmation}
        onOpenChange={(open) => {
          if (!open && !operations.busy) operations.setConfirmation(null)
        }}
        title={t('knowledge.org.files.reparse')}
        description={t('knowledge.org.files.confirm', { count: operations.confirmation?.length ?? 0 })}
        confirmText={t('knowledge.org.files.reparse')}
        cancelText={t('common.cancel')}
        onConfirm={operations.confirmReparse}
      />
      {files.length || operations.progressError || operations.blocked ? (
        <section
          aria-label={t('knowledge.org.files.results')}
          className="mx-3 mb-2 shrink-0 rounded-md bg-background-subtle px-3 py-1 text-xs">
          <div className="flex min-h-7 min-w-0 items-start gap-2">
            {showDetails ? (
              <details className="group min-w-0 flex-1" open={hasIssues}>
                <summary className="flex min-h-7 cursor-pointer list-none items-center gap-2 rounded focus-visible:bg-accent focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                  {heading}
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <ul className="mt-1 mb-2 max-h-40 space-y-2 overflow-auto border-t border-border-subtle pt-2">
                  {files.map((file) => (
                    <li key={file.id} className="min-w-0">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="min-w-0 flex-1 truncate text-foreground" title={file.name}>
                          {file.name}
                        </span>
                        <span
                          className={`shrink-0 tabular-nums ${file.issue ? 'text-warning' : 'text-muted-foreground'}`}>
                          {file.label}
                          {file.percent != null ? ` · ${file.percent}%` : ''}
                        </span>
                      </div>
                      {file.detail ? (
                        <p className="mt-1 break-words text-muted-foreground leading-relaxed">{file.detail}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              <div className="flex min-h-7 min-w-0 flex-1 items-center gap-2">{heading}</div>
            )}
            <div className="flex h-7 shrink-0 items-center gap-1">
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-6 min-h-0 min-w-0 text-muted-foreground"
                title={t('knowledge.org.refresh')}
                aria-label={t('knowledge.org.refresh')}
                disabled={operations.busy}
                onClick={() => void operations.review()}>
                <RefreshCw className="size-3.5" />
              </Button>
              {canDismiss ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="size-6 min-h-0 min-w-0 text-muted-foreground"
                  title={t('common.close')}
                  aria-label={t('common.close')}
                  onClick={operations.dismiss}>
                  <X className="size-3.5" />
                </Button>
              ) : null}
            </div>
          </div>
          {operations.progressError ? (
            <p role="alert" className="pb-2 text-error leading-relaxed">
              {operations.progressError}
            </p>
          ) : null}
          {operations.blocked ? (
            <p role="alert" className="pb-2 text-error leading-relaxed">
              {t('knowledge.org.files.review_required')}
            </p>
          ) : null}
        </section>
      ) : null}
    </>
  )
}
