---
name: tl
description: 一键打开或刷新当前对话的「协作时间线」右侧大屏与聊天区实时进度卡（输入 /tl 或说打开时间线时触发）。
---

# 一键唤起协作时间线（`/tl`）

当用户输入 `/tl` 或明确要求打开、查看当前对话的协作时间线时，**先在同一条回复输出 1 句简短中文播报正文**（例如：“已为你唤起本对话的协作时间线与实时进度卡。”），**再立即仅并行调用以下两个工具**（无论当前处于方案态还是执行态均应立即响应，无需向用户反问确认；**严禁空正文裸调 `show_timeline_card`**，且**严禁同批夹带其他工具**）：

1. `mcp_agy-timeline_timeline_open_timeline`
   - 参数：`{"conversationId": "<当前对话 ID>", "reason": "user_request"}`
2. `mcp_agy-timeline_timeline_show_timeline_card`
   - 参数：`{"conversationId": "<当前对话 ID>", "reason": "user_request"}`

> 注意：请传入系统上下文提供的当前对话 `Conversation ID`。拿到工具返回后，用 **1 句简短中文收尾并立即结束本轮（不要再继续调用任何工具）**，确保聊天区进度卡稳定外露在折叠条之外；不要重复刷屏或输出旧版 `sidecar://` 链接。
