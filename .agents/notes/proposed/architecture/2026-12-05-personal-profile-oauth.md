# Agent Note: Require OAuth sign-in in the single-window personal workspace

Status: proposed

English | [中文](2026-12-05-personal-profile-oauth.zh.md)

## Problem

[Live profile switching](2026-11-30-personal-profile-live-switch.md) uses desktop password sign-in. [Persistent-window switching](2026-12-02-personal-profile-persistent-window.md) replaces the main window renderer through a child view. Personal edition requires browser OAuth and continuous use of one native main window. Existing installations can hold local data without an account owner.

## Proposal

Use one native BrowserWindow with a fixed app renderer session. Before authorization, mount only the MEA Cowork sign-in surface. Login opens the system browser using OAuth authorization code with PKCE. The waiting surface offers copy link, restart, and cancel. Expired sign-in returns to this surface with an explanation. The desktop surface omits legal links. The web authorization surface displays the current account and allows switching accounts. Canceling, restarting, or switching invalidates the previous attempt. Web authorization uses the registered personal-edition client and one default enterprise. Resolve the authenticated account and server identity before opening its workspace. Request only the required profile and model configuration scopes.

Keep account business data and renderer-private content under the account identity. Account-private renderer state includes input history, recent search entries, restored tabs, workspace selections, and integration credentials. Device-wide appearance preferences can share the app renderer session. Bind embedded browser, embedded pages, and mini apps to persistent account-owned web partitions. Close those pages and revoke the old renderer's access during a switch. Retain account data and partitions across logout and application restart.

Keep OAuth credentials in protected main-process storage. Serialize refresh and replace the credential pair together. A successful refresh preserves the work surface. Definitive expiration or rejection returns to sign-in and closes old account access. Transport failures surface at the operation that needs the server. Manual logout asks for confirmation, allows cancellation without disturbing active work, and stops active generation and uploads before leaving. Complete local logout immediately after teardown even when server revocation is unavailable.

After authentication and before opening a new account workspace, offer local migration when the account has no user-created content and the installed legacy source has yet to be claimed. Skipping allows entry and the offer recurs while the eligibility conditions hold. Provide manual import in settings. Defaults and model sync do not count as user-created content. Copy from the installed local directory through staging and validate before activating the result. Keep the source intact and record the target account after success. Migrate business data, files, settings, credentials stored in the source, and compatible account-owned browser data. Preserve external file references. A recoverable migration failure offers retry or entry without migration. An incompatible website session requires that website to sign in again.

## Alternatives considered

The child-view shell lets the entire Chromium session move between spaces. A fixed app renderer session with account-owned storage keeps the normal BrowserWindow delivery path and separates embedded web sessions. Automatically claiming old data for the first authenticated account gives the user no opportunity to confirm its destination.

## Acceptance criteria

- AC1 — Startup, login, logout, expiration, and repeated account changes use the same native main window ID and a single app renderer surface. Signed-out users cannot use workspace data or guest mode (verification: Electron)
- AC2 — Browser sign-in shows waiting, copy, restart, and cancel. Canceled or replaced attempts cannot open a workspace. Switching browser accounts opens the authenticated account's workspace (verification: Electron)
- AC3 — Refresh is serialized. Successful refresh keeps the workspace open, definitive expiration returns to sign-in, and network failure preserves local workspace access. Offline logout returns to sign-in (verification: Electron)
- AC4 — A and B are isolated across business records, private renderer storage, and embedded websites. A's valid website login and local data survive logout and restart (verification: Electron)
- AC5 — Active work continues after canceling logout. After confirmation, generation and uploads stop before the old account loses access and sign-in becomes available (verification: Electron)
- AC6 — Eligible users see local import before starting work. Skipping leaves the offer eligible only while no user content exists and the source is unclaimed. Retrying is safe and successful import claims the source once (verification: Electron)
- AC7 — OAuth profile and model configuration work with the registered default enterprise and live membership checks. Windows, macOS, and Linux packaged sign-in round trips complete using a registered redirect (verification: packaged artifact)

Implementation maintainers own Electron verification. Release verifiers own packaged OAuth round trips.

## Risks

A fixed app renderer session makes account-scoped browser storage and sender teardown explicit responsibilities. Token rotation makes a refresh whose response was lost unsafe to repeat blindly. Legacy browser and encrypted storage formats can limit which credentials remain usable after import.

This Spec partially supersedes the authentication and renderer structure in the two linked profile-switching notes. It retains continuous window visibility and isolated account access.
