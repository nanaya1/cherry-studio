import { describe, expect, it } from 'vitest'

import { isAutomationSkillAvailable } from '../automationSkills'

describe('automation skill capability routing', () => {
  it.each(['meacowork', 'cherry'])(
    'gates %s automation skills without removing unrelated or user-owned skills',
    (brand) => {
      const skills = [
        { source: 'builtin', folderName: `${brand}-browser` },
        { source: 'builtin', folderName: `${brand}-computer` },
        { source: 'builtin', folderName: `${brand}-tool-guide` },
        { source: 'local', folderName: `${brand}-computer` }
      ] as const
      const available = skills.filter((skill) => isAutomationSkillAvailable(skill, { browser: true, computer: false }))
      expect(available).toEqual([skills[0], skills[2], skills[3]])
      expect(skills.filter((skill) => isAutomationSkillAvailable(skill, { browser: false, computer: true }))).toEqual([
        skills[1],
        skills[2],
        skills[3]
      ])
      expect(skills.filter((skill) => isAutomationSkillAvailable(skill, { browser: false, computer: false }))).toEqual([
        skills[2],
        skills[3]
      ])
    }
  )
})
