# Agent Note: 切换个人数据空间时保持主窗口可见

Status: proposed

[English](2026-12-02-personal-profile-persistent-window.md) | 中文

## 问题

[个人账号切换](2026-11-30-personal-profile-live-switch.md)保留主进程。关闭旧数据空间时，窗口管理器会销毁原生主窗口，随后才打开新窗口。 [窗口管理器](../../../../src/main/core/window/WindowManager.ts)

## 方案

主进程持有原生主窗口及窗口内的加载界面。加载界面无法访问账号数据。每个空间创建独立的 WebContentsView，绑定该空间的 Electron 会话、WebView 和 IPC 发送方。确认切换后显示加载界面，并撤销原空间访问权限。目标初始化完成且空间选择提交后，显示目标视图并交还焦点。目标启动失败时，沿用现有恢复流程，在同一窗口恢复原空间。其他窗口沿用现有生命周期。退出应用时释放主窗口及其视图。

## 备选方案

重载原视图会保留原会话。单独的加载窗口会产生可见的交接。

## 验收标准

- AC1 — 登录、退出及反复切换时，主进程 PID 和原生窗口 ID 保持一致。普通和最大化窗口的录屏均显示窗口持续可见，加载状态出现在原窗口内 (verification: packaged artifact)
- AC2 — 各空间的存储和 WebView 保持隔离，旧视图的请求被拒绝，切换后键盘焦点及快捷键可用 (verification: Electron)
- AC3 — 目标启动失败时在同一窗口恢复原空间及数据。恢复失败时仍可重试或重启 (verification: Electron)
- AC4 — 取消切换后运行中的任务继续。确认切换后先中止旧任务，再允许访问目标。退出应用时关闭窗口及其视图 (verification: Electron)

实现维护者负责 Electron 验证。发布验证者负责 macOS 和 Windows 打包验证。

## 风险

原生窗口操作仍由窗口外壳处理。通过主窗口 webContents 访问数据的调用需要改用当前视图。重载原内容会保留原会话。使用独立过渡窗口会产生可见的窗口交接。
