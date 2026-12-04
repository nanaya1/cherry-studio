import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { getInstallerDeploymentPath, readDeploymentConfig } from '../DeploymentConfig'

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
  it.each([
    ['win32', path.join('program-data', 'MEA-Cowork-Enterprise', 'installation.json')],
    ['darwin', '/Library/Application Support/MEA-Cowork-Enterprise/installation.json'],
    ['linux', '/etc/mea-cowork-enterprise/installation.json']
  ])('uses the %s installer seed location', (platform, expected) => {
    const descriptor = Object.getOwnPropertyDescriptor(process, 'platform')!
    vi.stubEnv('ProgramData', 'program-data')
    Object.defineProperty(process, 'platform', { ...descriptor, value: platform })
    try {
      expect(getInstallerDeploymentPath()).toBe(expected)
    } finally {
      Object.defineProperty(process, 'platform', descriptor)
      vi.unstubAllEnvs()
    }
  })

  it('imports the installer config into the resolved data root before enterprise login', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'cowork-deployment-'))
    try {
      const installerPath = path.join(directory, 'installation.json')
      const actualRoot = path.join(directory, 'relocated-data')
      const destination = path.join(actualRoot, 'deployment.json')
      writeFileSync(installerPath, JSON.stringify(deployment))
      vi.stubEnv('MAIN_VITE_ORG_SERVER_BASE_URL', '')
      vi.resetModules()
      const { initializeOrgDeployment } = await import('../OrgApiClient')
      initializeOrgDeployment(actualRoot, installerPath)

      expect((await import('../OrgApiClient')).ORG_SERVER_BASE_URL).toBe(deployment.orgServerBaseUrl)
      expect(JSON.parse(readFileSync(destination, 'utf8'))).toEqual(deployment)

      const changed = { orgServerBaseUrl: 'https://updated.intra.example.com' }
      writeFileSync(installerPath, JSON.stringify(changed))
      initializeOrgDeployment(actualRoot, installerPath)
      expect((await import('../OrgApiClient')).ORG_SERVER_BASE_URL).toBe(deployment.orgServerBaseUrl)
      expect(JSON.parse(readFileSync(destination, 'utf8'))).toEqual(deployment)

      writeFileSync(destination, 'invalid')
      initializeOrgDeployment(actualRoot, installerPath)
      expect((await import('../OrgApiClient')).ORG_SERVER_BASE_URL).toBeNull()
      expect(readFileSync(destination, 'utf8')).toBe('invalid')
    } finally {
      vi.unstubAllEnvs()
      vi.resetModules()
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
