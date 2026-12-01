import { createHash } from 'node:crypto'
import path from 'node:path'

import { net, session, type Session } from 'electron'

let dataSpace: { root: string; initialSessionRoot: string | undefined } | undefined

export function selectDataSpaceSessions(root: string, previousSessionRoot?: string): void {
  dataSpace = { root, initialSessionRoot: dataSpace ? dataSpace.initialSessionRoot : previousSessionRoot }
}

/** Return an explicit session only when the space differs from Electron's startup space. */
export function getScopedDataSpaceSession(
  partition = '',
  options?: Electron.FromPartitionOptions
): Session | undefined {
  if (!dataSpace || dataSpace.root === dataSpace.initialSessionRoot) return undefined
  if (!partition) return session.fromPath(dataSpace.root, options)

  if (partition.startsWith('persist:')) {
    const name = partition.slice('persist:'.length)
    if (!/^[a-z\d_-]+(?:[.:][a-z\d_-]+)*$/.test(name)) throw new Error('Unsupported data-space partition')
    // Electron escapes colons in legacy partition directories, including miniapp:<id>.
    return session.fromPath(path.join(dataSpace.root, 'Partitions', name.replaceAll(':', '%3A')), options)
  }

  const space = createHash('sha256').update(dataSpace.root).digest('hex')
  return session.fromPartition(`data-space-${space}:${partition}`, options)
}

export function getDataSpaceSession(partition = '', options?: Electron.FromPartitionOptions): Session {
  return (
    getScopedDataSpaceSession(partition, options) ??
    (partition
      ? options
        ? session.fromPartition(partition, options)
        : session.fromPartition(partition)
      : session.defaultSession)
  )
}

export const fetchFromDataSpace: typeof net.fetch = (...args) => {
  const scopedSession = getScopedDataSpaceSession()
  return scopedSession ? scopedSession.fetch(...args) : net.fetch(...args)
}
