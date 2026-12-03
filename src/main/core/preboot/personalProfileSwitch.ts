import type { PersonalProfile } from './personalProfileLocation'

interface ProfileSwitchDependencies {
  confirmSwitch(): Promise<boolean>
  stopCurrentProfile(): Promise<{ clean: boolean }>
  commitSelection(target: PersonalProfile): void
  activateProfile(profile: PersonalProfile, commit: () => void): Promise<void>
  recoverSource(error: unknown): Promise<'recovered' | 'relaunching'>
}

type ProfileSwitchResult = 'updated' | 'cancelled' | 'busy' | 'recovered' | 'relaunching'

// MEA:personal-profile-startup Only commit after the previous runtime has stopped.
export class PersonalProfileSwitch {
  private switching = false

  constructor(private readonly dependencies: ProfileSwitchDependencies) {}

  async switchTo(target: PersonalProfile): Promise<ProfileSwitchResult> {
    if (this.switching) return 'busy'
    this.switching = true
    try {
      if (!(await this.dependencies.confirmSwitch())) return 'cancelled'

      const stopped = await this.dependencies.stopCurrentProfile()
      if (!stopped.clean) throw new Error('Current profile did not stop cleanly')

      try {
        await this.dependencies.activateProfile(target, () => this.dependencies.commitSelection(target))
        return 'updated'
      } catch (error) {
        return await this.dependencies.recoverSource(error)
      }
    } finally {
      this.switching = false
    }
  }
}
