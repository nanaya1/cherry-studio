import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ErrorCode } from '@shared/data/api/errors'
import { XUELANG_PROVIDER_ID } from '@shared/data/presets/xuelang'

const notifyDataChange = vi.hoisted(() => vi.fn())
vi.mock('@data/dataApiDataChange', () => ({ notifyDataApiDataChange: notifyDataChange }))

const {
  createMock,
  listMock,
  getByProviderIdMock,
  updateMock,
  deleteMock,
  getApiKeysMock,
  addApiKeyMock,
  replaceApiKeysMock,
  getAuthConfigMock,
  updateApiKeyMock,
  deleteApiKeyMock,
  getProviderPresetMock,
  moveMock,
  reorderMock
} = vi.hoisted(() => ({
  createMock: vi.fn(),
  listMock: vi.fn(),
  getByProviderIdMock: vi.fn(),
  updateMock: vi.fn(),
  deleteMock: vi.fn(),
  getApiKeysMock: vi.fn(),
  addApiKeyMock: vi.fn(),
  replaceApiKeysMock: vi.fn(),
  getAuthConfigMock: vi.fn(),
  updateApiKeyMock: vi.fn(),
  deleteApiKeyMock: vi.fn(),
  getProviderPresetMock: vi.fn(),
  moveMock: vi.fn(),
  reorderMock: vi.fn()
}))

vi.mock('@data/services/ProviderRegistryService', () => ({
  providerRegistryService: {
    getProviderPreset: getProviderPresetMock
  }
}))

vi.mock('@data/services/ProviderService', () => ({
  hasCurrentXuelangSnapshot: () => true,
  providerService: {
    create: createMock,
    list: listMock,
    getByProviderId: getByProviderIdMock,
    update: updateMock,
    delete: deleteMock,
    getApiKeys: getApiKeysMock,
    addApiKey: addApiKeyMock,
    replaceApiKeys: replaceApiKeysMock,
    getAuthConfig: getAuthConfigMock,
    updateApiKey: updateApiKeyMock,
    deleteApiKey: deleteApiKeyMock,
    move: moveMock,
    reorder: reorderMock
  }
}))

import { providerHandlers } from '../providers'

describe('providerHandlers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getByProviderIdMock.mockReset().mockImplementation((providerId: string) => ({ id: providerId }))
  })

  describe('企业内置服务商', () => {
    const params = { providerId: XUELANG_PROVIDER_ID }
    const keyParams = { ...params, keyId: 'managed-key' }

    it('在详情和列表中返回领域服务提供的同步状态', async () => {
      const provider = { id: XUELANG_PROVIDER_ID, managedSyncState: 'syncing' }
      getByProviderIdMock.mockReturnValueOnce(provider)
      listMock.mockReturnValueOnce([provider])

      await expect(providerHandlers['/providers/:providerId'].GET({ params })).resolves.toMatchObject({
        managedSyncState: 'syncing'
      })
      await expect(providerHandlers['/providers'].GET({ query: {} })).resolves.toMatchObject([
        { id: XUELANG_PROVIDER_ID, managedSyncState: 'syncing' }
      ])
    })

    it('不返回凭据或未知字段，保留关闭状态和路由元数据', async () => {
      const managedRoutes = {
        endpointConfigs: { 'openai-chat-completions': { baseUrl: 'https://example.com/v1' } },
        models: [{ id: 'model', endpointTypes: ['openai-chat-completions'] }]
      }
      getApiKeysMock.mockReturnValueOnce([
        {
          id: 'managed-key',
          key: 'secret-value',
          label: 'Cowork',
          isEnabled: false,
          managedRoutes: { ...managedRoutes, secret: 'another-secret' },
          secret: 'unknown-field'
        }
      ])

      await expect(providerHandlers['/providers/:providerId/api-keys'].GET({ params, query: {} })).resolves.toEqual({
        keys: [{ id: 'managed-key', key: 'se****alue', label: 'Cowork', isEnabled: false, managedRoutes }]
      })
    })

    it('只允许更新服务商和 Key 的开关，Key 更新成功后刷新模型选择器', async () => {
      const provider = { id: XUELANG_PROVIDER_ID, isEnabled: false }
      const updatedKeyProvider = { ...provider, apiKeys: [{ id: 'managed-key', isEnabled: true }] }
      updateMock.mockReturnValueOnce(provider)
      updateApiKeyMock.mockReturnValueOnce(updatedKeyProvider)

      await expect(
        providerHandlers['/providers/:providerId'].PATCH({ params, body: { isEnabled: false } })
      ).resolves.toEqual(provider)
      await expect(
        providerHandlers['/providers/:providerId/api-keys/:keyId'].PATCH({
          params: keyParams,
          body: { isEnabled: true }
        })
      ).resolves.toEqual(updatedKeyProvider)
      expect(notifyDataChange).toHaveBeenCalledExactlyOnceWith([{ endpoint: '/models', kind: 'membership' }])
    })

    it('拒绝混入只读字段的更新，不发出模型变更通知', async () => {
      await expect(
        providerHandlers['/providers/:providerId'].PATCH({ params, body: { isEnabled: false, name: 'Custom' } })
      ).rejects.toMatchObject({ code: ErrorCode.INVALID_OPERATION })
      await expect(
        providerHandlers['/providers/:providerId/api-keys/:keyId'].PATCH({
          params: keyParams,
          body: { isEnabled: false, label: 'Custom' }
        })
      ).rejects.toMatchObject({ code: ErrorCode.INVALID_OPERATION })
      expect(updateMock).not.toHaveBeenCalled()
      expect(updateApiKeyMock).not.toHaveBeenCalled()
      expect(notifyDataChange).not.toHaveBeenCalled()
    })

    it.each([
      ['新增服务商', () => providerHandlers['/providers'].POST({ body: { ...params, name: 'Custom' } }), createMock],
      ['删除服务商', () => providerHandlers['/providers/:providerId'].DELETE({ params }), deleteMock],
      [
        '新增 Key',
        () => providerHandlers['/providers/:providerId/api-keys'].POST({ params, body: { key: 'test-key' } }),
        addApiKeyMock
      ],
      [
        '替换 Key',
        () => providerHandlers['/providers/:providerId/api-keys'].PUT({ params, body: { keys: [] } }),
        replaceApiKeysMock
      ],
      [
        '删除 Key',
        () => providerHandlers['/providers/:providerId/api-keys/:keyId'].DELETE({ params: keyParams }),
        deleteApiKeyMock
      ]
    ] as const)('拒绝%s且不写入', async (_operation, run, write) => {
      await expect(run()).rejects.toMatchObject({ code: ErrorCode.INVALID_OPERATION })
      expect(write).not.toHaveBeenCalled()
    })

    it('允许更新备注和拖动顺序，拒绝混入其他设置', async () => {
      const notes = { providerSettings: { notes: 'local notes' } }
      await providerHandlers['/providers/:providerId'].PATCH({ params, body: notes })
      expect(updateMock).toHaveBeenCalledExactlyOnceWith(XUELANG_PROVIDER_ID, notes)
      await expect(
        providerHandlers['/providers/:providerId'].PATCH({
          params,
          body: { providerSettings: { notes: 'local notes', extraHeaders: { example: 'value' } } }
        })
      ).rejects.toMatchObject({ code: ErrorCode.INVALID_OPERATION })

      const moves = [{ id: XUELANG_PROVIDER_ID, anchor: { position: 'last' as const } }]
      await providerHandlers['/providers/order:batch'].PATCH({ body: { moves } })
      expect(reorderMock).toHaveBeenCalledExactlyOnceWith(moves)
      await providerHandlers['/providers/:id/order'].PATCH({
        params: { id: XUELANG_PROVIDER_ID },
        body: { position: 'first' }
      })
      expect(moveMock).toHaveBeenCalledExactlyOnceWith(XUELANG_PROVIDER_ID, { position: 'first' })
    })
  })

  describe('/providers', () => {
    it('accepts a minimal create payload without DB-managed fields', async () => {
      createMock.mockReturnValueOnce({
        id: 'custom-provider',
        name: 'CherryAI',
        defaultChatEndpoint: 'openai-chat-completions',
        apiKeys: [],
        authType: 'api-key',
        reportsActualCost: false,
        settings: {},
        isEnabled: true
      })

      const body = {
        providerId: 'custom-provider',
        name: 'CherryAI',
        defaultChatEndpoint: 'openai-chat-completions'
      }

      const result = await providerHandlers['/providers'].POST({ body } as never)

      expect(createMock).toHaveBeenCalledWith(body)
      expect(result).toMatchObject({
        id: 'custom-provider',
        name: 'CherryAI'
      })
    })

    it('rejects unknown create fields before calling the service', async () => {
      await expect(
        providerHandlers['/providers'].POST({
          body: {
            providerId: 'custom-provider',
            name: 'CherryAI',
            createdAt: Date.now()
          }
        } as never)
      ).rejects.toThrow()

      expect(createMock).not.toHaveBeenCalled()
    })
  })

  describe('/providers/:providerId', () => {
    it('delegates PATCH to providerService.update with parsed body', async () => {
      const updated = { id: 'openai', isEnabled: true }
      updateMock.mockReturnValueOnce(updated)

      const result = await providerHandlers['/providers/:providerId'].PATCH({
        params: { providerId: 'openai' },
        body: { isEnabled: true }
      })

      expect(updateMock).toHaveBeenCalledWith('openai', { isEnabled: true })
      expect(result).toBe(updated)
    })

    it('rejects DB-managed update fields before calling the service', async () => {
      await expect(
        providerHandlers['/providers/:providerId'].PATCH({
          params: { providerId: 'openai' },
          body: { updatedAt: Date.now() }
        } as never)
      ).rejects.toThrow()

      expect(updateMock).not.toHaveBeenCalled()
    })

    it('delegates DELETE to providerService.delete', async () => {
      deleteMock.mockReturnValueOnce(undefined)

      const result = await providerHandlers['/providers/:providerId'].DELETE({
        params: { providerId: 'openai' }
      })

      expect(deleteMock).toHaveBeenCalledWith('openai')
      expect(result).toBeUndefined()
    })
  })

  describe('/providers/:providerId/api-keys', () => {
    it('returns all api keys so settings edits preserve disabled entries', async () => {
      const keys = [
        { id: 'enabled-key', key: 'sk-enabled', isEnabled: true },
        { id: 'disabled-key', key: 'sk-disabled', isEnabled: false, label: 'Backup' }
      ]
      getApiKeysMock.mockReturnValueOnce(keys)

      const result = await providerHandlers['/providers/:providerId/api-keys'].GET({
        params: { providerId: 'openai' }
      } as never)

      expect(getApiKeysMock).toHaveBeenCalledWith('openai', {})
      expect(result).toEqual({ keys })
    })

    it('forwards ?enabled=true to the service so callers can request enabled keys only', async () => {
      const enabledKeys = [{ id: 'enabled-key', key: 'sk-enabled', isEnabled: true }]
      getApiKeysMock.mockReturnValueOnce(enabledKeys)

      const result = await providerHandlers['/providers/:providerId/api-keys'].GET({
        params: { providerId: 'openai' },
        query: { enabled: true }
      })

      expect(getApiKeysMock).toHaveBeenCalledWith('openai', { enabled: true })
      expect(result).toEqual({ keys: enabledKeys })
    })

    it('replaces API keys through the dedicated api-keys resource', async () => {
      const keys = [{ id: 'key-a', key: 'sk-a', isEnabled: true }]
      replaceApiKeysMock.mockResolvedValueOnce({ id: 'openai', apiKeys: [{ id: 'key-a', isEnabled: true }] })

      await providerHandlers['/providers/:providerId/api-keys'].PUT({
        params: { providerId: 'openai' },
        body: { keys }
      })

      expect(replaceApiKeysMock).toHaveBeenCalledWith('openai', keys)
    })

    it('adds one API key with an optional label', async () => {
      const updated = { id: 'openai', apiKeys: [{ id: 'key-a', key: 'sk-a', label: 'Primary', isEnabled: true }] }
      addApiKeyMock.mockResolvedValueOnce(updated)

      const result = await providerHandlers['/providers/:providerId/api-keys'].POST({
        params: { providerId: 'openai' },
        body: { key: 'sk-a', label: 'Primary' }
      })

      expect(addApiKeyMock).toHaveBeenCalledWith('openai', 'sk-a', 'Primary')
      expect(result).toBe(updated)
    })

    it('rejects empty POST API keys before calling the service', async () => {
      await expect(
        providerHandlers['/providers/:providerId/api-keys'].POST({
          params: { providerId: 'openai' },
          body: { key: '' }
        })
      ).rejects.toThrow()

      expect(addApiKeyMock).not.toHaveBeenCalled()
    })

    it('rejects malformed replacement key entries before calling the service', async () => {
      await expect(
        providerHandlers['/providers/:providerId/api-keys'].PUT({
          params: { providerId: 'openai' },
          body: { keys: [{ id: 'key-a', key: 'sk-a' }] }
        } as never)
      ).rejects.toThrow()

      expect(replaceApiKeysMock).not.toHaveBeenCalled()
    })
  })

  describe('/providers/:providerId/auth-config', () => {
    it('delegates GET to providerService.getAuthConfig', async () => {
      const authConfig = { type: 'bearer', token: 'token' }
      getAuthConfigMock.mockReturnValueOnce(authConfig)

      const result = await providerHandlers['/providers/:providerId/auth-config'].GET({
        params: { providerId: 'vertexai' }
      })

      expect(getAuthConfigMock).toHaveBeenCalledWith('vertexai')
      expect(result).toBe(authConfig)
    })

    it('strips oauth access/refresh tokens but keeps non-secret metadata', async () => {
      getAuthConfigMock.mockReturnValueOnce({
        type: 'oauth',
        clientId: 'client-1',
        accountId: 'acc-1',
        accessToken: 'secret-access',
        refreshToken: 'secret-refresh',
        expiresAt: 123
      })

      const result = await providerHandlers['/providers/:providerId/auth-config'].GET({
        params: { providerId: 'cherryin' }
      })

      expect(result).toEqual({ type: 'oauth', clientId: 'client-1', accountId: 'acc-1', expiresAt: 123 })
      expect(result).not.toHaveProperty('accessToken')
      expect(result).not.toHaveProperty('refreshToken')
    })
  })

  describe('/providers/:providerId/preset', () => {
    it('returns only the requested validated preset fields', async () => {
      getByProviderIdMock.mockReturnValueOnce({ id: 'custom-openai', presetProviderId: 'openai' })
      getProviderPresetMock.mockReturnValueOnce({
        endpointConfigs: { 'openai-chat-completions': { baseUrl: 'https://api.openai.com/v1' } },
        models: []
      })

      const result = await providerHandlers['/providers/:providerId/preset'].GET({
        params: { providerId: 'custom-openai' },
        query: { fields: ['endpointConfigs', 'models'] }
      } as never)

      expect(getProviderPresetMock).toHaveBeenCalledWith('custom-openai', ['endpointConfigs', 'models'], 'openai')
      expect(result).toEqual({
        endpointConfigs: { 'openai-chat-completions': { baseUrl: 'https://api.openai.com/v1' } },
        models: []
      })
    })

    it('preserves explicit custom provenance when the runtime provider has no preset id', async () => {
      getByProviderIdMock.mockReturnValueOnce({ id: 'future-registry-collision', presetProviderId: undefined })
      getProviderPresetMock.mockReturnValueOnce({ endpointConfigs: null })

      await providerHandlers['/providers/:providerId/preset'].GET({
        params: { providerId: 'future-registry-collision' },
        query: { fields: 'endpointConfigs' }
      } as never)

      expect(getProviderPresetMock).toHaveBeenCalledWith('future-registry-collision', ['endpointConfigs'], null)
    })

    it('rejects unknown or missing fields before resolving the provider', async () => {
      await expect(
        providerHandlers['/providers/:providerId/preset'].GET({
          params: { providerId: 'openai' },
          query: { fields: 'websites' }
        } as never)
      ).rejects.toThrow()
      await expect(
        providerHandlers['/providers/:providerId/preset'].GET({
          params: { providerId: 'openai' }
        } as never)
      ).rejects.toThrow()

      expect(getByProviderIdMock).not.toHaveBeenCalled()
      expect(getProviderPresetMock).not.toHaveBeenCalled()
    })
  })

  describe('/providers/:providerId/api-keys/:keyId', () => {
    it('updates one API key by ID', async () => {
      const updated = { id: 'openai', apiKeys: [{ id: 'key-a', key: 'sk-new', isEnabled: false }] }
      updateApiKeyMock.mockResolvedValueOnce(updated)

      const result = await providerHandlers['/providers/:providerId/api-keys/:keyId'].PATCH({
        params: { providerId: 'openai', keyId: 'key-a' },
        body: { key: 'sk-new', isEnabled: false }
      })

      expect(updateApiKeyMock).toHaveBeenCalledWith('openai', 'key-a', { key: 'sk-new', isEnabled: false })
      expect(result).toBe(updated)
    })

    it('rejects invalid API key updates before calling the service', async () => {
      await expect(
        providerHandlers['/providers/:providerId/api-keys/:keyId'].PATCH({
          params: { providerId: 'openai', keyId: 'key-a' },
          body: { key: '' }
        })
      ).rejects.toThrow()

      expect(updateApiKeyMock).not.toHaveBeenCalled()
    })

    it('deletes one API key by ID', async () => {
      const updated = { id: 'openai', apiKeys: [] }
      deleteApiKeyMock.mockResolvedValueOnce(updated)

      const result = await providerHandlers['/providers/:providerId/api-keys/:keyId'].DELETE({
        params: { providerId: 'openai', keyId: 'key-a' }
      })

      expect(deleteApiKeyMock).toHaveBeenCalledWith('openai', 'key-a')
      expect(result).toBe(updated)
    })
  })

  describe('/providers/:id/order', () => {
    it('delegates provider moves to providerService.move', async () => {
      await providerHandlers['/providers/:id/order'].PATCH({
        params: { id: 'openai' },
        body: { before: 'anthropic' }
      })

      expect(moveMock).toHaveBeenCalledWith('openai', { before: 'anthropic' })
    })

    it('rejects invalid move anchors before calling the service', async () => {
      await expect(
        providerHandlers['/providers/:id/order'].PATCH({
          params: { id: 'openai' },
          body: { before: '' }
        })
      ).rejects.toThrow()

      expect(moveMock).not.toHaveBeenCalled()
    })
  })

  describe('/providers/order:batch', () => {
    it('delegates provider reorder batches to providerService.reorder', async () => {
      const moves = [{ id: 'openai', anchor: { position: 'first' as const } }]

      await providerHandlers['/providers/order:batch'].PATCH({
        body: { moves }
      })

      expect(reorderMock).toHaveBeenCalledWith(moves)
    })

    it('rejects empty reorder batches before calling the service', async () => {
      await expect(
        providerHandlers['/providers/order:batch'].PATCH({
          body: { moves: [] }
        })
      ).rejects.toThrow()

      expect(reorderMock).not.toHaveBeenCalled()
    })
  })
})
