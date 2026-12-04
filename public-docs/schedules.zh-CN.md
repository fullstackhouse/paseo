---
title: 定时任务
description: 按 cron 计划运行新的 Agent，或用 heartbeat 唤醒已有的 Agent。
nav: 概览
---

# 定时任务 {#schedules}

定时任务按 cron 节奏为你启动一个新的 Agent：在这个时间，在这个仓库里，用这些 Agent 设置运行这段提示词。

Paseo 还有 **heartbeat**。heartbeat 会定期向一个已有的 Agent 发送提示词，让它重新评估并继续同一段对话。

两者使用同一个 cron 引擎，但在产品中是分开的：

- **定时任务**每次运行都会创建一个新的 Agent。你可以查看、暂停、恢复、运行一次、更新或删除它们。
- **heartbeat** 针对一个已有的 Agent，刻意保持轻量：通过 MCP 创建或删除；在 CLI 中还可以只更新它们的 cron 周期。

cron 是标准的节奏表示。CLI 接受 `5m` 或 `1h` 这样的简单预设，但会把它们编译成 cron，而不是另存一种间隔类型。

两者都按你设定的节奏运行。如果想由外部事件（比如一条评论或一次提及）启动 Agent，请参见 [Hub](/docs/hub)。

## 用途 {#what-its-for}

- **全新的周期性任务**：为每日分拣、报告或维护启动一个干净的 Agent。
- **heartbeat**：让当前 Agent 定期重新评估状态并继续推进。
- **盯构建**：让一个 Agent 持续检查 CI、EAS、Docker 或发布构建，直到通过。
- **每日分拣**：每天早上扫描 issue、PR 和失败的检查。
- **维护巡检**：更新依赖、审核文档或清理过期分支。

## 创建方式 {#ways-to-create-one}

- **在应用中**：打开定时任务视图，设置 Agent、cron 节奏、仓库和提示词来创建。这是创建和管理定时任务的主要方式。
- **[在聊天中](/docs/schedules-chat)**：在聊天中告诉 Agent，它会为你创建定时任务。
- **[通过 CLI](/docs/schedules-cli)**：`paseo schedule create`，适用于无界面的机器和脚本。
- **[通过 MCP](/docs/mcp)**：Agent 以编程方式创建和管理定时任务。

## 保留运行工作区 {#keep-run-workspaces}

新建 Agent 的定时任务每次运行都会创建一个工作区。**Archive on finish** 默认开启：运行结束时，Paseo 会归档该工作区及其 Agent。使用 worktree 隔离时，最后一个使用该 worktree 的活跃工作区被归档后，归档还会删除这个 worktree。

**Archive on finish** 开启时，运行的工作区不会出现在侧边栏中。只有当运行需要你时它才会出现：Agent 等待权限确认、运行失败、插件标记了它（例如留下了未处理的 asks），或者你给它的 Agent 发了消息。定时任务视图始终列出所有运行。

要保留运行结果，在应用的定时任务视图中打开该定时任务，关闭 **Archive on finish** 并保存。Paseo 会让每次运行的工作区和 Agent 保持活跃，直到你手动归档；在创建 Agent 之前就失败的运行仍会被清理。该选项同样适用于 **Project directory** 隔离；归档该工作区不会删除项目目录。

存储的选项是 `target.config.archiveOnFinish`，一个布尔值，省略时默认为 `true`。在 CLI 中，给 `paseo schedule create` 或 `paseo schedule update` 传入 `--no-archive-on-finish`；通过 MCP，给 `create_schedule` 或 `update_schedule` 传入 `archiveOnFinish: false`。heartbeat 使用已有的 Agent，没有这个选项。

## 错过的运行 {#missed-runs}

定时任务只在主机的 daemon 正在运行、且主机处于唤醒状态时执行。

- 晚了 5 分钟以内的运行仍会执行，所以 daemon 因更新而重启不会错过任何运行。
- 晚了更久的运行算作错过。定时任务会跳到下一次运行时间，并把错过的运行列在 **Needs you** 中，标为 **Missed**，提供 **Run now** 和 **Skip**。连续错过的多次运行只占一条。
- 列出这一条大约 30 秒后，主机会发送一条通知：如果你在最近几分钟内用过某个 Paseo 应用，就在那里显示，否则推送到你的手机。点按通知会打开 **Schedules**。如果你已经处理过，就不会发送通知。
- 你运行或跳过它时，或者定时任务的下一次运行开始时，这一条就会消失。如果下一次运行在 5 分钟以内，则不会生成这一条。
- 错过的运行不计入 `maxRuns`。
