// 纯合成、完全脱敏的示例数据（用于交互原型直接展示，不含任何真实对话、隐私或密钥）
window.AGY_TIMELINE_MOCK = {
  conversations: [
    {
      id: "demo-dev-pipeline",
      title: "在线化学实验仿真组件重构与多路复审",
      updatedAt: "2026-12-10T14:28:00+08:00",
      model: "gemini-4-neon-xhigh",
      lanes: ["relay", "review", "offload", "subagent"],
      summary: {
        rounds: 4,
        branches: 9,
        totalCostCny: 0.45,
        totalCostUsd: 0.031,
        cacheRate: 84
      },
      lineage: [
        {
          id: "demo-prev-research",
          title: "实验仿真组件架构调研与技术选型",
          createdAt: "2026-12-10T10:15:00+08:00",
          relation: "upstream",
          handoffFile: "handoff_20261210_arch.md"
        },
        {
          id: "demo-dev-pipeline",
          title: "在线化学实验仿真组件重构与多路复审",
          createdAt: "2026-12-10T13:40:00+08:00",
          relation: "current"
        },
        {
          id: "demo-next-qa",
          title: "端到端回归验收与打包发布",
          createdAt: "2026-12-10T15:05:00+08:00",
          relation: "downstream",
          handoffFile: "handoff_20261210_qa.md"
        }
      ],
      nodes: [
        {
          id: "n1",
          kind: "user",
          stepIndex: 0,
          timestamp: "13:40:12",
          title: "用户发起任务",
          briefSummary: "先查清滴定动画为什么卡顿，再重做画布并找多模型复审。",
          content: "基于上一窗的选型方案，先排查旧版滴定动画卡顿的根因，再重构仿真画布与配平校验模块，并完成多模型交叉复审。"
        },
        {
          id: "n2",
          kind: "noise_group",
          stepIndex: 1,
          timestamp: "13:40:15",
          count: 5,
          summary: "已折叠 5 步本地只读探查（读目录、检索接口、查看配置文件）",
          items: [
            { tool: "batch_search", detail: "检索 src/simulation/*.ts 与 canvas 渲染调用点", durationMs: 140 },
            { tool: "read_file", detail: "读取 titration-engine.ts (L1-140)", durationMs: 12 },
            { tool: "read_file", detail: "读取 balancer-core.ts (L1-120)", durationMs: 9 },
            { tool: "ctx_execute", detail: "统计旧版动画帧耗时采样日志", durationMs: 185 },
            { tool: "read_file", detail: "读取 theme-tokens.css (L1-80)", durationMs: 8 }
          ]
        },
        {
          id: "n3",
          kind: "planner",
          stepIndex: 3,
          timestamp: "13:41:08",
          model: "gemini-4-neon-xhigh",
          inputTokens: 28400,
          cacheReadTokens: 21500,
          outputTokens: 640,
          mainConcurrentDuringBranches: true,
          title: "主控并行改写校验模块 & 派发三路外援",
          briefSummary: "主控自己并行改写配平校验，同步派三路外援排查、识图与核对题库。",
          conclusion: "主控未挂起等待，直接并行重做配平校验模块；同时派发 GPT-6.2-Astra 只读定位并发状态竞态，并通过 Gemini Offload Flex 解析手绘布局草图。",
          branches: [
            {
              id: "b1",
              lane: "relay",
              laneLabel: "GPT 外包编程",
              providerLabel: "GPT-6.2-Astra",
              modeTag: "diagnose · 只读排查",
              status: "ok",
              statusLabel: "已定位 2 处竞态",
              durationSec: 18.4,
              costText: "¥0.11",
              tokensText: "in 12.4k / out 1.1k",
              briefSummary: "查出画面卡顿的 2 处原因：每帧重复刷屏且通知太密。",
              instruction: "对 src/simulation/ 进行纯只读跨文件排查，定位滴定动画与状态订阅之间的重渲染死循环。",
              result: "1) titration-engine.ts:88 在 requestAnimationFrame 回调内同步触发 React setState；2) store.ts:42 缺少防抖合并导致每帧广播 4 次。",
              artifactPath: ""
            },
            {
              id: "b2",
              lane: "offload",
              laneLabel: "Gemini API 分流",
              providerLabel: "Gemini-4-Hydrogen",
              modeTag: "ocr · Flex 5折",
              status: "ok",
              statusLabel: "Flex 省 50%",
              durationSec: 11.2,
              costText: "$0.008 (省 $0.008)",
              tokensText: "in 2.6k / out 890",
              briefSummary: "读懂手绘草图，拆出主画布、曲线区和底栏的排版比例。",
              instruction: "识别合成手绘界面草图 mock_sketch.png，提取滴定管、锥形瓶与右侧数据面板的栅格比例。",
              result: "已输出结构化 Markdown 布局规范：主画布占 62% 宽，右侧实时 pH 曲线占 38%，底部控制栏固定 56px。",
              artifactPath: "scratch/layout_spec_synth.md"
            },
            {
              id: "b3",
              lane: "subagent",
              laneLabel: "内置并发子代理",
              providerLabel: "research · Flash",
              modeTag: "invoke_subagent",
              status: "ok",
              statusLabel: "完成",
              durationSec: 9.6,
              costText: "站内额度",
              tokensText: "只读沙箱",
              briefSummary: "核对完 32 组配平边界题，格式和守恒规则都覆盖齐全。",
              instruction: "核对化学方程式配平测试用例库中 32 组边界样本的期望输出格式。",
              result: "32 组用例全部覆盖离子守恒与可逆符号场景，建议保留 JSON Schema v2 校验字段。",
              artifactPath: ""
            }
          ]
        },
        {
          id: "n4",
          kind: "user",
          stepIndex: 6,
          timestamp: "13:42:30",
          title: "用户拍板开工",
          briefSummary: "拍板开工：按这套排版和修复思路重做界面与动画。",
          content: "开工。按这个布局和修复思路实现新版 Canvas 渲染和前端面板。"
        },
        {
          id: "n5",
          kind: "planner",
          stepIndex: 8,
          timestamp: "13:45:42",
          model: "gemini-4-hydrogen-tiered-high",
          inputTokens: 41200,
          cacheReadTokens: 35800,
          outputTokens: 1180,
          mainConcurrentDuringBranches: false,
          title: "主控调度 MiniMax-M4 搭界面 + 双路异构复审",
          briefSummary: "让 MiniMax 搭好新界面，经两轮复审修掉高清屏模糊后过关。",
          conclusion: "前端仿真面板交由 MiniMax-M4 完成交互样式；首轮复审 Astra 指出离屏 Canvas DPR 模糊问题，主控补修后二轮终审通过。",
          branches: [
            {
              id: "b4",
              lane: "relay",
              laneLabel: "GPT 外包编程",
              providerLabel: "MiniMax-M4",
              modeTag: "minimax · 前端交互",
              status: "ok",
              statusLabel: "3 文件已落盘",
              durationSec: 26.8,
              costText: "¥0.09",
              tokensText: "in 18.2k / out 3.4k",
              briefSummary: "做好双栏仿真界面和流速滑块，支持深浅主题自动切换。",
              instruction: "根据脱敏布局规范实现 TitrationCanvas.tsx 与 ControlDock.css，支持浅/深双主题平滑切换。",
              result: "已完成响应式双栏画布、滴定流速微调滑块与 CSS 变量双主题适配。",
              artifactPath: "src/components/TitrationCanvas.tsx"
            },
            {
              id: "b5",
              lane: "review",
              laneLabel: "异构代码复审",
              providerLabel: "GPT-6.2-Astra",
              modeTag: "auto-peer-review · 第1轮",
              status: "warn",
              statusLabel: "CHANGES_REQUESTED",
              durationSec: 15.1,
              costText: "¥0.12",
              tokensText: "in 15.8k / out 720",
              briefSummary: "发现高分屏下画面发虚，建议补充尺寸自适应适配。",
              instruction: "对 TitrationCanvas.tsx 与 store.ts 执行只读安全与性能复审。",
              result: "VERDICT: CHANGES_REQUESTED — 高分屏（devicePixelRatio > 1）下未按 DPR 缩放画布 backing store，刻度文字会发虚；建议补充 ResizeObserver 同步重算。",
              artifactPath: ""
            },
            {
              id: "b6",
              lane: "review",
              laneLabel: "异构代码复审",
              providerLabel: "GLM-5.4",
              modeTag: "auto-peer-review · 隐私自检",
              status: "blocked",
              statusLabel: "exit 3 · 隐私护栏拦截",
              durationSec: 0.4,
              costText: "¥0.00",
              tokensText: "本地预检拦截",
              briefSummary: "本地预检发现样本含模拟密钥，已自动拦截未往外发。",
              instruction: "尝试传入包含本地环境示例配置的目录执行复审。",
              result: "触发隐私/密钥硬拦截（exit 3）：检测到配置样本含测试占位密钥字段，已自动阻断外发并剥离敏感路径后重试。",
              artifactPath: ""
            },
            {
              id: "b7",
              lane: "review",
              laneLabel: "异构代码复审",
              providerLabel: "GPT-6.2-Astra",
              modeTag: "auto-peer-review · 第2轮",
              status: "ok",
              statusLabel: "APPROVE",
              durationSec: 12.7,
              costText: "¥0.10",
              tokensText: "in 14.1k / out 410",
              briefSummary: "复核完高清屏适配与帧率控制，确认没有残留隐患。",
              instruction: "复核补修 DPR 缩放与 ResizeObserver 后的最终代码 diff。",
              result: "VERDICT: APPROVE — 高分屏清晰度、动画帧率锁 60fps 与卸载清理逻辑均无隐患。",
              artifactPath: ""
            }
          ]
        },
        {
          id: "n6",
          kind: "noise_group",
          stepIndex: 12,
          timestamp: "13:46:10",
          count: 3,
          summary: "已折叠 3 步本地单测与构建校验（32/32 用例全部通过）",
          items: [
            { tool: "run_checks", detail: "npm run typecheck (0 errors)", durationMs: 2100 },
            { tool: "run_checks", detail: "vitest run balancer.test.ts (32 passed)", durationMs: 1450 },
            { tool: "edit_file", detail: "更新 CHANGELOG.md 记录改动摘要", durationMs: 15 }
          ]
        },
        {
          id: "n7",
          kind: "planner",
          stepIndex: 15,
          timestamp: "13:47:05",
          model: "gemini-4-hydrogen-tiered-high",
          inputTokens: 43900,
          cacheReadTokens: 39200,
          outputTokens: 520,
          mainConcurrentDuringBranches: false,
          title: "收尾交付 & 跨窗接力至 QA 验收窗",
          briefSummary: "代码与复审全部收口，补好导出声明并把接力棒交给验收窗。",
          conclusion: "核心重构与异构复审已全部收口，已通过 handoff.py 生成交接单并拉起下游 QA 验收窗口。",
          branches: [
            {
              id: "b7b",
              lane: "relay",
              laneLabel: "GPT 外包编程",
              providerLabel: "GPT-6.2-Sol",
              modeTag: "sol · 类型补丁",
              status: "ok",
              statusLabel: "完成 · 0 报错",
              durationSec: 7.4,
              costText: "¥0.03",
              tokensText: "in 4.6k / out 320",
              briefSummary: "补齐文件对外导出清单，整套工程检查零报错通过。",
              instruction: "补充导出类型声明并校验构建产物索引。",
              result: "已补齐 index.d.ts 导出声明，类型检查全部通过。",
              artifactPath: "src/index.d.ts"
            },
            {
              id: "b8",
              lane: "subagent",
              laneLabel: "内置并发与接力",
              providerLabel: "handoff.py",
              modeTag: "跨窗热切接力",
              status: "ok",
              statusLabel: "已创建下游窗口",
              durationSec: 1.8,
              costText: "本地零费用",
              tokensText: "lineage.json 已登记",
              briefSummary: "生成交接清单并拉起下游验收窗口，接力脉络已自动连上。",
              instruction: "将重构完成清单、测试报告路径与待验网页入口写入交接单并拉起新窗口。",
              result: "已生成下游窗口「端到端回归验收与打包发布」(demo-next-qa)，完整衔接 lineage 族谱。",
              artifactPath: "handoff_20261210_qa.md",
              targetConvId: "demo-next-qa",
              targetTitle: "端到端回归验收与打包发布"
            }
          ]
        }
      ]
    },
    {
      id: "demo-legal-tri",
      title: "合同违约争议文书三路并行初评与终审接力",
      updatedAt: "2026-12-09T20:15:00+08:00",
      model: "gemini-4-hydrogen-tiered-high",
      lanes: ["tri", "offload", "subagent"],
      summary: {
        rounds: 3,
        branches: 6,
        totalCostCny: 0.28,
        totalCostUsd: 0.023,
        cacheRate: 79
      },
      lineage: [
        {
          id: "demo-legal-tri",
          title: "合同违约争议文书三路并行初评与终审接力",
          createdAt: "2026-12-09T19:30:00+08:00",
          relation: "current"
        }
      ],
      nodes: [
        {
          id: "l1",
          kind: "user",
          stepIndex: 0,
          timestamp: "19:30:05",
          title: "用户发起审校任务",
          briefSummary: "先查违约金法条，再三方初评、主控聚焦，最后请单路终审把关。",
          content: "帮我按『先查法条要点 -> 三方并发初评 -> 主控核卷定焦 -> 单路终审』流程，审阅这份纯模板化的违约责任抗辩意见书草案。"
        },
        {
          id: "l2",
          kind: "planner",
          stepIndex: 2,
          timestamp: "19:31:18",
          model: "gemini-4-hydrogen-tiered-high",
          inputTokens: 19600,
          cacheReadTokens: 14200,
          outputTokens: 480,
          mainConcurrentDuringBranches: false,
          title: "事前法条即时核查 & 异步三方并发派单",
          briefSummary: "先核准法条举证规则，再同步派三路模型从不同角度初评草案。",
          conclusion: "先向 GLM-5.3-FlashX-Legal 核实违约金酌减举证责任规则，随后通过 tri_review_dispatch 异步派发外部三方并行全量初评。",
          branches: [
            {
              id: "lb1",
              lane: "tri",
              laneLabel: "三方联审 + 终审",
              providerLabel: "GLM-5.3-FlashX-Legal",
              modeTag: "tri_review_consult_legal · 事前核查",
              status: "ok",
              statusLabel: "法条已核准",
              durationSec: 6.4,
              costText: "¥0.03",
              tokensText: "in 4.2k / out 610",
              briefSummary: "核清违约金酌减的举证顺序：先由违约方证明约定过高。",
              instruction: "核查《民法典》第585条第2款及司法解释中关于违约金过高请求酌减的举证分配规则。",
              result: "违约方请求调整违约金应提供初步证据证明约定过分高于实际损失（通常以超过实际损失30%为参考基准），随后由守约方举证反驳。",
              artifactPath: ""
            },
            {
              id: "lb2",
              lane: "tri",
              laneLabel: "三方联审 + 终审",
              providerLabel: "DeepSeek-V4.1-Flash",
              modeTag: "tri_review_dispatch · 并发路 1/3",
              status: "ok",
              statusLabel: "初评已回传",
              durationSec: 22.0,
              costText: "¥0.04",
              tokensText: "in 8.9k / out 1.9k",
              briefSummary: "发现催告送达与起算日差了 7 天，建议对齐并补回单号。",
              instruction: "从事实链闭环与时间线自洽角度全面审查文书草案。",
              result: "指出第3页催告函送达日期与违约金起算日相差7天，建议统一以签收次日起算并补附快递回单编号。",
              artifactPath: "tri_outputs/deepseek_review.md"
            },
            {
              id: "lb3",
              lane: "tri",
              laneLabel: "三方联审 + 终审",
              providerLabel: "Hy4 (hy4std)",
              modeTag: "tri_review_dispatch · 并发路 2/3",
              status: "ok",
              statusLabel: "初评已回传",
              durationSec: 25.3,
              costText: "¥0.11",
              tokensText: "in 9.1k / out 2.2k",
              briefSummary: "建议把免责与减额拆成主备两层抗辩，避免理由互相打架。",
              instruction: "从诉讼请求结构、抗辩逻辑严密性与反驳预案角度审查文书。",
              result: "建议将『不可抗力免责』与『违约金酌减』拆分为主位抗辩与备位抗辩，避免论证口径互相削弱。",
              artifactPath: "tri_outputs/hy4_review.md"
            },
            {
              id: "lb4",
              lane: "tri",
              laneLabel: "三方联审 + 终审",
              providerLabel: "GLM-5.3-FlashX-Legal",
              modeTag: "tri_review_dispatch · 并发路 3/3",
              status: "warn",
              statusLabel: "提示程序细节",
              durationSec: 19.7,
              costText: "¥0.04",
              tokensText: "in 8.8k / out 1.6k",
              briefSummary: "查出一条旧司法解释条文号已更新，已给出对应的新条号。",
              instruction: "逐条核对法条引文准确性、管辖条款与证据清单格式。",
              result: "发现引用的某旧司法解释条文号已随编纂调整，已给出新条文精确对应号；其余程序要件完备。",
              artifactPath: "tri_outputs/glm_review.md"
            }
          ]
        },
        {
          id: "l3",
          kind: "planner",
          stepIndex: 5,
          timestamp: "19:34:02",
          model: "gemini-4-hydrogen-tiered-high",
          inputTokens: 32500,
          cacheReadTokens: 27900,
          outputTokens: 790,
          mainConcurrentDuringBranches: false,
          title: "主控核卷浓缩焦点 & 单路 Claude Opus 5.5 终审定稿",
          briefSummary: "合并三方建议定出 3 项修改焦点，交由 Claude 终审定稿。",
          conclusion: "已剔除三方中两处重复意见，将『主/备位抗辩拆分 + 日期对齐 + 新条文替换』3 项焦点交给 Claude Opus 5.5 做高阶逻辑与修辞终审，现已定稿。",
          branches: [
            {
              id: "lb5",
              lane: "tri",
              laneLabel: "三方联审 + 终审",
              providerLabel: "Claude Opus 5.5",
              modeTag: "单路高阶终审",
              status: "ok",
              statusLabel: "终审定稿通过",
              durationSec: 16.5,
              costText: "$0.023",
              tokensText: "in 6.4k / out 1.3k",
              briefSummary: "说理递进自然、前后逻辑自洽，已达到可直接交付的水准。",
              instruction: "基于主控浓缩后的 3 项核卷焦点，对修改后抗辩意见书执行说理张力与法庭修辞终审。",
              result: "逻辑递进严密，主位与备位抗辩过渡自然克制，无自相矛盾之处，可直接导出正式版。",
              artifactPath: "drafts/defense_final_template.md"
            }
          ]
        }
      ]
    },
    {
      id: "demo-prev-research",
      title: "实验仿真组件架构调研与技术选型",
      updatedAt: "2026-12-10T11:20:00+08:00",
      model: "gemini-4-hydrogen-tiered-high",
      lanes: ["subagent"],
      summary: {
        rounds: 2,
        branches: 2,
        totalCostCny: 0.0,
        totalCostUsd: 0.0,
        cacheRate: 71
      },
      lineage: [
        {
          id: "demo-prev-research",
          title: "实验仿真组件架构调研与技术选型",
          createdAt: "2026-12-10T10:15:00+08:00",
          relation: "current"
        },
        {
          id: "demo-dev-pipeline",
          title: "在线化学实验仿真组件重构与多路复审",
          createdAt: "2026-12-10T13:40:00+08:00",
          relation: "downstream",
          handoffFile: "handoff_20261210_arch.md"
        }
      ],
      nodes: [
        {
          id: "p1",
          kind: "user",
          stepIndex: 0,
          timestamp: "10:15:00",
          title: "用户发起调研",
          briefSummary: "先不动代码，摸底把老动画方案换成新版画布可不可行。",
          content: "先别改代码，调研一下把滴定动画从 SVG 迁到离屏 Canvas 的可行性与工作量。"
        },
        {
          id: "p2",
          kind: "planner",
          stepIndex: 2,
          timestamp: "10:18:45",
          model: "gemini-4-hydrogen-tiered-high",
          inputTokens: 16800,
          cacheReadTokens: 11900,
          outputTokens: 560,
          mainConcurrentDuringBranches: false,
          title: "完成选型对比并热切下游实现窗",
          briefSummary: "确认新方案能大幅提速，整理成选型交接单转给实现窗口。",
          conclusion: "建议采用 Canvas 2D + ResizeObserver DPR 适配，并在保留只读安全边界的前提下将工单热切到实现窗。",
          branches: [
            {
              id: "pb1",
              lane: "subagent",
              laneLabel: "内置并发与接力",
              providerLabel: "research · Flash",
              modeTag: "invoke_subagent",
              status: "ok",
              statusLabel: "调研完成",
              durationSec: 11.4,
              costText: "站内额度",
              tokensText: "只读",
              briefSummary: "摸清原有上百个动态元素拖慢页面，换新方案可提速数倍。",
              instruction: "盘点当前 SVG 渲染节点数量与交互热区。",
              result: "共有 140+ 动态液面/气泡节点，SVG 方案每帧触发 Layout 重排；迁至 Canvas 后预计帧耗时可降至 2ms 内。",
              artifactPath: ""
            },
            {
              id: "pb2",
              lane: "subagent",
              laneLabel: "内置并发与接力",
              providerLabel: "handoff.py",
              modeTag: "跨窗热切接力",
              status: "ok",
              statusLabel: "已交接至重构窗",
              durationSec: 1.5,
              costText: "本地零费用",
              tokensText: "lineage.json 已登记",
              briefSummary: "写好架构选型交接单，已自动拉起下游改造窗口接力。",
              instruction: "落盘选型交接单并拉起「在线化学实验仿真组件重构与多路复审」对话窗。",
              result: "交接完成，下游窗口 ID: demo-dev-pipeline。",
              artifactPath: "handoff_20261210_arch.md",
              targetConvId: "demo-dev-pipeline",
              targetTitle: "在线化学实验仿真组件重构与多路复审"
            }
          ]
        }
      ]
    },
    {
      id: "demo-next-qa",
      title: "端到端回归验收与打包发布",
      updatedAt: "2026-12-10T15:30:00+08:00",
      model: "gemini-4-hydrogen-tiered-high",
      lanes: ["subagent", "offload"],
      summary: {
        rounds: 2,
        branches: 2,
        totalCostCny: 0.0,
        totalCostUsd: 0.005,
        cacheRate: 88
      },
      lineage: [
        {
          id: "demo-prev-research",
          title: "实验仿真组件架构调研与技术选型",
          createdAt: "2026-12-10T10:15:00+08:00",
          relation: "upstream",
          handoffFile: "handoff_20261210_arch.md"
        },
        {
          id: "demo-dev-pipeline",
          title: "在线化学实验仿真组件重构与多路复审",
          createdAt: "2026-12-10T13:40:00+08:00",
          relation: "upstream",
          handoffFile: "handoff_20261210_qa.md"
        },
        {
          id: "demo-next-qa",
          title: "端到端回归验收与打包发布",
          createdAt: "2026-12-10T15:05:00+08:00",
          relation: "current"
        }
      ],
      nodes: [
        {
          id: "q1",
          kind: "user",
          stepIndex: 0,
          timestamp: "15:05:10",
          title: "接力交接启动",
          briefSummary: "接过上一窗的交接单，打开预览页做一轮完整回归验收。",
          content: "承接上一窗交接单，执行浏览器端到端回归验收并对比截图视觉还原度。"
        },
        {
          id: "q2",
          kind: "planner",
          stepIndex: 2,
          timestamp: "15:12:40",
          model: "gemini-4-hydrogen-tiered-high",
          inputTokens: 21500,
          cacheReadTokens: 18900,
          outputTokens: 430,
          mainConcurrentDuringBranches: false,
          title: "浏览器回归通过 & 视觉对比验收完成",
          briefSummary: "交互流畅度与深浅配色对比度全部达标，整理完发布说明。",
          conclusion: "60fps 交互流畅，浅/深主题色彩对比度均满足 WCAG AA 标准，准予发布。",
          branches: [
            {
              id: "qb1",
              lane: "subagent",
              laneLabel: "内置并发与接力",
              providerLabel: "browser · Flash",
              modeTag: "invoke_subagent",
              status: "ok",
              statusLabel: "6/6 场景通过",
              durationSec: 24.5,
              costText: "站内额度",
              tokensText: "本地 Webview",
              briefSummary: "6 项界面交互与高清屏缩放测试全部通过，控制台零报错。",
              instruction: "在本地预览页执行滴定交互、主题切换与 DPR 缩放测试并截图。",
              result: "全部 6 项交互断言通过，无控制台报错。",
              artifactPath: "scratch/qa_screenshot_synth.png"
            },
            {
              id: "qb2",
              lane: "offload",
              laneLabel: "Gemini API 分流",
              providerLabel: "Gemini-3.8-Flash",
              modeTag: "ask · Flex 5折",
              status: "ok",
              statusLabel: "验收报告已生成",
              durationSec: 4.8,
              costText: "$0.005 (省 $0.005)",
              tokensText: "in 3.1k / out 740",
              briefSummary: "汇总全部测试结果和改动点，写好了精简版发布说明。",
              instruction: "汇总测试断言与版本变更，生成标准发布说明。",
              result: "已生成精简版发布日志与版本校验清单。",
              artifactPath: "RELEASE_NOTES.md"
            }
          ]
        }
      ]
    }
  ]
};
