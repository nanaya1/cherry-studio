# WindowManager

Lifecycle-managed service for creating, tracking, and reusing application windows. Provides three lifecycle modes (default / singleton / pooled), inter-service events, IPC broadcast, and elastic pool reuse.

Account switches retain the native main BrowserWindow and its default Chromium session. The old app document unloads before teardown, and the new document uses account-scoped renderer storage. WebViews, including local mini apps, open under the active account’s persistent sessions. Media and proxy configuration cover the main session and the active account sessions.

**For the full guide, see [docs/dev/references/window-manager/](../../../../docs/dev/references/window-manager/).**

Quick jumps:

- [Overview](../../../../docs/dev/references/window-manager/window-manager-overview.md) — architecture, lifecycle modes, event timing
- [Usage Guide](../../../../docs/dev/references/window-manager/window-manager-usage.md) — quick start, domain-service integration, consumer-vs-internal API layers
- [Warmup Mechanics](../../../../docs/dev/references/window-manager/window-manager-warmup-mechanics.md) — shared warmup state machine (pooled two-axis + singleton variant), GC, warmup, suspend/resume
- [Platform Configuration](../../../../docs/dev/references/window-manager/window-manager-platform.md) — `platformOverrides` + `quirks`
- [API Reference](../../../../docs/dev/references/window-manager/window-manager-api-reference.md) — full method reference
- [Migration Guide](../../../../docs/dev/references/window-manager/window-manager-migration-guide.md) — converting direct `BrowserWindow` usage
