import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

function findDefaultApp() {
  const dist = path.resolve('dist')
  const candidates = existsSync(dist)
    ? readdirSync(dist, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && /^mac(?:-(?:arm64|x64|universal))?$/.test(entry.name))
        .flatMap(({ name }) => {
          const directory = path.join(dist, name)
          return readdirSync(directory, { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && entry.name.endsWith('.app'))
            .map((entry) => path.join(directory, entry.name))
        })
        .sort()
    : []

  if (candidates.length === 0) {
    throw new Error('No macOS app found in dist/mac*. Run pnpm build:mac:arm64 or pnpm build:mac:x64 first.')
  }
  if (candidates.length > 1) {
    throw new Error(`Multiple macOS apps found. Pass the app path to select one:\n${candidates.join('\n')}`)
  }
  return candidates[0]
}

function buildPackage(appArg: string, outputArg: string) {
  const app = path.resolve(appArg)
  const output = path.resolve(outputArg)
  if (process.platform !== 'darwin' || path.extname(app) !== '.app' || path.extname(output) !== '.pkg') {
    throw new Error('Run on macOS with an input .app and an output .pkg.')
  }
  const plist = path.join(app, 'Contents', 'Info.plist')
  const bundleValue = (key: string) =>
    execFileSync('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist], { encoding: 'utf8' }).trim()
  const identifier = bundleValue('CFBundleIdentifier')
  const version = bundleValue('CFBundleVersion')
  const staging = mkdtempSync(path.join(tmpdir(), 'cowork-macos-deployment-'))
  try {
    const payload = path.join(staging, 'payload')
    const scripts = path.join(staging, 'scripts')
    const components = path.join(staging, 'components.plist')
    mkdirSync(payload)
    execFileSync('/usr/bin/ditto', [app, path.join(payload, path.basename(app))])
    cpSync(path.join(__dirname, '../build/macos-deployment'), scripts, { recursive: true })
    for (const script of ['preinstall', 'postinstall']) {
      chmodSync(path.join(scripts, script), 0o755)
    }
    execFileSync('/usr/bin/plutil', ['-convert', 'xml1', '-o', components, '--', '-'], {
      input: JSON.stringify([
        {
          RootRelativeBundlePath: path.basename(app),
          BundleIsRelocatable: false,
          BundleIsVersionChecked: true,
          BundleOverwriteAction: 'upgrade'
        }
      ])
    })
    const signingIdentity = process.env.COWORK_INSTALLER_SIGN_IDENTITY?.trim()
    execFileSync(
      '/usr/bin/pkgbuild',
      [
        '--root',
        payload,
        '--component-plist',
        components,
        '--install-location',
        '/Applications',
        '--scripts',
        scripts,
        '--identifier',
        `${identifier}.deployment`,
        '--version',
        version,
        ...(signingIdentity ? ['--sign', signingIdentity] : []),
        output
      ],
      { stdio: 'inherit' }
    )
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
}

try {
  const [app, output, extra] = process.argv.slice(2)
  if (extra) {
    throw new Error('Usage: pnpm build:mac:deployment [<Cowork.app> [<output.pkg>]]')
  }
  const input = app ?? findDefaultApp()
  const destination = output ?? path.join(path.dirname(input), `${path.basename(input, '.app')}.pkg`)
  buildPackage(input, destination)
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
