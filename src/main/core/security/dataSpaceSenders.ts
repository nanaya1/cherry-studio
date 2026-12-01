import type { WebContents } from 'electron'

// Initial startup also has preboot windows outside WindowManager.
let registeredSenders: WeakSet<WebContents> | null | undefined
let acceptingSenders = true
const inFlightRequests = new Set<Promise<void>>()

export function beginDataSpaceSenders(accepting = true): () => void {
  const nextSenders = new WeakSet<WebContents>()
  registeredSenders = nextSenders
  acceptingSenders = accepting
  return () => {
    if (registeredSenders === nextSenders) acceptingSenders = true
  }
}

export function closeDataSpaceSenders(): void {
  if (registeredSenders !== undefined) registeredSenders = null
}

export function suspendDataSpaceSenders(): () => void {
  const previous = registeredSenders
  const wasAccepting = acceptingSenders
  acceptingSenders = false
  return () => {
    if (registeredSenders === previous) acceptingSenders = wasAccepting
  }
}

export function trackDataSpaceRequest<T>(request: () => T): T {
  const { promise, resolve } = Promise.withResolvers<void>()
  inFlightRequests.add(promise)
  const complete = () => {
    inFlightRequests.delete(promise)
    resolve()
  }
  try {
    const result = request()
    void Promise.resolve(result).then(complete, complete)
    return result
  } catch (error) {
    complete()
    throw error
  }
}

export async function drainDataSpaceRequests(timeoutMs: number): Promise<boolean> {
  if (inFlightRequests.size === 0) return true

  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs)
    })
    return await Promise.race([Promise.all(inFlightRequests).then(() => true), timeout])
  } finally {
    clearTimeout(timer)
  }
}

export function registerDataSpaceSender(sender: WebContents): void {
  registeredSenders?.add(sender)
}

export function isDataSpaceSender(sender: WebContents | undefined): boolean {
  return (
    acceptingSenders &&
    (registeredSenders === undefined || (sender !== undefined && registeredSenders?.has(sender) === true))
  )
}
