import type { WebContents } from 'electron'

// Initial startup also has preboot windows outside WindowManager.
let registeredSenders: WeakSet<WebContents> | null | undefined

export function beginDataSpaceSenders(): void {
  registeredSenders = new WeakSet()
}

export function closeDataSpaceSenders(): void {
  if (registeredSenders !== undefined) registeredSenders = null
}

export function registerDataSpaceSender(sender: WebContents): void {
  registeredSenders?.add(sender)
}

export function isDataSpaceSender(sender: WebContents): boolean {
  return registeredSenders === undefined || registeredSenders?.has(sender) === true
}
