import { createHash } from 'node:crypto'
import path from 'node:path'

import { session, type Session } from 'electron'

// eslint-disable-next-line barrel/closed -- session 工具也被 profiles 启动流程使用，避免循环加载。
import { getProfileLaunchContext } from '@main/core/profiles/ProfileRuntimeContext'

export function getBusinessSession(): Session {
  const context = getProfileLaunchContext()
  return context?.mode === 'business'
    ? session.fromPath(path.join(context.profileRoot, 'sessionData'))
    : session.defaultSession
}

/** Resolve account-scoped guest storage using the existing profile partition directories. */
export function getProfilePartitionSession(partition: string): Session {
  return getScopedProfilePartitionSession(partition) ?? session.fromPartition(partition)
}

export function getScopedProfilePartitionSession(partition: string): Session | undefined {
  const context = getProfileLaunchContext()
  if (context?.mode !== 'business') return undefined

  if (partition.startsWith('persist:')) {
    const name = partition.slice('persist:'.length)
    if (!/^[a-z\d_-]+(?:[.:][a-z\d_-]+)*$/.test(name)) throw new Error('Invalid profile partition')
    return session.fromPath(
      path.join(context.profileRoot, 'defaultSessionData', 'Partitions', name.replaceAll(':', '%3A'))
    )
  }

  const digest = createHash('sha256').update(context.profileRoot).digest('hex')
  return session.fromPartition(`enterprise-profile-${digest}:${partition}`)
}
