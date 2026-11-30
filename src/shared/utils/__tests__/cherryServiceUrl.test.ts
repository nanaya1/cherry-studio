import { describe, expect, it } from 'vitest'

import { isBlockedCherryServiceUrl } from '../cherryServiceUrl'

describe('MEA Cowork Cherry service URL policy', () => {
  it.each([
    'https://releases.cherry-ai.com/latest-cn.yml',
    'https://cherryai.com.cn/download',
    'https://cloud.cherryai.com/',
    'https://skills.cherryin.ai/',
    'https://open.cherryin.dev/',
    'https://open.cherryin.net/',
    'https://api.github.com/repos/CherryHQ/cherry-studio-app/releases/latest',
    'https://raw.gitcode.com/CherryHQ/cherry-studio/raw/main/catalog.json'
  ])('blocks %s', (url) => {
    expect(isBlockedCherryServiceUrl(url)).toBe(true)
  })

  it.each([
    'https://api.xuelanglm.com/',
    'https://github.com/nanaya1/cherry-studio',
    'https://cherry-ai.com.example.com/'
  ])('allows %s', (url) => {
    expect(isBlockedCherryServiceUrl(url)).toBe(false)
  })
})
