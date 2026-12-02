import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { Arch } from 'electron-builder'
import { afterEach, describe, expect, it, vi } from 'vitest'

import afterPack, { installComputerUseRuntime } from '../packaging/after-pack'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function fixture(platform = 'darwin', arch = 'arm64') {
  const root = mkdtempSync(path.join(tmpdir(), 'cherry-runtime-packaging-'))
  roots.push(root)
  const sdk = path.join(root, 'node_modules/@cherrystudio/computer-use')
  const native = path.join(sdk, `node_modules/@cherrystudio/computer-use-${platform}-${arch}`)
  const name =
    platform === 'darwin'
      ? 'Cherry Computer Use.app'
      : platform === 'win32'
        ? 'open-computer-use.exe'
        : 'open-computer-use'
  const executable = platform === 'darwin' ? path.join(name, 'Contents/MacOS/OpenComputerUse') : name
  mkdirSync(path.join(sdk, 'dist'), { recursive: true })
  writeFileSync(path.join(sdk, 'package.json'), JSON.stringify({ version: '0.1.4', main: 'dist/index.js' }))
  writeFileSync(path.join(sdk, 'dist/index.js'), '')
  mkdirSync(path.dirname(path.join(native, 'runtime', executable)), { recursive: true })
  writeFileSync(path.join(native, 'package.json'), JSON.stringify({ version: '0.1.4' }))
  writeFileSync(path.join(native, 'runtime', executable), `${platform}-${arch}`)
  chmodSync(path.join(native, 'runtime', executable), 0o755)
  if (platform === 'linux') {
    const helper = path.join(native, 'runtime/open-computer-use-wayland')
    writeFileSync(helper, `wayland-${arch}`)
    chmodSync(helper, 0o755)
  }
  writeFileSync(path.join(native, 'LICENSE'), 'runtime license')
  writeFileSync(path.join(native, 'THIRD_PARTY_NOTICES.md'), 'runtime notices')
  if (platform === 'darwin') {
    writeFileSync(
      path.join(native, 'runtime', name, 'Contents/Info.plist'),
      '<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.example.computer-use</string>' +
        '<key>CFBundleName</key><string>Cherry Computer Use</string></dict></plist>'
    )
  }
  const resources = path.join(root, 'output', 'resources')
  const context = {
    arch: arch === 'arm64' ? Arch.arm64 : Arch.x64,
    electronPlatformName: platform,
    appOutDir: path.join(root, 'output'),
    packager: {
      projectDir: root,
      platform: { name: platform === 'darwin' ? 'mac' : platform === 'win32' ? 'windows' : 'linux' },
      getResourcesDir: () => resources
    }
  }
  const buildMacRuntime = vi.fn(
    (_arch: string, _sdkVersion: string, install: (runtime: string, notices: string) => void) =>
      install(path.join(native, 'runtime'), native)
  )
  return { root, native, executable, resources, context, buildMacRuntime }
}

describe('packaged Computer Use runtime', () => {
  it.each([
    ['darwin', 'arm64'],
    ['darwin', 'x64'],
    ['win32', 'arm64'],
    ['win32', 'x64'],
    ['linux', 'arm64'],
    ['linux', 'x64']
  ])('installs %s %s outside ASAR without a development checkout', (platform, arch) => {
    const { root, resources, context, buildMacRuntime } = fixture(platform, arch)
    installComputerUseRuntime(context, buildMacRuntime)
    const runtime = path.join(resources, 'computer-use')
    const executable =
      platform === 'darwin'
        ? 'MEA Cowork Computer Use.app/Contents/MacOS/OpenComputerUse'
        : platform === 'win32'
          ? 'open-computer-use.exe'
          : 'open-computer-use'
    expect(readFileSync(path.join(runtime, executable), 'utf8')).toBe(`${platform}-${arch}`)
    expect(readFileSync(path.join(runtime, 'LICENSE'), 'utf8')).toBe('runtime license')
    expect(readFileSync(path.join(runtime, 'THIRD_PARTY_NOTICES.md'), 'utf8')).toBe('runtime notices')
    if (platform === 'linux') {
      const helper = path.join(runtime, 'open-computer-use-wayland')
      expect(readFileSync(helper, 'utf8')).toBe(`wayland-${arch}`)
      if (process.platform !== 'win32') expect(statSync(helper).mode & 0o111).toBe(0o111)
    }
    if (platform === 'darwin') {
      expect(buildMacRuntime).toHaveBeenCalledExactlyOnceWith(arch, '0.1.4', expect.any(Function))
      const info = readFileSync(path.join(runtime, 'MEA Cowork Computer Use.app/Contents/Info.plist'), 'utf8')
      expect(info).toMatch(/<key>CFBundleIdentifier<\/key>\s*<string>com.example.computer-use<\/string>/)
      expect(info).toMatch(/<key>CFBundleDisplayName<\/key>\s*<string>MEA Cowork Computer Use<\/string>/)
      expect(info).toMatch(/<key>CFBundleName<\/key>\s*<string>MEA Cowork Computer Use<\/string>/)
      expect(existsSync(path.join(runtime, 'Cherry Computer Use.app'))).toBe(false)
    } else {
      expect(buildMacRuntime).not.toHaveBeenCalled()
    }
    expect(existsSync(path.join(root, '.context'))).toBe(false)
  })

  it('runs the installation in the production afterPack hook', async () => {
    const { resources, context } = fixture('win32')
    await afterPack(context)
    expect(existsSync(path.join(resources, 'computer-use/open-computer-use.exe'))).toBe(true)
  })

  it('rejects a platform package from a different SDK version', () => {
    const { native, context } = fixture('win32')
    writeFileSync(path.join(native, 'package.json'), JSON.stringify({ version: '0.1.0' }))
    expect(() => installComputerUseRuntime(context)).toThrow(/must match SDK version 0.1.4/)
  })

  it('fails the build when the helper executable is missing', () => {
    const { native, executable, context, buildMacRuntime } = fixture()
    rmSync(path.join(native, 'runtime', executable))
    expect(() => installComputerUseRuntime(context, buildMacRuntime)).toThrow(/OpenComputerUse/)
  })

  it.each(['arm64', 'x64'])('rejects a Linux %s runtime without its Wayland helper', (arch) => {
    const { native, context } = fixture('linux', arch)
    rmSync(path.join(native, 'runtime/open-computer-use-wayland'))
    expect(() => installComputerUseRuntime(context)).toThrow(/open-computer-use-wayland/)
  })

  it('does not substitute the host architecture for a missing target package', () => {
    const { root, resources } = fixture('win32', 'arm64')
    const hook = path.resolve(import.meta.dirname, '../packaging/after-pack.js')
    const script = `require(${JSON.stringify(hook)}).installComputerUseRuntime({
      arch: ${Arch.x64}, electronPlatformName: 'win32', appOutDir: '',
      packager: { projectDir: ${JSON.stringify(root)}, getResourcesDir: () => ${JSON.stringify(resources)} }
    })`
    expect(() =>
      execFileSync(process.execPath, ['-e', script], { stdio: 'pipe', env: { ...process.env, NODE_PATH: '' } })
    ).toThrow(/computer-use-win32-x64/)
  })
})
