# Agent Note: Build the MEA Cowork macOS Computer Use helper from pinned source

Status: implemented

English | [中文](2026-12-02-mea-macos-computer-use-branding.zh.md)

## Problem

Changing the packaged macOS bundle name and Info.plist leaves the old brand in the precompiled helper's permission messages.

## Decision

The macOS packaging hook rebuilds the helper from a fixed commit in the MEA fork. It verifies the fetched commit and the SDK version before the build. The helper retains its bundle identifier and is signed with the host app. The native build subprocess receives only the environment it needs for Git and Swift.

## Alternatives considered

- Updating only Info.plist leaves the compiled messages unchanged.
- Replacing the entire SDK distribution would require rebuilding and testing Windows and Linux for a macOS branding change.

## Consequences

macOS packaging needs access to the public fork and Swift 6.2 or newer. A fetch, version check, or build failure stops packaging. Windows and Linux continue to use their version-matched npm runtime packages.

## Verification

- Regression — the packaging hook built arm64 and x86_64 from the pinned commit with the expected display name and SDK version. The arm64 release helper completed an SDK handshake after local signing.
- Regression — the installed fork build clicked the Calculator's 8 button and captured its window on macOS after authorization.
