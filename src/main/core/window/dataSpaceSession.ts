import { createHash } from 'node:crypto'
import path from 'node:path'

import { session, type Session } from 'electron'

let dataSpace: { root: string; initialSessionRoot: string | undefined } | undefined

export function selectDataSpaceSessions(root: string, previousSessionRoot?: string): void {
  dataSpace = { root, initialSessionRoot: dataSpace ? dataSpace.initialSessionRoot : previousSessionRoot }
}

/** Return an explicit session only when the space differs from Electron's startup space. */
export function getScopedDataSpaceSession(partition = ''): Session | undefined {
  if (!dataSpace || dataSpace.root === dataSpace.initialSessionRoot) return undefined
  if (!partition) return session.fromPath(dataSpace.root)

  if (partition.startsWith('persist:')) {
    const name = partition.slice('persist:'.length)
    if (!/^[a-z\d_-]+$/.test(name)) throw new Error('Unsupported data-space partition')
    return session.fromPath(path.join(dataSpace.root, 'Partitions', name))
  }

  const space = createHash('sha256').update(dataSpace.root).digest('hex')
  return session.fromPartition(`data-space-${space}:${partition}`)
}

export function getDataSpaceSession(partition = ''): Session {
  return getScopedDataSpaceSession(partition) ?? (partition ? session.fromPartition(partition) : session.defaultSession)
}
