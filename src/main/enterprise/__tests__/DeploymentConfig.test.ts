import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { readDeploymentConfig } from '../DeploymentConfig'

const deployment = {
  orgServerBaseUrl: 'https://cowork.intra.example.com'
}

describe('installed enterprise configuration', () => {
  it('distinguishes missing, valid and invalid files', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'cowork-deployment-'))
    const filename = path.join(directory, 'deployment.json')
    try {
      expect(readDeploymentConfig(filename)).toBeUndefined()
      writeFileSync(filename, JSON.stringify(deployment))
      expect(readDeploymentConfig(filename)).toEqual(deployment)
      const legacy = { ...deployment, schemaVersion: 1, serverInstanceId: '9a38eaa8-d367-41b3-b8e2-90cebef54422' }
      writeFileSync(filename, JSON.stringify(legacy))
      expect(readDeploymentConfig(filename)).toEqual({ ...deployment, schemaVersion: 1 })
      writeFileSync(filename, JSON.stringify({ ...deployment, schemaVersion: 1, serverInstanceId: 'old-instance-id' }))
      expect(readDeploymentConfig(filename)).toEqual({ ...deployment, schemaVersion: 1 })
      writeFileSync(filename, JSON.stringify({ ...deployment, orgServerBaseUrl: 'https://example.com/api' }))
      expect(readDeploymentConfig(filename)).toBeNull()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
  it('uses the installed Windows file with an empty build-time address', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'cowork-program-data-'))
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
    try {
      const configDirectory = path.join(directory, 'Cowork')
      mkdirSync(configDirectory)
      writeFileSync(path.join(configDirectory, 'deployment.json'), JSON.stringify(deployment))
      vi.stubEnv('ProgramData', directory)
      vi.stubEnv('MAIN_VITE_ORG_SERVER_BASE_URL', '')
      vi.resetModules()
      Object.defineProperty(process, 'platform', { ...platform, value: 'win32' })
      const { deploymentConfig } = await import('../DeploymentConfig')
      Object.defineProperty(process, 'platform', platform)

      const { ORG_SERVER_BASE_URL } = await import('../OrgApiClient')
      expect(deploymentConfig).toEqual(deployment)
      expect(ORG_SERVER_BASE_URL).toBe(deployment.orgServerBaseUrl)
    } finally {
      Object.defineProperty(process, 'platform', platform)
      vi.unstubAllEnvs()
      vi.resetModules()
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
