# Agent Note: Scope model selection to the enterprise session

Status: proposed

English | [中文](2026-11-30-enterprise-session-model.zh.md)

## Problem

Changing the model in an Agent conversation updates the shared Agent default. Other conversations and scheduled tasks can pick up that change.

## Decision

Port CherryHQ/cherry-studio#20826 to `meacowork-enterprise-java`. Add a nullable `agent_session.model` foreign key through the enterprise branch's SQLite migration chain. Interactive turns capture the session override or fall back to the Agent default. Headless turns use the Agent default. Keep the existing enterprise model binding and authorization contract.

## Alternatives considered

- Cherry-pick the upstream commit. The enterprise branch has diverged in its migrations and runtime, so adapt the relevant changes to its current interfaces.
- Store the model in renderer state. This would lose the selection on restart and leave other entry points without a common persisted value.

## Verification

The implementation owner records results for each criterion before release.

- AC1: Two sessions under one Agent can use different models. Verify the model actually used on the next turn and after restart. Scheduled runs continue to use the Agent default.
- AC2: Upgrade a populated database from a released enterprise build. Verify automatic migration, preserved history, and continued use of the Agent default by existing sessions.
- AC3: Fork a session and verify it inherits the override. Delete the selected model and verify the session returns to the default.
- AC4: Run the released old build against a copy of the upgraded database. Verify startup, reading messages written by the new build, and writing a new message. Record whether direct rollback is supported or requires a pre-upgrade backup.
- AC5: Verify enterprise model binding preserves the user's default and existing authorization rules.
