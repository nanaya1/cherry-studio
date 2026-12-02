import type { InstalledSkill } from '@shared/data/api/schemas/skills'

import { normalizeFolderKey } from './skillPaths'

/** Bundled skills whose tools only exist inside MEA Cowork; never project them to ~/.agents/skills. */
export const RUNTIME_ONLY_BUILTIN_SKILLS = ['meacowork-browser', 'meacowork-computer', 'meacowork-tool-guide'] as const

const RUNTIME_ONLY = new Set<string>([
  ...RUNTIME_ONLY_BUILTIN_SKILLS,
  'cherry-browser',
  'cherry-computer',
  'cherry-tool-guide'
])

/** Only trusted builtins with an exact case-insensitive folder name are withheld from external export. */
export function isSkillExternallyExportable(skill: Pick<InstalledSkill, 'source' | 'folderName'>): boolean {
  if (skill.source !== 'builtin') return true
  return !RUNTIME_ONLY.has(normalizeFolderKey(skill.folderName))
}
