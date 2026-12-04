import { readFileSync } from 'node:fs'
import path from 'node:path'

import { loggerService } from '@logger'
import { DEV_PROFILE_ROOT } from '@main/core/paths/constants'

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

// Resolve before Electron initializes its profile paths.
function resolveDeploymentPath() {
  if (process.platform === 'darwin') {
    return DEV_PROFILE_ROOT
      ? path.join(DEV_PROFILE_ROOT, 'deployment.json')
      : '/Library/Application Support/Cowork/deployment.json'
  }
  if (process.platform === 'linux') {
    return DEV_PROFILE_ROOT ? path.join(DEV_PROFILE_ROOT, 'deployment.json') : '/etc/cowork/deployment.json'
  }
  if (process.platform === 'win32' && process.env.ProgramData) {
    return path.join(process.env.ProgramData, 'Cowork', 'deployment.json')
  }
  return undefined
}

const deploymentPath = resolveDeploymentPath()
export const deploymentConfig = deploymentPath ? readDeploymentConfig(deploymentPath) : undefined
