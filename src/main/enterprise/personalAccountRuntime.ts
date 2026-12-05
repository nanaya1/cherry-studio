import { readFileSync } from 'node:fs'

import { BrowserWindow, dialog, type MessageBoxOptions, net, safeStorage } from 'electron'

import { application } from '@application'
import { loggerService } from '@logger'
import {
  type PersonalProfile,
  resolvePersonalProfileLocation,
  resolvePersonalRuntimeLocation
} from '@main/core/preboot/personalProfileLocation'
import {
  commitPersonalProfile,
  personalCredentialPath,
  readPersonalProfileSelection,
  writePersonalCredential,
  writePersonalProfileSelection
} from '@main/core/preboot/personalProfileSelection'
import { PersonalProfileSwitch } from '@main/core/preboot/personalProfileSwitch'
import { getPersonalDataRoot } from '@main/core/preboot/userDataLocation'
import { t } from '@main/i18n'

import { readPersonalAccountData } from './personalAccountLogin'
import {
  parsePersonalOAuthCredential,
  type PersonalOAuthCredential,
  PersonalOAuthExpiredError,
  type PersonalOAuthSession,
  refreshPersonalOAuthCredential,
  revokePersonalOAuthCredential
} from './personalAccountOAuth'
import { canImportPersonalLegacyData, stagePersonalLegacyData } from './personalLegacyImport'
import { applyPersonalModelSnapshot } from './personalModelSync'

const logger = loggerService.withContext('PersonalAccountRuntime')

let busy = false
let stoppedRuntime = false
let modelSync: { controller: AbortController; promise: Promise<number | null> } | undefined
let modelSyncStatus: 'not_synced' | 'sync_failed' | 'no_models' | 'ready' = 'not_synced'

export function getPersonalModelSyncStatus() {
  return modelSyncStatus
}

export async function checkPersonalAccountCredential(
  signal: AbortSignal
): Promise<'valid' | 'expired' | 'unavailable'> {
  const root = getPersonalDataRoot()
  const profile = readPersonalProfileSelection(root)
  if (profile.kind !== 'account' || stoppedRuntime) return 'unavailable'
  try {
    const response = await accountRequest(root, profile, '/api/user/self', signal)
    if (!response.ok) return 'unavailable'
    const body = await response.json()
    return body?.serverInstanceId === profile.serverInstanceId && String(body.id) === profile.userId
      ? 'valid'
      : 'unavailable'
  } catch (error) {
    return error instanceof PersonalOAuthExpiredError ? 'expired' : 'unavailable'
  }
}

export function syncPersonalModelConfig(): Promise<number | null> {
  if (stoppedRuntime) return Promise.resolve(null)
  if (!modelSync) {
    const controller = new AbortController()
    const promise = syncActivePersonalModels(controller.signal)
      .then(
        (count) => {
          if (count !== null) modelSyncStatus = count === 0 ? 'no_models' : 'ready'
          return count
        },
        (error: unknown) => {
          if (controller.signal.aborted) return null
          modelSyncStatus = 'sync_failed'
          throw error
        }
      )
      .finally(() => {
        modelSync = undefined
      })
    modelSync = { controller, promise }
  }
  return modelSync.promise
}

let refresh: { file: string; promise: Promise<PersonalOAuthCredential> } | undefined
let expiredLogin = false

export function wasPersonalLoginExpired(): boolean {
  return expiredLogin
}

function readCredential(file: string): PersonalOAuthCredential {
  const credential = parsePersonalOAuthCredential(safeStorage.decryptString(readFileSync(file)))
  if (!credential) throw new PersonalOAuthExpiredError('Cowork sign-in must be renewed')
  return credential
}

function refreshAccount(root: string, profile: PersonalProfile, file: string, credential: PersonalOAuthCredential) {
  if (refresh?.file === file) return refresh.promise
  if (credential.refreshPending) throw new Error('Cowork token refresh result was unavailable')
  if (!net.isOnline()) throw new Error('Cowork token refresh requires a network connection')
  // A lost rotation response must not cause a replay, including after restart.
  writePersonalCredential(
    root,
    profile,
    safeStorage.encryptString(JSON.stringify({ ...credential, refreshPending: true }))
  )
  const promise = refreshPersonalOAuthCredential(credential)
    .then((updated) => {
      if (stoppedRuntime || readCredential(file).refreshToken !== credential.refreshToken) {
        void revokePersonalOAuthCredential(updated).catch(() => undefined)
        throw new Error('Cowork account changed during refresh')
      }
      writePersonalCredential(root, profile, safeStorage.encryptString(JSON.stringify(updated)))
      return updated
    })
    .finally(() => {
      if (refresh?.promise === promise) refresh = undefined
    })
  refresh = { file, promise }
  return promise
}

async function accountRequest(root: string, profile: PersonalProfile, path: string, signal: AbortSignal) {
  const file = personalCredentialPath(root, profile)
  const request = (credential: PersonalOAuthCredential) =>
    fetch(`${credential.origin}${path}`, {
      redirect: 'error',
      headers: { Authorization: `Bearer ${credential.accessToken}` },
      signal
    })
  try {
    const credential = readCredential(file)
    if (credential.expiresAt <= Date.now()) return request(await refreshAccount(root, profile, file, credential))
    const response = await request(credential)
    if (response.status !== 401) return response
    const latest = readCredential(file)
    return request(
      latest.accessToken !== credential.accessToken ? latest : await refreshAccount(root, profile, file, latest)
    )
  } catch (error) {
    if (error instanceof PersonalOAuthExpiredError) {
      setImmediate(() => {
        const current = readPersonalProfileSelection(root)
        if (resolvePersonalProfileLocation(root, current) === resolvePersonalProfileLocation(root, profile)) {
          void changePersonalAccount(null, { cancel: '', proceed: '' }, true).catch(() => undefined)
        }
      })
    }
    throw error
  }
}

async function syncActivePersonalModels(signal: AbortSignal): Promise<number | null> {
  const root = getPersonalDataRoot()
  const profile = readPersonalProfileSelection(root)
  if (profile.kind !== 'account' || stoppedRuntime) return null
  const snapshot = await readPersonalAccountData(
    await accountRequest(
      root,
      profile,
      '/api/v1/client/model/config',
      AbortSignal.any([signal, AbortSignal.timeout(30_000)])
    )
  )
  const current = readPersonalProfileSelection(root)
  if (
    signal.aborted ||
    stoppedRuntime ||
    resolvePersonalProfileLocation(root, current) !== resolvePersonalProfileLocation(root, profile)
  )
    return null
  return applyPersonalModelSnapshot(snapshot, profile)
}

export async function getPersonalAccountDetails(): Promise<{ username: string; displayName: string } | null> {
  const profile = readPersonalProfileSelection(getPersonalDataRoot())
  if (profile.kind !== 'account' || stoppedRuntime || !profile.username) return null
  return { username: profile.username, displayName: profile.displayName || profile.username }
}

let legacyImport:
  | { username: string; phase: 'prompt' | 'migrating' | 'failed'; decide?: (migrate: boolean) => void }
  | undefined

export function getPersonalLegacyImportStatus() {
  return legacyImport ? { username: legacyImport.username, phase: legacyImport.phase } : null
}

export function choosePersonalLegacyImport(migrate: boolean): boolean {
  const pending = legacyImport
  if (!pending?.decide) return false
  const decide = pending.decide
  pending.decide = undefined
  pending.phase = 'migrating'
  decide(migrate)
  return true
}

export async function changePersonalAccount(
  input: PersonalOAuthSession | null,
  confirmation: { cancel: string; proceed: string },
  expired = false
): Promise<'updated' | 'cancelled' | 'busy' | 'recovered' | 'relaunching'> {
  if (busy || stoppedRuntime) return 'busy'
  busy = true
  let releaseWorkAdmission: (() => void) | undefined
  try {
    const root = getPersonalDataRoot()
    const previous = readPersonalProfileSelection(root)
    let target: PersonalProfile = { kind: 'guest' }
    let credential: Buffer | undefined
    let logoutCredential: PersonalOAuthCredential | undefined
    if (input) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Personal account authentication is unavailable')
      target = {
        kind: 'account',
        serverInstanceId: input.serverInstanceId,
        userId: input.userId,
        username: input.username,
        displayName: input.displayName
      }
      if (
        previous.kind === 'account' &&
        (previous.serverInstanceId !== target.serverInstanceId || previous.userId !== target.userId)
      ) {
        throw new Error('Sign out before signing in to a different account')
      }
      credential = safeStorage.encryptString(JSON.stringify(input.credential))
    } else if (previous.kind === 'account') {
      try {
        logoutCredential = readCredential(personalCredentialPath(root, previous))
      } catch {
        /* Local sign-out can proceed. */
      }
    }

    if (resolvePersonalProfileLocation(root, previous) === resolvePersonalProfileLocation(root, target)) {
      if (credential) writePersonalCredential(root, target, credential)
      if (input) {
        expiredLogin = false
        writePersonalProfileSelection(root, target)
        void (modelSync?.promise ?? Promise.resolve())
          .catch(() => undefined)
          .then(syncPersonalModelConfig)
          .catch(() => undefined)
      }
      return 'updated'
    }

    let migration: Awaited<ReturnType<typeof stagePersonalLegacyData>> | undefined
    if (input && canImportPersonalLegacyData(root, target)) {
      const pending: NonNullable<typeof legacyImport> = { username: input.username, phase: 'prompt' }
      legacyImport = pending
      try {
        while (
          await new Promise<boolean>((resolve) => {
            pending.decide = resolve
          })
        ) {
          try {
            migration = await stagePersonalLegacyData(root, target)
            break
          } catch (error) {
            pending.phase = 'failed'
            logger.warn('Could not prepare the local data migration', error as Error)
          }
        }
      } finally {
        legacyImport = undefined
      }
    }

    const switchTitle = t('dialog.personal_profile.title')
    const recoveryMessage = t('dialog.personal_profile.recovery_failed')
    const recoveredMessage = t('dialog.personal_profile.restored')
    const recoveryButtons = [t('dialog.legacy_upgrade.retry'), t('dialog.personal_profile.restart')]
    const recoverSource = async (error: unknown): Promise<'recovered' | 'relaunching'> => {
      logger.warn('Data-space switch failed; restoring previous space', error as Error)
      for (;;) {
        try {
          await application.retryDataSpaceTeardown()
          if (migration) {
            await migration.rollback()
            migration = undefined
          }
          await application.activateDataSpace(resolvePersonalRuntimeLocation(root, previous), previous.kind)
          return 'recovered'
        } catch (recoveryError) {
          logger.warn('Previous data space could not be restored', recoveryError as Error)
          const { response } = await dialog.showMessageBox({
            type: 'error',
            title: switchTitle,
            message: recoveryMessage,
            buttons: recoveryButtons,
            defaultId: 0,
            cancelId: 0
          })
          if (response === 1) {
            application.relaunchAfterPersonalProfileSwitch()
            return 'relaunching'
          }
        }
      }
    }

    const work = application.holdPersonalProfileWorkAdmission()
    releaseWorkAdmission = () => work.dispose()
    const hasWork = work.generation || work.upload
    const coordinator = new PersonalProfileSwitch({
      confirmSwitch: async () => {
        if (expired || (input && !hasWork)) return true
        const messageKey = work.generation
          ? work.upload
            ? 'confirm'
            : 'confirm_generation'
          : work.upload
            ? 'confirm_upload'
            : 'confirm_signout'
        const options: MessageBoxOptions = {
          type: 'question',
          title: switchTitle,
          message: t(`dialog.personal_profile.${messageKey}`),
          buttons: [confirmation.cancel, hasWork ? t('dialog.personal_profile.stop_and_switch') : confirmation.proceed],
          defaultId: 0,
          cancelId: 0
        }
        const parent = BrowserWindow.getFocusedWindow()
        const { response } = await (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options))
        return response === 1
      },
      stopCurrentProfile: async () => {
        stoppedRuntime = true
        const sync = modelSync
        sync?.controller.abort()
        await sync?.promise.catch(() => undefined)
        try {
          return await application.preparePersonalProfileSwitch()
        } finally {
          if (!application.isQuitting) stoppedRuntime = false
        }
      },
      commitSelection: (profile) => {
        commitPersonalProfile(root, previous, profile, credential)
        expiredLogin = expired
      },
      activateProfile: (profile, commit) =>
        application.activateDataSpace(resolvePersonalRuntimeLocation(root, profile), profile.kind, commit),
      recoverSource
    })
    const result = await coordinator.switchTo(target).catch(async (error) => {
      if (application.isQuitting) return recoverSource(error)
      await migration?.rollback()
      throw error
    })
    if (result === 'updated') {
      await migration
        ?.finish()
        .catch((error: unknown) => logger.warn('Could not remove empty import backup', error as Error))
    } else if (result === 'cancelled') {
      await migration?.rollback()
    }
    if (result === 'updated' && logoutCredential) {
      void revokePersonalOAuthCredential(logoutCredential).catch(() => undefined)
    }
    if (result === 'updated' || result === 'recovered') {
      stoppedRuntime = false
      modelSyncStatus = 'not_synced'
      application.get('MainWindowService').showMainWindow()
      if (result === 'recovered') {
        // dialog.showErrorBox(switchTitle, recoveredMessage)
        // MEA:personal-profile-startup Show recovery feedback after the retained window displays its renderer.
        const window = await application.get('WindowManager').waitForMainWindowReady()
        if (window) {
          void dialog
            .showMessageBox(window, { type: 'info', title: switchTitle, message: recoveredMessage, noLink: true })
            .catch((error: unknown) => logger.warn('Could not show data-space recovery confirmation', error as Error))
        }
      }
      void syncPersonalModelConfig().catch(() => undefined)
    }
    return result
  } finally {
    releaseWorkAdmission?.()
    busy = false
  }
}
