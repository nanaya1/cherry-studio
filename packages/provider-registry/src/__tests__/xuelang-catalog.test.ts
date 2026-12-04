import { describe, expect, it } from 'vitest'

import models from '../../data/models.json'
import providerModels from '../../data/provider-models.json'
import { PROVIDERS } from '../providers'
import { lookupRegistryModel } from '../registry-utils'
import { ModelListSchema } from '../schemas/model'
import { ProviderModelListSchema } from '../schemas/provider-models'

// 雪浪工匠 rides the MEA Cowork gateway stack (adapterFamily `meacowork`,
// aliased onto the cherryin runtime in aiCore): same four endpoints, different
// host. These tests pin that contract so a future edit cannot silently demote
// xuelang back to a plain openai-compatible provider.
describe('xuelang provider registry entry', () => {
  const provider = PROVIDERS.find((p) => p.id === 'xuelang')
  if (!provider) throw new Error('Missing provider: xuelang')

  it('serves the same four gateway endpoints as cherryin', () => {
    expect(Object.keys(provider.endpointConfigs ?? {}).sort()).toEqual(
      ['anthropic-messages', 'google-generate-content', 'openai-chat-completions', 'openai-responses'].sort()
    )
  })

  it.each(['anthropic-messages', 'google-generate-content', 'openai-responses', 'openai-chat-completions'] as const)(
    'routes %s through the meacowork adapterFamily',
    (endpoint) => {
      expect(provider.endpointConfigs?.[endpoint]?.adapterFamily).toBe('meacowork')
    }
  )

  it('points every endpoint at the xuelang gateway host', () => {
    for (const config of Object.values(provider.endpointConfigs ?? {})) {
      expect(config.baseUrl).toBe('https://api.xuelanglm.com/v1')
    }
  })

  it('defaults chat to openai-chat-completions with the openai-chat reasoning format', () => {
    expect(provider.defaultChatEndpoint).toBe('openai-chat-completions')
    expect(provider.endpointConfigs?.['openai-chat-completions']?.reasoningFormat?.type).toBe('openai-chat')
  })

  it('maps MEM-27B to Qwen metadata in both source and generated catalogs', () => {
    expect(provider.overrides).toContainEqual(
      expect.objectContaining({ apiModelId: 'MEM-27B', modelId: 'qwen3-8-27b', name: 'MEM 27B' })
    )
    const resolved = lookupRegistryModel(
      ModelListSchema.parse(models).models,
      ProviderModelListSchema.parse(providerModels).overrides,
      'xuelang',
      'MEM-27B'
    )
    expect(resolved.registryOverride).toMatchObject({ apiModelId: 'MEM-27B', modelId: 'qwen3-8-27b' })
    expect(resolved.presetModel).toMatchObject({
      id: 'qwen3-8-27b',
      capabilities: expect.arrayContaining(['function-call', 'reasoning']),
      inputModalities: ['text', 'image', 'video'],
      contextWindow: 1_000_000,
      maxOutputTokens: 131_072
    })
  })

  it('keeps serving the configured models in both editions', () => {
    expect(provider.availableInEditions).toEqual(['global', 'cn'])
    expect(provider.overrides?.map((o) => o.apiModelId)).toEqual(['MEM-27B', 'Qwen3.8-27B', 'chemindustry'])
  })
})
