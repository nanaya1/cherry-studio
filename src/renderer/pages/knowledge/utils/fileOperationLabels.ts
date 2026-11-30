import type { TFunction } from 'i18next'

export const fileOperationStatusKeys = {
  submitted: 'knowledge.org.files.submitted',
  deleted: 'knowledge.org.files.deleted',
  skipped: 'knowledge.org.files.skipped',
  failed: 'knowledge.org.files.failed',
  unknown: 'knowledge.org.files.unknown',
  not_sent: 'knowledge.org.files.not_sent'
} as const
export const fileOperationReasonKeys = {
  directory: 'knowledge.org.files.directory',
  no_original: 'knowledge.org.files.no_original',
  busy: 'knowledge.org.files.busy',
  unknown_status: 'knowledge.org.files.unknown_status'
} as const
const fileStatusKeys: Record<string, string> = {
  pending: 'knowledge.org.status.pending',
  parsing: 'knowledge.org.status.parsing',
  parsed: 'knowledge.org.status.parsed',
  indexing: 'knowledge.org.status.indexing',
  ready: 'knowledge.org.status.ready',
  failed: 'knowledge.org.status.failed',
  succeeded: 'knowledge.org.status.ready',
  completed: 'knowledge.org.status.ready',
  running: 'knowledge.org.status.parsing'
}

export const fileStatusLabel = (status: string, t: TFunction) =>
  t(fileStatusKeys[status] ?? 'knowledge.org.files.unknown_status')
