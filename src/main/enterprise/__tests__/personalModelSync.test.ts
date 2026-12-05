import { resolve } from 'node:path'

import { setupTestDatabase } from '@test-helpers/db'
import { MockMainPreferenceServiceUtils } from '@test-mocks/main/PreferenceService'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { application } from '@application'
import { userProviderTable } from '@data/db/schemas/userProvider'
import { modelService } from '@data/services/ModelService'
import { providerRegistryService } from '@data/services/ProviderRegistryService'
import { providerService } from '@data/services/ProviderService'
import { generateOrderKeyBetween } from '@data/services/utils/orderKey'

import { applyPersonalModelSnapshot } from '../personalModelSync'

vi.mock('@main/utils/appEdition', () => ({ getAppEdition: () => 'global' }))

const identity = { serverInstanceId: 'server', userId: '7' }
const assignment = {
  id: '42',
  name: 'Cowork',
  apiKey: 'test-assigned-key',
  defaultChatEndpoint: 'openai-responses',
  endpointConfigs: {
    'openai-responses': { baseUrl: 'https://gateway.example/v1' },
    'openai-chat-completions': { baseUrl: 'https://gateway.example/v1' }
  },
  models: [{ id: 'assigned-model', endpointTypes: ['openai-responses', 'openai-chat-completions'] }]
}
const snapshot = { ...identity, tenantId: '9', providers: [assignment] }

describe('personal Xuelang model sync', () => {
  const db = setupTestDatabase()

  beforeEach(() => {
    MockMainPreferenceServiceUtils.resetMocks()
    providerRegistryService.clearCache()
    vi.mocked(application.getPath).mockImplementation((key: string, filename?: string) =>
      key === 'feature.provider_registry.data' && filename
        ? resolve('packages/provider-registry/data', filename)
        : `/mock/${key}`
    )
    db.db
      .insert(userProviderTable)
      .values({
        providerId: 'xuelang',
        name: '雪浪工匠',
        orderKey: generateOrderKeyBetween(null, null),
        endpointConfigs: { 'openai-responses': { baseUrl: 'https://api.xuelanglm.com/v1' } },
        apiKeys: [{ id: 'local', key: 'test-local-key', isEnabled: true }]
      })
      .run()
  })

  it('uses the existing provider, then removes revoked credentials and disables the model on an empty snapshot', async () => {
    await expect(applyPersonalModelSnapshot(snapshot, identity)).resolves.toBe(1)
    expect(providerService.getApiKeys('xuelang', { enabled: true })).toMatchObject([
      { id: 'cowork:9:42', key: 'test-assigned-key' }
    ])
    expect(modelService.getByKey('xuelang', 'assigned-model').isEnabled).toBe(true)
    expect(providerService.getByProviderId('xuelang').endpointConfigs?.['openai-responses']?.baseUrl).toBe(
      'https://gateway.example/v1'
    )

    await expect(applyPersonalModelSnapshot({ ...snapshot, providers: [] }, identity)).resolves.toBe(0)
    expect(providerService.getApiKeys('xuelang')).toEqual([{ id: 'local', key: 'test-local-key', isEnabled: false }])
    expect(modelService.getByKey('xuelang', 'assigned-model').isEnabled).toBe(false)
  })

  it('uses registry defaults for assigned models and preserves local tuning on refresh', async () => {
    const known = {
      ...snapshot,
      providers: [{ ...assignment, models: [{ id: 'gpt-5-mini', endpointTypes: ['openai-responses'] }] }]
    }
    await expect(applyPersonalModelSnapshot(known, identity)).resolves.toBe(1)
    expect(modelService.getByKey('xuelang', 'gpt-5-mini')).toMatchObject({
      presetModelId: 'gpt-5-mini',
      endpointTypes: ['openai-responses']
    })
    modelService.update('xuelang', 'gpt-5-mini', { contextWindow: 123_000, isHidden: true })
    await applyPersonalModelSnapshot(known, identity)
    expect(modelService.getByKey('xuelang', 'gpt-5-mini')).toMatchObject({
      contextWindow: 123_000,
      isHidden: true,
      isEnabled: true
    })
  })

  it.each([false, true])('refreshes legacy capability defaults (explicit edit: %s)', async (explicit) => {
    const modelId = 'gpt-5-mini'
    modelService.create([
      {
        dto: {
          providerId: 'xuelang',
          modelId,
          name: 'My model',
          contextWindow: 123_000,
          ...(explicit ? { capabilities: [], inputModalities: [] } : {})
        }
      }
    ])
    const known = {
      ...snapshot,
      providers: [{ ...assignment, models: [{ id: modelId, endpointTypes: ['openai-responses'] }] }]
    }
    await applyPersonalModelSnapshot(known, identity)
    await applyPersonalModelSnapshot(known, identity)

    const model = modelService.getByKey('xuelang', modelId)
    expect(model).toMatchObject({ id: 'xuelang::gpt-5-mini', name: 'My model', contextWindow: 123_000 })
    if (explicit) expect(model.capabilities).toEqual([])
    else expect(model.capabilities).toContain('function-call')
  })

  it('chooses in server order, preserves a usable default, and replaces or clears a revoked default', async () => {
    const preferences = application.get('PreferenceService')
    const sync = (ids: string[]) =>
      applyPersonalModelSnapshot(
        {
          ...snapshot,
          providers: [{ ...assignment, models: ids.map((id) => ({ id, endpointTypes: ['openai-responses'] })) }]
        },
        identity
      )

    await sync(['z-first', 'a-second'])
    expect(preferences.get('chat.default_model_id')).toBe('xuelang::z-first')

    await preferences.set('chat.default_model_id', 'xuelang::a-second')
    await sync(['z-first', 'a-second'])
    expect(preferences.get('chat.default_model_id')).toBe('xuelang::a-second')

    await sync(['z-first'])
    expect(preferences.get('chat.default_model_id')).toBe('xuelang::z-first')

    await applyPersonalModelSnapshot({ ...snapshot, providers: [] }, identity)
    expect(preferences.get('chat.default_model_id')).toBeNull()
  })

  it('keeps a usable default from another provider when Cowork returns no models', async () => {
    db.db
      .insert(userProviderTable)
      .values({ providerId: 'openai', name: 'OpenAI', orderKey: generateOrderKeyBetween(null, null), isEnabled: true })
      .run()
    modelService.create([{ dto: { providerId: 'openai', modelId: 'gpt-4o', endpointTypes: ['openai-responses'] } }])
    const preferences = application.get('PreferenceService')
    await preferences.set('chat.default_model_id', 'openai::gpt-4o')

    await applyPersonalModelSnapshot({ ...snapshot, providers: [] }, identity)
    expect(preferences.get('chat.default_model_id')).toBe('openai::gpt-4o')
  })

  it('rejects different model permissions before updating the existing configuration', async () => {
    const other = { ...assignment, id: '43', models: [] }
    await expect(applyPersonalModelSnapshot({ ...snapshot, providers: [assignment, other] }, identity)).rejects.toThrow(
      'different model permissions'
    )
    expect(providerService.getApiKeys('xuelang', { enabled: true }).map(({ id }) => id)).toEqual(['local'])
  })
})
