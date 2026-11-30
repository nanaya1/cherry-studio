import { ENABLE_CHERRY_OFFICIAL_SERVICES } from './constants'

const domains = ['cherry-ai.com', 'cherryai.com', 'cherryai.com.cn', 'cherryin.ai', 'cherryin.dev', 'cherryin.net']
const repositoryHosts = [
  'github.com',
  'api.github.com',
  'raw.githubusercontent.com',
  'gitcode.com',
  'api.gitcode.com',
  'raw.gitcode.com'
]

export function isBlockedCherryServiceUrl(value: string): boolean {
  if (ENABLE_CHERRY_OFFICIAL_SERVICES) return false
  const url = URL.parse(value)
  if (!url) return false
  const host = url.hostname.replace(/\.$/, '')
  if (domains.some((domain) => host === domain || host.endsWith(`.${domain}`))) return true
  if (!repositoryHosts.includes(host)) return false
  if (host === 'api.github.com') return /^\/repos\/cherryhq(?:\/|$)/i.test(url.pathname)
  if (host === 'api.gitcode.com') return /^\/api\/v5\/repos\/cherryhq(?:\/|$)/i.test(url.pathname)
  return /^\/cherryhq(?:\/|$)/i.test(url.pathname)
}
