import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { loggerService } from '@logger'

import { deploymentSchema } from './deploymentSchema'

export function readDeploymentConfig(filename: string) {
  try {
    return deploymentSchema.parse(JSON.parse(readFileSync(filename, 'utf8').replace(/^\uFEFF/, '')))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    loggerService.withContext('DeploymentConfig').warn('Invalid or unreadable enterprise deployment configuration')
    return null
  }
}

// Installers run with elevated privileges, before the user's data root is known.
export function getInstallerDeploymentPath(): string | undefined {
  if (process.platform === 'darwin') return '/Library/Application Support/MEA-Cowork-Enterprise/installation.json'
  if (process.platform === 'linux') return '/etc/mea-cowork-enterprise/installation.json'
  if (process.platform === 'win32' && process.env.ProgramData) {
    return path.join(process.env.ProgramData, 'MEA-Cowork-Enterprise', 'installation.json')
  }
  return undefined
}

export let deploymentConfig: ReturnType<typeof readDeploymentConfig>

export function initializeDeploymentConfig(dataRoot: string, installerPath?: string): void {
  const filename = path.join(dataRoot, 'deployment.json')
  const existing = readDeploymentConfig(filename)
  if (existing !== undefined || !installerPath) {
    deploymentConfig = existing
    return
  }

  const installerConfig = readDeploymentConfig(installerPath)
  deploymentConfig = installerConfig
  if (!installerConfig) return

  const temporary = path.join(dataRoot, `.deployment-${randomUUID()}.tmp`)
  try {
    mkdirSync(dataRoot, { recursive: true })
    writeFileSync(temporary, `${JSON.stringify(installerConfig, null, 2)}\n`, { flag: 'wx', mode: 0o600 })
    renameSync(temporary, filename)
  } catch (error) {
    loggerService
      .withContext('DeploymentConfig')
      .warn('Could not persist the imported enterprise deployment configuration')
    deploymentConfig = null
  } finally {
    try {
      rmSync(temporary, { force: true })
    } catch {
      // A failed import should keep its original error state.
    }
  }
}
