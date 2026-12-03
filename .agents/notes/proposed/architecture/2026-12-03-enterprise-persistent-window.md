# Agent Note: Reuse the window between enterprise sign-in and workspace

Status: proposed

English | [中文](2026-12-03-enterprise-persistent-window.zh.md)

## Problem

Enterprise sign-in uses a separate window. First sign-in and a change of identity can restart the process, interrupting the transition.

## Decision

Reuse the Electron main process and BrowserWindow on meacowork-enterprise-java. Keep the enterprise sign-in page, authentication, credentials, Profile storage, and recovery flow. Mount the destination page on each transition and tear down the previous account runtime under the existing rules.

## Alternatives considered

- Keep the separate sign-in window. This preserves the existing handoff and still replaces the window on each transition.
- Port the personal account flow. That would replace enterprise sign-in and introduce a guest space outside the agreed scope.

## Verification

The implementation owner records results from Electron.

- AC1: When cold startup requires sign-in, the first sign-in and A → sign-out → B → sign-out → A retain the main-process PID, BrowserWindow ID, bounds, and maximized state.
- AC2: Old renderer IPC, late callbacks, and work results cannot reach the new account. Each account continues to use its existing Profile.
- AC3: A failed transition follows the existing recovery flow, including restart when required.
- AC4: Existing sign-in entry points, deep links, and second-instance requests follow the enterprise branch's existing rules.
