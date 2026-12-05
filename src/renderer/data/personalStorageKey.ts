// MEA:personal-profile-startup The shared main session namespaces account-owned storage.
const query = new URLSearchParams(globalThis.location?.search)
const candidate = query.get('personalScope')
const scope = candidate && /^mea-account-[a-f0-9]{64}$/.test(candidate) ? candidate : undefined

export function personalStorageKey(key: string): string {
  return scope ? `${scope}:${key}` : key
}

if (scope && query.get('personalImport') === '1') {
  try {
    const migratedKey = personalStorageKey('legacy-storage-imported')
    if (!localStorage.getItem(migratedKey)) {
      for (const key of ['cs_cache_persist', 'modelscope_token', 'bailian_token']) {
        const value = localStorage.getItem(key)
        const target = personalStorageKey(key)
        if (value !== null && localStorage.getItem(target) === null) localStorage.setItem(target, value)
      }
      localStorage.setItem(migratedKey, '1')
    }
  } catch {
    // Local storage may be unavailable. The original data remains in place.
  }
}
