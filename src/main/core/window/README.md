# WindowManager

Lifecycle-managed service for creating, tracking, and reusing application windows. Provides three lifecycle modes (default / singleton / pooled), inter-service events, IPC broadcast, and elastic pool reuse.

The data-space activation path selects a Chromium session root before recreating windows. Windows and WebViews, including local mini apps, use explicit sessions for a new space. Returning to the startup space reuses Electron’s original sessions for those paths. Proxy configuration, media serving, provider requests and browser data cleanup follow the active session.

**For the full guide, see [docs/dev/references/window-manager/](../../../../docs/dev/references/window-manager/).**

Quick jumps:

- [Overview](../../../../docs/dev/references/window-manager/window-manager-overview.md) — architecture, lifecycle modes, event timing
- [Usage Guide](../../../../docs/dev/references/window-manager/window-manager-usage.md) — quick start, domain-service integration, consumer-vs-internal API layers
- [Warmup Mechanics](../../../../docs/dev/references/window-manager/window-manager-warmup-mechanics.md) — shared warmup state machine (pooled two-axis + singleton variant), GC, warmup, suspend/resume
- [Platform Configuration](../../../../docs/dev/references/window-manager/window-manager-platform.md) — `platformOverrides` + `quirks`
- [API Reference](../../../../docs/dev/references/window-manager/window-manager-api-reference.md) — full method reference
- [Migration Guide](../../../../docs/dev/references/window-manager/window-manager-migration-guide.md) — converting direct `BrowserWindow` usage
