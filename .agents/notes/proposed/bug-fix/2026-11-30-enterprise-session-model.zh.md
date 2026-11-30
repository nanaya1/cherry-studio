# Agent Note: 企业版按会话保存模型选择

Status: proposed

[English](2026-11-30-enterprise-session-model.md) | 中文

## Problem

在 Agent 对话里切换模型会修改共享的 Agent 默认模型，其他会话和定时任务也可能使用新模型。

## Decision

将 CherryHQ/cherry-studio#20826 移植到 `meacowork-enterprise-java`。沿企业分支的 SQLite 迁移链新增可空的 `agent_session.model` 外键。交互轮次捕获会话模型，未设置时使用 Agent 默认模型。后台轮次使用 Agent 默认模型。沿用企业模型绑定和授权契约。

## Alternatives considered

- 直接 cherry-pick 上游提交。企业分支的迁移和运行时已经分叉，因此按目标分支当前接口适配相关改动。
- 保存在渲染进程状态里。重启会丢失选择，其他入口也没有统一的持久化来源。

## Verification

实现负责人在发布前记录各项验收结果。

- AC1：同一 Agent 的两个会话可分别选模型，验证下一轮实际使用的模型及重启后的行为。定时任务继续使用 Agent 默认模型。
- AC2：用已发布企业版的带数据数据库验证自动升级，确认历史保留，已有会话继续使用 Agent 默认模型。
- AC3：验证分叉继承会话模型，删除所选模型后回退到默认模型。
- AC4：用已发布的旧版打开升级后的数据库副本，验证启动、读取新版写入的消息和写入新消息。记录是否支持直接回退，或需要恢复升级前的备份。
- AC5：验证企业模型绑定保留用户默认模型和既有授权规则。
