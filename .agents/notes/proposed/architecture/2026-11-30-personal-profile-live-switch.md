# Agent Note: Switch personal data spaces without restarting Electron

Status: proposed

English | [中文](2026-11-30-personal-profile-live-switch.zh.md)

## Problem

Preboot locks the base root and selects either the guest root or the account's `PersonalProfiles/<hash>` directory, keyed by server instance and user IDs. Both Electron `userData` and `sessionData` point at that space. The frozen path registry is built once. The password login and sign-out handler confirms the switch, stops and destroys the runtime, persists the new selection and relaunches. Sign-out currently removes the old credential before writing the selection. Model sync keeps its in-flight promise and status at module scope. [Startup](../../../../src/main/main.ts) · [Path registry](../../../../src/main/core/paths/pathRegistry.ts) · [Account runtime](../../../../src/main/enterprise/personalAccountRuntime.ts) · [Application shutdown](../../../../src/main/core/application/Application.ts)

The isolation contract covers Chromium storage, integrations and logs as well as app data. Default and named Electron sessions are used by app windows, the browser, mini apps, media, proxy and cleanup. A renderer reload leaves those bindings and main-process state in place. Backup, reset, restore and relocation also rely on distinguishing the base root from the selected space. [Main window sessions](../../../../src/main/services/MainWindowService.ts) · [Browser sessions](../../../../src/main/features/browser/BrowserSessionService.ts) · [Customization contract](../../../../.mea/customizations.yml)

## Proposal

### Resource ownership

| Lifetime | Resources |
| --- | --- |
| Process | Fixed Electron paths, base root, single-instance lock, readiness, quit and privileged scheme registration, and a transition window with no data-space access. Keep existing root precedence. |
| Data space | Fresh frozen path snapshot, SQLite and DataApi, preferences and caches, files, knowledge data, log routing, credentials, model sync, integrations, windows, and Chromium storage. Use the existing profile identity and directories, including legacy guest integration paths. |
| Work | Streams, uploads, jobs, Agent sessions, backups, child processes and inbound requests belong to the runtime that started them. Each owner cancels or drains work, closes resources and acknowledges completion. |

Keep the Electron process, and rebuild space-owned services and windows on activation. Separate one-time bootstrap from data-space lifecycle. Bind typed and legacy IPC, callbacks and async results to a runtime generation and reject stale senders or results. Pause external intake and scheduled work during the switch. Create fresh renderer state and explicitly bind data-bearing windows and network consumers to per-space sessions. Audit module-scope state and resolved paths, including model sync, organization state and logs. Existing activity tracking can inform the prompt, but each task owner must supply cancellation and drain completion. [Service registry](../../../../src/main/core/application/serviceRegistry.ts) · [Activity tracking](../../../../src/main/core/application/RuntimeActivityService.ts)

### Switch and recovery

1. Serialize login and sign-out. Password login validates credentials and stages them securely. Same-space refresh updates credentials without switching. To switch accounts, first sign out to guest.
2. Show confirmation before interrupting any current activity. Canceling the prompt leaves work running. On confirmation, block new work, interrupt active generation and uploads, drain writes, close old windows and stop the source runtime.
3. Start the target with hidden windows, its own paths and sessions, and external intake paused. When required local services are ready, atomically write the durable selection, then publish the target and resume work. Run account model sync after activation. Network failure during sync is separately retryable.
4. If target startup or selection write fails, dispose of the target and rebuild the source from its retained selection and credentials. Stage credential changes before commit and finalize them idempotently. Keep source credentials through rollback. On committed sign-out, retire the old credential. The atomic selection is the commit marker. After interruption, startup opens the source before the marker changes or opens the target and finishes cleanup after it changes. [Selection persistence](../../../../src/main/core/preboot/personalProfileSelection.ts)
5. Treat shutdown timeouts as potentially live writers. Keep data entry points closed until teardown is proven complete. If safe automatic recovery fails, show retry and restart options in the process-owned window. Retry repeats the teardown check before opening a runtime.

The macOS ARM64 probe used a copy of the local MEA Cowork 2.2.3 bundle with a test entry point and Electron 45.2.2. With `sessionData` fixed at the base data root, `session.fromPath()` reopened the guest root and account directories in place. Both rounds, including a cold launch, read the expected Cookie, localStorage and IndexedDB values for the main and WebView sessions. The bundle has an ad hoc signature and its Cookie-encryption fuse is disabled. Distribution-signed builds still require verification. [Packaged storage probe](../../../../scripts/packaging/profile-storage-probe/main.cjs)

A follow-up macOS ARM64 packaged probe used an actual `<webview>` guest. The host supplied the per-space session in `will-attach-webview`, and the probe checked the attached guest session identity before reading storage. Both runs, including a cold launch, passed all ten native-window and guest checks each. The Windows report predates this guest-attachment check.

The Windows 11 x64 probe passed at commit `d7c2d9e82c` using the pinned Electron 45.2.2 runtime and a probe `app.asar`. All six seed and control processes succeeded. Both verification processes, PIDs 580 and 32980, passed all ten checks in the guest → A → guest → B → guest sequence. The dedicated package was unsigned with Cookie encryption disabled. The production build stopped at the speech helper because the machine lacked the ATL C++ tools. These results support retaining the existing Chromium layout for implementation. Signed product builds and full AC2 remain release checks.

A macOS Electron build of the application used the real password and sign-out IPC routes with a loopback fixture authentication server and an isolated user-data root. Guest → account → guest opened distinct windows under the same main PID. Renderer localStorage and an SQLite-backed preference remained distinct. A second run placed a directory at the target SQLite path, causing initialization to fail. The same main process reopened the guest space, retained its guest localStorage value and displayed the recovery notice. The harness accepted confirmation dialogs programmatically. Signed packaged builds, the Windows application flow and the remaining release criteria still need verification.

The Windows application acceptance run used commit `1f42aa0b85`, Windows 11 x64 build 22000 and unsigned Electron 45.2.2 loading the actual application build with a loopback authentication fixture. Guest → account → guest → account kept PID 5196 and isolated chats, attachments and preferences. A target SQLite open failure restored the guest window, selection and data and showed the recovery notice under PID 33176. Declining and then confirming the switch also passed under PID 9572. This covers AC1 for the tested sequence and the target-start failure case of AC4. The report did not exercise live generation or uploads. The normal build hit existing model test type errors, and the Windows product package could not be built without the Visual Studio C++ ATL component. Production-package verification remains open.

A follow-up macOS Electron run exercised AC3 through the real account-change IPC route, with a controlled provider stream and the real file-intake service. Declining the first prompt left the generation signal active and allowed the upload offset to advance from two bytes to four. Confirming the next prompt aborted and paused the generation without a completion result. The account space opened under the same PID (60857), could not find the guest upload and rejected a late write through the stopped guest service. The harness supplied both dialog responses programmatically. The model-test typing issue was corrected and the normal macOS build passed. Windows packaging still requires the ATL toolchain.

### First implementation layer

Extract a restartable data-space lifecycle while preserving the current startup and account entry points. Keep Electron signal, quit and window event registration once per process. Preserve the ordering in which windows save state before cache flush and SQLite closes on destroy. First verify that two successive activations in one process use distinct paths and that an unclean teardown prevents a second activation. Then bind IPC senders, background callbacks, model sync and organization state to their originating runtime before enabling the new account flow. [Window teardown](../../../../src/main/core/window/WindowManager.ts) · [Database teardown](../../../../src/main/data/db/DbService.ts)

### Delivery order

1. Validate explicit per-space sessions against existing default and named Chromium storage on packaged macOS and Windows. Cover cookies, localStorage, IndexedDB, permissions, proxy, protocols and cache maintenance. Inventory services and singletons that hold profile paths or handles. If existing stores require a layout transition, document a recoverable migration and verify old data before enabling switching.
2. Build and test the data-space lifecycle, IPC gating and rollback independently of the existing login entry. Inject errors at teardown, target startup, selection commit and credential finalization.
3. Connect password login and sign-out, update the customization and affected references, and enable both directions together after packaged verification. A future OAuth2 callback can pass a validated account session to the same coordinator.

## Alternatives considered

- Shared storage breaks the confirmed isolation contract.
- Updating Electron paths and reloading the UI leaves established session, database and async bindings in place.
- Relaunch simplifies lifecycle ownership and interrupts users on both transitions. Direct account-to-account switching adds a transition beyond this release.

## Acceptance criteria

- AC1 — Guest → account → guest keeps the same Electron main-process PID and opens usable windows. Changing account goes through guest mode (verification: Electron)
- AC2 — Existing guest and two account fixtures retain separate records, files, preferences, cookies, localStorage and IndexedDB across switches and a cold launch (verification: packaged artifact)
- AC3 — Canceling the prompt leaves work running. Confirming interrupts generation and uploads. Late old-runtime results cannot write into the target (verification: Electron)
- AC4 — Target startup or selection-write failure restores the source and its credential. Failed recovery or unclean teardown offers retry and restart without opening another data runtime (verification: Electron)
- AC5 — Interruptions on either side of commit reopen the correct space. Failed sign-out preserves the source credential and committed sign-out completes cleanup idempotently (verification: unit)
- AC6 — Concurrent requests permit one switch. Stale windows cannot access the target, and repeated switches do not accumulate global handlers (verification: Electron)
- AC7 — Reset, backup, restore and relocation still address the intended roots. Delayed model sync applies only to the originating account (verification: packaged artifact)

Implementation maintainers own unit and Electron verification. The release verifier owns packaged macOS and Windows verification.

## Risks

Chromium storage compatibility is the first implementation gate. A timed-out service may still hold a database or deliver an event. The last-window quit path must allow profile window replacement. Canceled work stays canceled on rollback. Target-local database schema upgrades may persist after a failed activation.
