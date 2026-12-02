# Agent Note: Keep the main window visible during personal profile switches

Status: proposed

English | [中文](2026-12-02-personal-profile-persistent-window.zh.md)

## Problem

[Personal profile switching](2026-11-30-personal-profile-live-switch.md) retains the main process, but data-space teardown destroys the native main window before the next one opens. [Window manager](../../../../src/main/core/window/WindowManager.ts)

## Proposal

The process owns the native main window and its loading surface. The loading surface has no access to account data. Each space owns a fresh WebContentsView with its own Electron session, WebViews, and IPC sender registration. On confirmation, display loading and revoke source access. After target initialization and selection commit, show the target view and transfer focus. On target failure, restore the source in the same window using the existing recovery flow. Other windows retain their existing lifecycle. On application quit, dispose the main window and its views.

## Alternatives considered

Reloading the old view retains its session. A separate loading window introduces a visible handoff.

## Acceptance criteria

- AC1 — Login, logout and repeated switching preserve the PID and native window ID. Screen recordings show continuous visibility and in-window loading in normal and maximized windows (verification: packaged artifact)
- AC2 — Per-space storage and WebViews remain isolated, stale senders are rejected, and keyboard focus and shortcuts work after switching (verification: Electron)
- AC3 — Target failure restores the source and its data in the same window. Recovery failure retains retry and restart (verification: Electron)
- AC4 — Canceling preserves active work. Confirming interrupts old work before target access opens. Quitting closes the shell and its views (verification: Electron)

Implementation maintainers own Electron checks. Release verifiers own macOS and Windows package checks.

## Risks

Native window actions belong to the shell. Data-bound calls made through the main window's webContents must move to the active view. Reloading existing content would retain its session. A separate transition window would produce a visible handoff.
