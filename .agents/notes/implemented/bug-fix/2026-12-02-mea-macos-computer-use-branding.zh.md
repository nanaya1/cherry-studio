# Agent Note: 从固定源码构建 MEA Cowork macOS 电脑操作组件

Status: implemented

[English](2026-12-02-mea-macos-computer-use-branding.md) | 中文

## 问题

修改 macOS 打包组件的文件名和 Info.plist 后，预编译组件的权限提示仍含有旧品牌。

## 决策

macOS 打包钩子从 MEA fork 的固定提交构建组件，并在编译前核对提交和 SDK 版本。组件保留其 Bundle ID，随主应用签名。原生构建子进程只接收 Git 和 Swift 所需的环境变量。

## 考虑过的方案

- 仅修改 Info.plist 无法更新编译进二进制的提示。
- 替换整套 SDK 分发包会让这次 macOS 品牌修改额外涉及 Windows 和 Linux 的构建与测试。

## 影响

macOS 打包需要访问公开 fork，并使用 Swift 6.2 或更新版本。获取源码、核对版本或构建失败时，打包会停止。Windows 和 Linux 继续使用与 SDK 版本匹配的 npm 原生包。

## 验证

- Regression — 打包钩子从固定提交构建了 arm64 和 x86_64 组件，显示名和 SDK 版本符合预期。arm64 release 组件经本地签名后完成了 SDK 握手。
- Regression — macOS 安装测试包中的 fork 组件在授权后点击了计算器的数字 8，并截取了计算器窗口。
