const { Arch } = require('electron-builder')
const fs = require('fs')
const { createRequire } = require('node:module')
const path = require('path')

const { readProjectBuildMetadata, replacePackagedBetterSqlite3 } = require('../linux-native/compat')
const { withMacComputerUseRuntime } = require('./build-mac-computer-use')

function installComputerUseRuntime(context, buildMacRuntime = withMacComputerUseRuntime) {
  const platform = context.electronPlatformName
  const arch = context.arch === Arch.arm64 ? 'arm64' : context.arch === Arch.x64 ? 'x64' : null
  if (!['darwin', 'win32', 'linux'].includes(platform) || !arch) {
    throw new Error(`Unsupported Computer Use packaging target: ${platform}-${context.arch}`)
  }
  const projectRequire = createRequire(path.join(context.packager.projectDir, 'package.json'))
  const sdkEntry = projectRequire.resolve('@cherrystudio/computer-use')
  const sdkRoot = path.dirname(path.dirname(sdkEntry))
  const sdkVersion = JSON.parse(fs.readFileSync(path.join(sdkRoot, 'package.json'), 'utf8')).version
  if (platform === 'darwin') {
    buildMacRuntime(arch, sdkVersion, (runtimeRoot, noticesRoot) =>
      copyComputerUseRuntime(context, runtimeRoot, noticesRoot)
    )
    return
  }
  const packageName = `@cherrystudio/computer-use-${platform}-${arch}`
  const manifestPath = createRequire(sdkEntry).resolve(`${packageName}/package.json`)
  const nativeRoot = path.dirname(manifestPath)
  if (JSON.parse(fs.readFileSync(manifestPath, 'utf8')).version !== sdkVersion) {
    throw new Error(`${packageName} must match SDK version ${sdkVersion}`)
  }
  copyComputerUseRuntime(context, path.join(nativeRoot, 'runtime'), nativeRoot)
}

function copyComputerUseRuntime(context, runtimeRoot, noticesRoot) {
  const platform = context.electronPlatformName
  const name =
    platform === 'darwin'
      ? 'Cherry Computer Use.app'
      : platform === 'win32'
        ? 'open-computer-use.exe'
        : 'open-computer-use'
  const source = path.join(runtimeRoot, name)
  const executable = platform === 'darwin' ? path.join(source, 'Contents/MacOS/OpenComputerUse') : source
  const executables =
    platform === 'linux' ? [executable, path.join(runtimeRoot, 'open-computer-use-wayland')] : [executable]
  for (const file of executables) {
    fs.accessSync(file, platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK)
    if (!fs.statSync(file).isFile()) throw new Error(`Computer Use runtime is not a file: ${file}`)
  }

  const destination = path.join(context.packager.getResourcesDir(context.appOutDir), 'computer-use')
  fs.mkdirSync(destination, { recursive: true })
  const macBundle = platform === 'darwin'
  const packagedBundle = path.join(destination, 'MEA Cowork Computer Use.app')
  fs.cpSync(macBundle ? source : runtimeRoot, macBundle ? packagedBundle : destination, {
    recursive: true,
    verbatimSymlinks: true
  })
  if (macBundle) {
    // Update the copied bundle before electron-builder signs the nested helpers.
    const plist = createRequire(require.resolve('@electron/osx-sign'))('plist')
    const infoPath = path.join(packagedBundle, 'Contents', 'Info.plist')
    const info = plist.parse(fs.readFileSync(infoPath, 'utf8'))
    info.CFBundleDisplayName = 'MEA Cowork Computer Use'
    info.CFBundleName = 'MEA Cowork Computer Use'
    fs.writeFileSync(infoPath, plist.build(info))
  }
  for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    fs.copyFileSync(path.join(noticesRoot, file), path.join(destination, file))
  }
}
exports.installComputerUseRuntime = installComputerUseRuntime

exports.default = async function (context) {
  installComputerUseRuntime(context)
  const platform = context.packager.platform.name
  if (platform === 'windows') {
    fs.rmSync(path.join(context.appOutDir, 'LICENSE.electron.txt'), { force: true })
    fs.rmSync(path.join(context.appOutDir, 'LICENSES.chromium.html'), { force: true })
  } else if (platform === 'linux') {
    const arch = context.arch === Arch.arm64 ? 'arm64' : context.arch === Arch.x64 ? 'x64' : null
    if (!arch) throw new Error(`Unsupported Linux packaging architecture: ${context.arch}`)

    const projectRoot = path.join(__dirname, '../..')
    const { destination, manifest } = replacePackagedBetterSqlite3({
      projectRoot,
      appOutDir: context.appOutDir,
      arch,
      metadata: readProjectBuildMetadata(projectRoot)
    })
    process.stdout.write(
      `Installed GLIBC-compatible better-sqlite3 for linux-${arch} at ${destination} ` +
        `(ABI ${manifest.electronAbi}, ${JSON.stringify(manifest.requirements)})\n`
    )
  }
}
