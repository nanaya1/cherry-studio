# Agent Note: Industrial video on MEA Cowork 2.2.3

Status: proposed

English | [中文](2026-12-01-industrial-video-2-2-3.zh.md)

## Problem

The industrial-video branch creates an Agent for every video task. It was developed before 2.2.3 introduced per-session model selection, and its database migration shares a sequence number with a 2.2.3 migration.

## Proposal

Port the app's industrial-video workflow onto the 2.2.3 data and runtime interfaces. The desktop process reuses one dedicated industrial-video Agent for new tasks, and every newly submitted video task gets its own session, model selection, draft, and system workspace. Older tasks keep their existing Agent bindings. The standalone industrial-video MCP scripts are outside this port.

Use the 2.2.3 session model field. Keep video tools and production context scoped to industrial-video sessions. Preserve session ownership of production records, workbench state, and remote jobs. Generate an appended database migration on the 2.2.3 chain. Recover the feature marker for older video sessions from their existing Agent marker if the 2.2.3 table rebuild drops the old column.

## Alternatives considered

- Reuse the general Assistant. Its Agent-level configuration and memory would then span ordinary conversations and industrial work. A dedicated Agent keeps these scopes separate.
- Reassign older tasks. Preserving their original bindings avoids changes to their Agent-level configuration and stored context.

## Acceptance criteria

- AC1 — New video tasks created concurrently or after restart resolve to the same dedicated Agent and receive different sessions and workspaces. (verification: unit — desktop session owner)
- AC2 — Changing one task's model or draft leaves another task's selection and draft intact. (verification: renderer — industrial-video composer owner)
- AC3 — The 2.2.3 migration preserves existing session rows, model overrides, and task relations, and an older video session with its original Agent binding remains reopenable. (verification: unit — desktop data owner)
- AC4 — The video entry point supports task creation, storyboard review, production, and result recovery. Video tools are unavailable in regular conversations. (verification: Electron — industrial-video integration owner)

## Risks

Shared Agent configuration and memory are visible to sessions that use them. Task-specific inputs, model overrides, and production policy belong to the session or active turn. Changes to production tools and window integration require verification in a desktop instance with the 2.2.3 runtime.
