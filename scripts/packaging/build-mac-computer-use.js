const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const repository = 'https://github.com/nanaya1/cherry-computer-use.git'
const revision = 'b275ce0ae850ea04a35f2157e55ddcc190387e65'

function withMacComputerUseRuntime(arch, sdkVersion, install) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mea-computer-use-'))
  // Do not pass release credentials to the separately maintained native build.
  const env = Object.fromEntries(
    ['PATH', 'HOME', 'TMPDIR', 'DEVELOPER_DIR', 'SDKROOT']
      .filter((name) => process.env[name] !== undefined)
      .map((name) => [name, process.env[name]])
  )
  Object.assign(env, {
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    OPEN_COMPUTER_USE_CODESIGN_MODE: 'none'
  })
  const run = (file, args) => execFileSync(file, args, { cwd: directory, env, stdio: ['ignore', 'pipe', 'inherit'] })
  try {
    run('git', ['init', '--quiet'])
    run('git', ['fetch', '--no-tags', '--depth=1', repository, revision])
    const fetchedRevision = run('git', ['rev-parse', 'FETCH_HEAD']).toString().trim()
    if (fetchedRevision !== revision) throw new Error(`Computer Use source revision mismatch: ${fetchedRevision}`)
    run('git', ['checkout', '--quiet', '--detach', revision])

    const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'packages/sdk/package.json'), 'utf8'))
    if (manifest.version !== sdkVersion) {
      throw new Error(`Pinned macOS Computer Use source is ${manifest.version}; expected SDK version ${sdkVersion}`)
    }

    run('./scripts/build-open-computer-use-app.sh', [
      '--configuration',
      'release',
      '--arch',
      arch === 'arm64' ? 'arm64' : 'x86_64'
    ])
    install(path.join(directory, 'dist'), directory)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

exports.withMacComputerUseRuntime = withMacComputerUseRuntime
