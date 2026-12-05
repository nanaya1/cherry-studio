import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'

import { Button } from '@cherrystudio/ui'
import AppLogo from '@renderer/assets/images/logo.png'
import { ipcApi } from '@renderer/ipc'

interface Attempt {
  attemptId: string
  authorizationUrl: string
}

export function PersonalOAuthLogin({ expired = false }: { expired?: boolean }) {
  const { t } = useTranslation()
  const [attempt, setAttempt] = useState<Attempt>()
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<'login' | 'copy'>()
  const [migrationError, setMigrationError] = useState(false)
  const [copied, setCopied] = useState(false)
  const { data: status, mutate: updateStatus } = useSWR(
    'enterprise.personal.oauth_status',
    () => ipcApi.request('enterprise.personal.oauth_status'),
    {
      refreshInterval: (latest) => ((latest ? latest.phase !== 'idle' : Boolean(attempt)) ? 550 : 0),
      shouldRetryOnError: false
    }
  )
  const waiting = status ? status.phase !== 'idle' : Boolean(attempt)
  const activating = status?.phase === 'activating'

  const start = async () => {
    setBusy(true)
    setCopied(false)
    setActionError(undefined)
    try {
      const next = await ipcApi.request('enterprise.personal.oauth_start')
      if (next) {
        setAttempt(next)
        void updateStatus({ attemptId: next.attemptId, phase: 'waiting', error: null, migration: null })
      }
    } catch {
      setActionError('login')
    } finally {
      setBusy(false)
    }
  }

  const cancel = async () => {
    if (!attempt) return
    setBusy(true)
    try {
      if (await ipcApi.request('enterprise.personal.oauth_cancel', { attemptId: attempt.attemptId })) {
        setAttempt(undefined)
        void updateStatus({ attemptId: null, phase: 'idle', error: null, migration: null }, { revalidate: false })
      }
    } catch {
      setActionError('login')
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    if (!attempt) return
    setActionError(undefined)
    try {
      await navigator.clipboard.writeText(attempt.authorizationUrl)
      setCopied(true)
    } catch {
      setActionError('copy')
    }
  }

  const chooseMigration = async (migrate: boolean) => {
    if (!status?.attemptId) return
    setBusy(true)
    setMigrationError(false)
    try {
      await ipcApi.request('enterprise.personal.legacy_import', { attemptId: status.attemptId, migrate })
      await updateStatus()
    } catch {
      setMigrationError(true)
    } finally {
      setBusy(false)
    }
  }

  const migration = status?.migration
  if (migration) {
    const migrating = migration.phase === 'migrating'
    return (
      <section aria-labelledby="personal-migration-title" className="nodrag m-auto w-full max-w-[420px] text-center">
        <img src={AppLogo} alt="MEA Cowork" className="mx-auto size-16 rounded-xl" />
        <h1 id="personal-migration-title" className="mt-5 font-semibold text-2xl">
          {t(migrating ? 'onboarding.personal.migration.progress' : 'onboarding.personal.migration.title')}
        </h1>
        <p role="status" className="mt-2 text-muted-foreground text-sm">
          {t(migrating ? 'onboarding.personal.migration.progress_hint' : 'onboarding.personal.migration.description')}
        </p>
        {migrating ? (
          <LoaderCircle aria-hidden className="mx-auto mt-7 size-5 motion-safe:animate-spin" />
        ) : (
          <>
            <dl className="mt-6 divide-y divide-border rounded-xl border border-border bg-muted/35 px-4 text-sm">
              <div className="flex justify-between gap-4 py-3 text-left">
                <dt className="shrink-0 text-muted-foreground">{t('onboarding.personal.migration.source')}</dt>
                <dd className="text-right">{t('onboarding.personal.migration.source_value')}</dd>
              </div>
              <div className="flex justify-between gap-4 py-3 text-left">
                <dt className="shrink-0 text-muted-foreground">{t('onboarding.personal.migration.destination')}</dt>
                <dd className="min-w-0 break-words text-right">
                  {t('onboarding.personal.migration.destination_value', { username: migration.username })}
                </dd>
              </div>
            </dl>
            {(migration.phase === 'failed' || migrationError) && (
              <p role="alert" className="mt-4 text-error-subtle-foreground text-sm">
                {t('onboarding.personal.migration.failed')}
              </p>
            )}
            <div className="mt-7 flex flex-col gap-2.5">
              <Button className="h-11 rounded-xl" disabled={busy} onClick={() => void chooseMigration(true)}>
                {t(
                  migration.phase === 'failed'
                    ? 'onboarding.personal.migration.retry'
                    : 'onboarding.personal.migration.start'
                )}
              </Button>
              <Button
                variant="outline"
                className="h-11 rounded-xl"
                disabled={busy}
                onClick={() => void chooseMigration(false)}>
                {t('onboarding.personal.migration.skip')}
              </Button>
            </div>
          </>
        )}
      </section>
    )
  }

  const errorKey =
    actionError === 'copy'
      ? 'common.copy_failed'
      : actionError === 'login' || status?.error === 'failed'
        ? 'settings.provider.org_service.login_failed'
        : status?.error === 'denied'
          ? 'settings.provider.org_service.login_denied'
          : status?.error === 'timeout'
            ? 'settings.provider.org_service.login_timeout'
            : expired && !waiting
              ? 'onboarding.personal.login_expired'
              : undefined

  return (
    <div className="nodrag m-auto flex w-full max-w-lg flex-col items-center gap-7 text-center sm:gap-9">
      <img src={AppLogo} alt="" className="size-[clamp(7rem,18vh,11rem)]" />
      <h1 className="font-semibold text-[clamp(2rem,4vw,3rem)] leading-tight tracking-tight">MEA Cowork</h1>
      <div className="flex w-full flex-col items-center gap-5">
        <Button
          variant={waiting ? 'secondary' : 'default'}
          className={`h-12 w-full max-w-56 rounded-full ${waiting ? 'bg-muted text-muted-foreground disabled:opacity-100' : 'bg-foreground text-background hover:bg-foreground/85'}`}
          onClick={() => void start()}
          disabled={Boolean(waiting)}
          loading={busy}>
          {waiting && !busy && <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />}
          {t(
            activating
              ? 'onboarding.personal.migration.continuing'
              : waiting
                ? 'onboarding.personal.waiting'
                : 'settings.provider.org_service.login'
          )}
        </Button>
        {waiting && !activating && (
          <section
            aria-labelledby="personal-oauth-browser-help"
            className="mt-2 flex flex-col items-center gap-3 sm:mt-4">
            <h2 id="personal-oauth-browser-help" className="font-medium text-sm">
              {t('onboarding.personal.browser_help')}
            </h2>
            <p className="max-w-96 text-muted-foreground text-sm leading-relaxed">
              {t('settings.provider.org_service.login_browser_hint')}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                variant="secondary"
                className="rounded-full"
                disabled={busy || activating}
                onClick={() => void copy()}>
                {t(copied ? 'common.copied' : 'onboarding.personal.copy_link')}
              </Button>
              <Button
                variant="secondary"
                className="rounded-full"
                disabled={busy || activating}
                onClick={() => void start()}>
                {t('onboarding.personal.restart')}
              </Button>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              disabled={busy || activating}
              onClick={() => void cancel()}>
              {t('common.cancel')}
            </Button>
          </section>
        )}
        {errorKey && (
          <p role="alert" className="text-error-subtle-foreground text-sm">
            {t(errorKey)}
          </p>
        )}
      </div>
    </div>
  )
}
