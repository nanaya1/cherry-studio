const { app, BrowserWindow, protocol, session } = require('electron')
const { mkdirSync } = require('node:fs')
const { isAbsolute, join, parse } = require('node:path')
const root = process.env.MEA_PACKAGED_FIXTURE_ROOT
const [mode, space] = process.argv.slice(1)
const spaces = ['guest', 'A', 'B']
if (!root || !isAbsolute(root) || parse(root).root === root) {
  throw new Error('Set MEA_PACKAGED_FIXTURE_ROOT to an absolute, dedicated test directory')
}
if (mode === 'seed' || mode === 'control' ? !spaces.includes(space) : mode !== 'verify') {
  throw new Error('Use seed <guest|A|B>, control <guest|A|B>, or verify')
}
const location = (label) => (label === 'guest' ? join(root, 'data') : join(root, 'data', 'PersonalProfiles', label))
const base = mode === 'seed' || mode === 'control' ? location(space) : location('guest')
mkdirSync(base, { recursive: true })
app.setPath('userData', base)
app.setPath('sessionData', base)
protocol.registerSchemesAsPrivileged([
  { scheme: 'fixture', privileges: { standard: true, secure: true, supportFetchAPI: true } }
])
app.on('window-all-closed', () => {})
const origin = 'fixture://storage'
const cookieUrl = 'https://fixture.invalid'

async function loadWebview(host, guestSession) {
  const contents = host.webContents
  if (mode === 'verify') {
    contents.on('will-attach-webview', (_, preferences) => {
      preferences.session = guestSession
    })
  }
  await host.loadURL('data:text/html,<body></body>')
  const attached = new Promise((resolve, reject) => {
    contents.once('did-attach-webview', (_, guest) => {
      if (guest.session !== guestSession) {
        reject(new Error(`WebView selected the wrong storage path: ${guest.session.storagePath}`))
        return
      }
      guest.once('did-finish-load', () => resolve(guest))
      guest.once('did-fail-load', (_, code, reason) => reject(new Error(`WebView load failed: ${code} ${reason}`)))
    })
  })
  const insert = contents.executeJavaScript(`(() => {
    const view = document.createElement('webview')
    view.partition = 'persist:webview'
    view.src = ${JSON.stringify(origin)}
    document.body.append(view)
  })()`)
  const [guest] = await Promise.all([attached, insert])
  return guest
}

async function check(s, label, seed, hostSession) {
  s.protocol.handle(
    'fixture',
    () => new Response('<title>fixture</title>', { headers: { 'content-type': 'text/html' } })
  )
  const w = new BrowserWindow({
    show: false,
    webPreferences: { session: hostSession ?? s, webviewTag: Boolean(hostSession) }
  })
  try {
    const contents = hostSession ? await loadWebview(w, s) : w.webContents
    if (!hostSession) await w.loadURL(origin)
    if (seed)
      await s.cookies.set({ url: cookieUrl, name: 'space', value: label, expirationDate: Date.now() / 1000 + 86400 })
    const persisted = await contents.executeJavaScript(`(async () => {
      const db = await new Promise((resolve,reject) => {
        const r = indexedDB.open('fixture',1)
        r.onupgradeneeded = () => r.result.createObjectStore('data')
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
      })
      if (${seed}) {
        localStorage.setItem('space',${JSON.stringify(label)})
        await new Promise((resolve,reject) => {
          const tx = db.transaction('data','readwrite')
          tx.objectStore('data').put(${JSON.stringify(label)},'space')
          tx.oncomplete = resolve
          tx.onerror = () => reject(tx.error)
        })
      }
      const value = await new Promise((resolve,reject) => {
        const r = db.transaction('data').objectStore('data').get('space')
        r.onsuccess = () => resolve(r.result ?? null)
        r.onerror = () => reject(r.error)
      })
      db.close()
      return [localStorage.getItem('space'),value]
    })()`)
    const [cookie] = await s.cookies.get({ url: cookieUrl, name: 'space' })
    await s.cookies.flushStore()
    s.flushStorageData()
    console.log(
      JSON.stringify({
        mode,
        pid: process.pid,
        type: contents.getType(),
        path: s.storagePath,
        expected: label,
        cookie: cookie?.value ?? null,
        localStorage: persisted[0],
        indexedDB: persisted[1]
      })
    )
    return [cookie?.value, ...persisted].every((v) => v === label)
  } finally {
    w.destroy()
    s.protocol.unhandle('fixture')
  }
}
app
  .whenReady()
  .then(async () => {
    if (!app.isPackaged) throw new Error('expected packaged Electron')
    console.log(
      JSON.stringify({ mode, pid: process.pid, packaged: app.isPackaged, electron: process.versions.electron })
    )
    let ok = true
    if (mode === 'seed' || mode === 'control') {
      const main = session.defaultSession
      ok = (await check(main, space, mode === 'seed')) && ok
      ok = (await check(session.fromPartition('persist:webview'), space + '-webview', mode === 'seed', main)) && ok
    } else
      for (const label of ['guest', 'A', 'guest', 'B', 'guest']) {
        const directory = location(label)
        const main = session.fromPath(directory)
        const webview = session.fromPath(join(directory, 'Partitions', 'webview'))
        ok = (await check(main, label, false)) && ok
        ok = (await check(webview, label + '-webview', false, main)) && ok
      }
    app.exit(ok ? 0 : 1)
  })
  .catch((e) => {
    console.error(e)
    app.exit(2)
  })

setTimeout(() => {
  console.error('Timed out awaiting storage probe completion')
  app.exit(2)
}, 30_000).unref()
