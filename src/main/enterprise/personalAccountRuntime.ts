import { readFileSync } from 'node:fs'

import { BrowserWindow, dialog, type MessageBoxOptions, safeStorage } from 'electron'

import { application } from '@application'
import { loggerService } from '@logger'
import { type PersonalProfile, resolvePersonalProfileLocation } from '@main/core/preboot/personalProfileLocation'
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

import { loginPersonalAccount, readPersonalAccountData } from './personalAccountLogin'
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
    const token = safeStorage.decryptString(readFileSync(personalCredentialPath(root, profile)))
    const response = await fetch(`${personalAccountEndpoint()}/api/v1/auth/me`, {
      redirect: 'error',
      headers: { token },
      signal
    })
    if (response.status === 401) return 'expired'
    if (!response.ok) return 'unavailable'
    const body = await response.json()
    if (body?.code === 401) return 'expired'
    return body?.code === 200 &&
      body.data?.serverInstanceId === profile.serverInstanceId &&
      String(body.data?.id) === profile.userId
      ? 'valid'
      : 'unavailable'
  } catch {
    return 'unavailable'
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

async function syncActivePersonalModels(signal: AbortSignal): Promise<number | null> {
  const root = getPersonalDataRoot()
  const profile = readPersonalProfileSelection(root)
  if (profile.kind !== 'account' || stoppedRuntime) return null
  const file = personalCredentialPath(root, profile)
  const encrypted = readFileSync(file)
  const token = safeStorage.decryptString(encrypted)
  const snapshot = await readPersonalAccountData(
    await fetch(`${personalAccountEndpoint()}/api/v1/client/model/config`, {
      redirect: 'error',
      headers: { token },
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)])
    })
  )
  if (signal.aborted || stoppedRuntime || !encrypted.equals(readFileSync(file))) return null
  return applyPersonalModelSnapshot(snapshot, profile)
}

function personalAccountEndpoint(): string {
  const endpoint = new URL(import.meta.env.MAIN_VITE_ORG_SERVER_BASE_URL?.trim() ?? '')
  const isInternalHttp =
    endpoint.protocol === 'http:' &&
    (endpoint.hostname === '127.0.0.1' || endpoint.origin === 'http://10.88.40.144:8082')
  if (endpoint.protocol !== 'https:' && !isInternalHttp) {
    throw new Error('Personal account authentication requires HTTPS')
  }
  return endpoint.origin
}

export async function getPersonalAccountDetails(): Promise<{ username: string; displayName: string } | null> {
  const root = getPersonalDataRoot()
  const profile = readPersonalProfileSelection(root)
  if (profile.kind !== 'account' || stoppedRuntime) return null
  if (profile.username) return { username: profile.username, displayName: profile.displayName || profile.username }
  if (!safeStorage.isEncryptionAvailable()) return null

  try {
    const token = safeStorage.decryptString(readFileSync(personalCredentialPath(root, profile)))
    const account = (await readPersonalAccountData(
      await fetch(`${personalAccountEndpoint()}/api/v1/auth/me`, {
        redirect: 'error',
        headers: { token },
        signal: AbortSignal.timeout(5_000)
      })
    )) as { serverInstanceId?: unknown; id?: unknown; username?: unknown; showName?: unknown } | null
    if (
      stoppedRuntime ||
      account?.serverInstanceId !== profile.serverInstanceId ||
      String(account.id) !== profile.userId ||
      typeof account.username !== 'string'
    ) {
      return null
    }
    const username = account.username.trim()
    return username
      ? { username, displayName: (typeof account.showName === 'string' && account.showName.trim()) || username }
      : null
  } catch {
    return null
  }
}

export async function changePersonalAccount(
  input: Parameters<typeof loginPersonalAccount>[1] | null,
  confirmation: { title: string; message: string; cancel: string; proceed: string }
): Promise<'updated' | 'cancelled' | 'busy' | 'recovered' | 'relaunching'> {
  if (busy || stoppedRuntime) return 'busy'
  busy = true
  let releaseWorkAdmission: (() => void) | undefined
  try {
    const root = getPersonalDataRoot()
    const previous = readPersonalProfileSelection(root)
    let target: PersonalProfile = { kind: 'guest' }
    let credential: Buffer | undefined
    if (input) {
      const baseUrl = personalAccountEndpoint()
      const key = import.meta.env.MAIN_VITE_ORG_RSA_PUBLIC_KEY?.trim()
      if (!baseUrl || !key || !safeStorage.isEncryptionAvailable()) {
        throw new Error('Personal account authentication is unavailable')
      }
      const publicKey = key.startsWith('-----BEGIN')
        ? key
        : `-----BEGIN PUBLIC KEY-----\n${key}\n-----END PUBLIC KEY-----`
      const session = await loginPersonalAccount({ baseUrl, publicKey, fetch }, input, AbortSignal.timeout(30_000))
      target = {
        kind: 'account',
        serverInstanceId: session.serverInstanceId,
        userId: session.userId,
        username: session.username,
        displayName: session.displayName
      }
      if (
        previous.kind === 'account' &&
        (previous.serverInstanceId !== target.serverInstanceId || previous.userId !== target.userId)
      ) {
        throw new Error('Sign out before signing in to a different account')
      }
      credential = safeStorage.encryptString(session.accessToken)
    }

    if (resolvePersonalProfileLocation(root, previous) === resolvePersonalProfileLocation(root, target)) {
      if (credential) writePersonalCredential(root, target, credential)
      if (input) {
        writePersonalProfileSelection(root, target)
        void (modelSync?.promise ?? Promise.resolve())
          .catch(() => undefined)
          .then(syncPersonalModelConfig)
          .catch(() => undefined)
      }
      return 'updated'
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
          await application.activateDataSpace(resolvePersonalProfileLocation(root, previous), previous.kind)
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
        if (input && !hasWork) return true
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
      commitSelection: (profile) => commitPersonalProfile(root, previous, profile, credential),
      activateProfile: (profile, commit) =>
        application.activateDataSpace(resolvePersonalProfileLocation(root, profile), profile.kind, commit),
      recoverSource
    })
    const result = await coordinator.switchTo(target).catch(async (error) => {
      if (!application.isQuitting) throw error
      return recoverSource(error)
    })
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
