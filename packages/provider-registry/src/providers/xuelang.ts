import { defineProvider } from './types'

const XUELANG_GATEWAY_BASE_URL = 'https://api.xuelanglm.com/v1'

export default defineProvider({
  id: 'xuelang',
  name: '雪浪工匠',
  availableInEditions: ['global', 'cn'],
  defaultChatEndpoint: 'openai-chat-completions',
  endpointConfigs: {
    'anthropic-messages': {
      adapterFamily: 'meacowork',
      baseUrl: XUELANG_GATEWAY_BASE_URL
    },
    'google-generate-content': {
      adapterFamily: 'meacowork',
      baseUrl: XUELANG_GATEWAY_BASE_URL
    },
    'openai-responses': {
      adapterFamily: 'meacowork',
      baseUrl: XUELANG_GATEWAY_BASE_URL
    },
    'openai-chat-completions': {
      adapterFamily: 'meacowork',
      baseUrl: XUELANG_GATEWAY_BASE_URL,
      reasoningFormat: { type: 'openai-chat' }
    }
  },
  metadata: {
    website: {
      official: 'https://api.xuelanglm.com/'
    }
  },
  overrides: [
    {
      apiModelId: 'MEM-27B',
      modelId: 'qwen3-8-27b',
      name: 'MEM 27B',
      limits: { maxInputTokens: 1_000_000 }
    },
    {
      apiModelId: 'Qwen3.8-27B',
      modelId: 'qwen3-8-27b',
      name: 'Qwen3.8 27B'
    },
    {
      apiModelId: 'chemindustry',
      modelId: 'chemindustry',
      name: '化工大模型'
    }
  ]
})
