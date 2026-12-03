import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import type { IpcMainInvokeEvent } from 'electron'
import { expect, it } from 'vitest'

import { beginDataSpaceSenders, closeDataSpaceSenders, registerDataSpaceSender } from '../dataSpaceSenders'
import { validateSender } from '../validateSender'

it('rejects old and unmanaged app windows after a data-space activation', () => {
  const appRoot = resolve('app.asar')
  const url = pathToFileURL(join(appRoot, 'out', 'renderer', 'index.html')).href
  const request = (type = 'window') =>
    ({ sender: { getType: () => type }, senderFrame: { parent: null, url } }) as unknown as IpcMainInvokeEvent

  const bootWindow = request()
  expect(validateSender(bootWindow, appRoot)).toBe(true)

  beginDataSpaceSenders()
  const accountWindow = request()
  const unmanagedWindow = request()
  const webview = request('webview')
  registerDataSpaceSender(accountWindow.sender)
  registerDataSpaceSender(webview.sender)

  expect(validateSender(accountWindow, appRoot)).toBe(true)
  expect(validateSender(bootWindow, appRoot)).toBe(false)
  expect(validateSender(unmanagedWindow, appRoot)).toBe(false)
  expect(validateSender(webview, appRoot)).toBe(false)

  closeDataSpaceSenders()
  const closingWindow = request()
  registerDataSpaceSender(closingWindow.sender)
  expect(validateSender(accountWindow, appRoot)).toBe(false)
  expect(validateSender(closingWindow, appRoot)).toBe(false)

  beginDataSpaceSenders()
  const guestWindow = request()
  registerDataSpaceSender(guestWindow.sender)
  expect(validateSender(guestWindow, appRoot)).toBe(true)
  expect(validateSender(accountWindow, appRoot)).toBe(false)
  expect(validateSender(closingWindow, appRoot)).toBe(false)
})
