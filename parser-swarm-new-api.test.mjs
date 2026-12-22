import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { buildPlainBrief, loadLedgers, parseConversationTimeline } from './parser.mjs';
import {
  DIRECT_API_META_SUBCMDS,
  NON_LOCAL_KNOWN_SCRIPTS,
  classifyBranchTool,
  classifyAsyncYieldTool
} from './hooks/timeline-nudge.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = __dirname;

function makePlannerCmdStep(idx, ts, cmd, body, status = 'DONE', toolSummary = `cmd_${idx}`, error = '') {
  return [
    {
      type: 'PLANNER_RESPONSE',
      step_index: idx,
      created_at: ts,
      model: 'gemini-4-neon',
      tool_calls: [{ id: `tc_${idx}`, name: 'run_command', args: { CommandLine: cmd, toolSummary } }]
    },
    {
      type: 'GENERIC',
      step_index: idx + 1,
      created_at: ts,
      status,
      ...(error ? { error } : {}),
      content: `Created At: ${ts}\nCompleted At: ${ts}\n${body}`
    }
  ];
}

test('parser.mjs parses Swarm lifecycle, Bailian cash ledger, and legal-db 4 entrypoints with strict points isolation', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-swarm-api-'));
  try {
    const brainDir = path.join(tmpRoot, 'brain');
    const apiDir = path.join(tmpRoot, 'api');
    const scriptsDir = path.join(tmpRoot, 'scripts');
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(apiDir, { recursive: true });
    fs.mkdirSync(scriptsDir, { recursive: true });

    // Wrapper script invoking legal_db_client
    const wrappedLegalFailPy = path.join(scriptsDir, 'wrapped_legal_fail.py');
    fs.writeFileSync(
      wrappedLegalFailPy,
      [
        'import legal_db_client',
        'def run():',
        '    return legal_db_client.call_yd("search_regs")',
        'if __name__ == "__main__":',
        '    run()'
      ].join('\n'),
      'utf8'
    );

    const wrappedDualLegalPy = path.join(scriptsDir, 'wrapped_dual_legal.py');
    fs.writeFileSync(
      wrappedDualLegalPy,
      [
        'import yuandian_mcp_launcher',
        'import deli_mcp_launcher',
        'def run():',
        '    yuandian_mcp_launcher.call_tool("search")',
        '    deli_mcp_launcher.call_tool("search")'
      ].join('\n'),
      'utf8'
    );

    // Ledgers: Bailian cash + legal_db points (mixed event_types + duplicate event_id)
    fs.writeFileSync(
      path.join(apiDir, 'bailian_ledger.jsonl'),
      [
        JSON.stringify({
          id: 'bl_call_1',
          ts: '2026-12-18T10:02:10+08:00',
          provider: 'bailian',
          model: 'qwen4-max',
          cost_cny: 0.84,
          input_tokens: 12000,
          output_tokens: 3200
        })
      ].join('\n') + '\n',
      'utf8'
    );

    fs.writeFileSync(
      path.join(apiDir, 'legal_db_ledger.jsonl'),
      [
        JSON.stringify({
          event_id: 'ldb_topup_ignore',
          event_type: 'topup',
          ts: '2026-12-18T10:00:01+08:00',
          provider: 'yuandian',
          points_used: 5000,
          cost_cny: 99.99
        }),
        JSON.stringify({
          event_id: 'ldb_call_yd_1',
          event_type: 'call',
          ts: '2026-12-18T10:03:02+08:00',
          provider: 'yuandian',
          points_used: 60
        }),
        // Duplicate event_id should be deduplicated by _ledgerKey
        JSON.stringify({
          event_id: 'ldb_call_yd_1',
          event_type: 'call',
          ts: '2026-12-18T10:03:02+08:00',
          provider: 'yuandian',
          points_used: 60
        }),
        JSON.stringify({
          event_id: 'ldb_call_dl_1',
          event_type: 'call',
          ts: '2026-12-18T10:03:03+08:00',
          provider: 'deli',
          points_used: 40
        }),
        JSON.stringify({
          event_id: 'ldb_call_yd_2',
          event_type: 'call',
          ts: '2026-12-18T10:04:05+08:00',
          provider: 'yuandian',
          points_used: 25
        })
      ].join('\n') + '\n',
      'utf8'
    );

    const loaded = loadLedgers(apiDir);
    const legalLoaded = loaded.filter((r) => r._family === 'legal_db');
    assert.equal(legalLoaded.length, 4, 'only event_type=call records are loaded from legal_db_ledger.jsonl');
    assert.equal(loaded.some((r) => r.event_id === 'ldb_topup_ignore'), false);

    // Swarm worker nested transcript
    const workerConvId = '11111111-2222-4333-8444-555555555555';
    fs.mkdirSync(path.join(brainDir, workerConvId, '.system_generated', 'logs'), { recursive: true });
    fs.writeFileSync(
      path.join(brainDir, workerConvId, '.system_generated', 'logs', 'transcript.jsonl'),
      [
        { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-18T10:01:00+08:00', content: 'review task' },
        { type: 'PLANNER_RESPONSE', step_index: 1, created_at: '2026-12-18T10:07:45+08:00', model: 'claude-opus-5-5-high', tool_calls: [] }
      ].map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    const mainConvId = 'conv_swarm_new_api_test';
    fs.mkdirSync(path.join(brainDir, mainConvId, '.system_generated', 'logs'), { recursive: true });

    const steps = [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-18T10:00:00+08:00', content: '开始执行全流程测试' },
      // 1. Swarm models/status/title noise should fold cleanly
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-18T10:00:05+08:00',
        model: 'gemini-4-neon',
        tool_calls: [
          { id: 'sw_m', name: 'swarm', args: { action: 'models' } },
          { id: 'sw_s', name: 'swarm', args: { action: 'status' } },
          { id: 'sw_t', name: 'swarm', args: { action: 'title', title: '测试看板' } }
        ]
      },
      { type: 'GENERIC', step_index: 2, created_at: '2026-12-18T10:00:06+08:00', status: 'DONE', content: '[]' },
      { type: 'GENERIC', step_index: 3, created_at: '2026-12-18T10:00:06+08:00', status: 'DONE', content: '{}' },
      { type: 'GENERIC', step_index: 4, created_at: '2026-12-18T10:00:06+08:00', status: 'DONE', content: 'ok' },

      // 2. Swarm add (Claude Opus 5.5 High) + running + failed + switch model
      {
        type: 'PLANNER_RESPONSE',
        step_index: 5,
        created_at: '2026-12-18T10:01:00+08:00',
        model: 'gemini-4-neon',
        tool_calls: [
          {
            id: 'sw_add_ok',
            name: 'swarm',
            args: {
              action: 'add',
              name: 'reviewer-claude',
              model: 'claude-opus-5-5-high',
              brief: '只读核查文书逻辑'
            }
          },
          {
            id: 'sw_add_run',
            name: 'swarm',
            args: {
              action: 'add',
              name: 'worker-running',
              model: 'gpt-6.3-astra',
              brief: '后台等待中节点'
            }
          },
          {
            id: 'sw_add_fail',
            name: 'swarm',
            args: {
              action: 'add',
              name: 'worker-fail',
              model: 'claude-opus-5-5-high',
              brief: '派发失败测试'
            }
          }
        ]
      },
      {
        type: 'GENERIC',
        step_index: 6,
        created_at: '2026-12-18T10:01:01+08:00',
        status: 'DONE',
        content: `Created At: 2026-12-18T10:01:00+08:00\nCompleted At: 2026-12-18T10:01:01+08:00\n${JSON.stringify({ conversation_id: workerConvId, model: 'claude-opus-5-5-high' })}`
      },
      {
        type: 'GENERIC',
        step_index: 7,
        created_at: '2026-12-18T10:01:01+08:00',
        status: 'DONE',
        content: 'Created At: 2026-12-18T10:01:00+08:00\nCompleted At: 2026-12-18T10:01:01+08:00\n{"name":"worker-running"}'
      },
      {
        type: 'GENERIC',
        step_index: 8,
        created_at: '2026-12-18T10:01:01+08:00',
        status: 'ERROR',
        error: 'quota exceeded',
        content: 'quota exceeded'
      },

      // 3. Bailian ask + balance
      ...makePlannerCmdStep(9, '2026-12-18T10:02:10+08:00', 'python bailian_client.py ask --model qwen4-max --prompt "核查条文"', 'Command exited with code 0.\n{"ok":true}'),
      ...makePlannerCmdStep(11, '2026-12-18T10:02:20+08:00', 'python bailian_client.py balance --json', 'Command exited with code 0.\n{"balance":100}'),

      // 4. Legal DB 4 entrypoints + probe + failure + dedup
      // 4a. wrapped dual legal script (100 points across yd+dl, deduped!)
      ...makePlannerCmdStep(13, '2026-12-18T10:03:00+08:00', `python -X utf8 "${wrappedDualLegalPy}"`, 'Command exited with code 0.'),
      // 4b. legal_db_client points-reconcile (meta -> 0 external cost)
      ...makePlannerCmdStep(15, '2026-12-18T10:03:30+08:00', 'python legal_db_client.py points-reconcile --provider yuandian --json', 'Command exited with code 0.\n[已校准] 积分 3080'),
      // 4c. legal_db_client search (direct non-meta -> 检索完成)
      ...makePlannerCmdStep(17, '2026-12-18T10:04:05+08:00', 'python legal_db_client.py search --provider yuandian --query "鉴定规则"', 'Command exited with code 0.\n{"ok":true}'),
      // 4d. launcher --probe vs actual mcp call
      ...makePlannerCmdStep(19, '2026-12-18T10:04:30+08:00', 'python yuandian_mcp_launcher.py --probe', 'Command exited with code 0.'),
      ...makePlannerCmdStep(21, '2026-12-18T10:04:40+08:00', 'python deli_mcp_launcher.py --tool search', 'Command exited with code 0.'),
      // 4e. call_mcp_tool (yuandian-legal) + direct mcp_deli_legal_search
      {
        type: 'PLANNER_RESPONSE',
        step_index: 23,
        created_at: '2026-12-18T10:05:00+08:00',
        model: 'gemini-4-neon',
        tool_calls: [
          {
            id: 'mcp_yd',
            name: 'call_mcp_tool',
            args: { ServerName: 'yuandian-legal', ToolName: 'search_laws', Arguments: { keywords: '回避' } }
          },
          {
            id: 'mcp_dl',
            name: 'mcp_deli_legal_search',
            args: { query: '行政处罚' }
          }
        ]
      },
      { type: 'GENERIC', step_index: 24, created_at: '2026-12-18T10:05:02+08:00', status: 'DONE', content: 'Created At: 2026-12-18T10:05:00+08:00\nCompleted At: 2026-12-18T10:05:02+08:00\nok' },
      { type: 'GENERIC', step_index: 25, created_at: '2026-12-18T10:05:03+08:00', status: 'DONE', content: 'Created At: 2026-12-18T10:05:00+08:00\nCompleted At: 2026-12-18T10:05:03+08:00\nok' },
      // 4f. PowerShell Here-String piped into quoted python.exe with spaces (tools/list probe only!)
      ...makePlannerCmdStep(
        26,
        '2026-12-18T10:05:20+08:00',
        "@'\nimport yuandian_mcp_launcher\nres = yuandian_mcp_launcher.request('tools/list')\n'@ | & \"C:\\Program Files\\Python312\\python.exe\" -",
        'Command exited with code 0.\n{"tools":[]}'
      ),
      // 4g. Wrapped legal fail -> status=blocked, statusLabel='检索异常'
      ...makePlannerCmdStep(
        28,
        '2026-12-18T10:05:40+08:00',
        `python "${wrappedLegalFailPy}"`,
        'Command exited with code 1.\nTraceback: connection failed',
        'ERROR',
        'wrapped_fail',
        'Command exited with code 1.'
      ),
      // 4h. Inline python -c yuandian call without ledger match -> '元典积分池'
      ...makePlannerCmdStep(
        30,
        '2026-12-18T10:06:00+08:00',
        'python -c "import yuandian_mcp_launcher\nyuandian_mcp_launcher.call_tool(\'x\')"',
        'Command exited with code 0.'
      ),

      // 5. Board notification + read_board + kill for reviewer-claude, plus separate Swarm model switch
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 32,
        created_at: '2026-12-18T10:07:45+08:00',
        content: '[board] timestamp=2026-12-18T10:07:45+08:00 the latest message is #12'
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 33,
        created_at: '2026-12-18T10:07:46+08:00',
        model: 'gemini-4-neon',
        tool_calls: [{ id: 'rb_1', name: 'read_board', args: {} }]
      },
      {
        type: 'GENERIC',
        step_index: 34,
        created_at: '2026-12-18T10:07:47+08:00',
        status: 'DONE',
        content: `Created At: 2026-12-18T10:07:46+08:00\nCompleted At: 2026-12-18T10:07:47+08:00\n${JSON.stringify({
          messages: [
            { seq: 12, agent: 'reviewer-claude', text: '@coordinator [done] Claude 核验意见已写完' }
          ]
        })}`
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 35,
        created_at: '2026-12-18T10:08:00+08:00',
        model: 'gemini-4-neon',
        tool_calls: [{ id: 'sw_kill', name: 'swarm', args: { action: 'kill', name: 'reviewer-claude' } }]
      },
      { type: 'GENERIC', step_index: 36, created_at: '2026-12-18T10:08:01+08:00', status: 'DONE', content: 'killed' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 37,
        created_at: '2026-12-18T10:08:10+08:00',
        model: 'gemini-4-neon',
        tool_calls: [{ id: 'sw_mod', name: 'swarm', args: { action: 'model', name: 'worker-switch', model: 'gpt-6.3-astra' } }]
      },
      { type: 'GENERIC', step_index: 38, created_at: '2026-12-18T10:08:11+08:00', status: 'DONE', content: 'Created At: 2026-12-18T10:08:10+08:00\nCompleted At: 2026-12-18T10:08:11+08:00\n{"ok":true}' }
    ];

    fs.writeFileSync(
      path.join(brainDir, mainConvId, '.system_generated', 'logs', 'transcript.jsonl'),
      steps.map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    const tl = parseConversationTimeline(mainConvId, {
      brainDir,
      apiDataDir: apiDir,
      lineagePath: path.join(tmpRoot, 'lineage.json'),
      summariesDbPath: path.join(tmpRoot, 'summaries.db')
    });

    // Cash totalCostCny must ONLY include Bailian (¥0.84) and NEVER legal_db topup or points
    assert.equal(tl.summary.totalCostCny, 0.84);

    const branches = tl.nodes.flatMap((n) => n.branches || []);
    // Verify models/status/title/kill were folded (none in branches)
    assert.equal(branches.some((b) => /title|models|status|kill/i.test(String(b.modeTag)) && b.lane === 'subagent'), false);

    // Swarm add ok (Claude Opus 5.5 High)
    const swOk = branches.find((b) => b.modeTag === 'swarm · reviewer-claude');
    assert.ok(swOk);
    assert.equal(swOk.providerLabel, 'Claude Opus 5.5 (High)');
    assert.equal(swOk.durationSec, 405);
    assert.equal(swOk.costText, '内置额度池');
    assert.equal(swOk.status, 'ok');
    assert.match(swOk.result, /Claude 核验意见已写完/);

    // Swarm add running & failed
    const swRun = branches.find((b) => b.modeTag === 'swarm · worker-running');
    assert.ok(swRun);
    assert.equal(swRun.status, 'running');
    assert.equal(swRun.statusLabel, 'Swarm 执行中');

    const swFail = branches.find((b) => b.modeTag === 'swarm · worker-fail');
    assert.ok(swFail);
    assert.equal(swFail.status, 'blocked');
    assert.equal(swFail.statusLabel, 'Swarm 派发失败');

    // Swarm model switch
    const swSwitch = branches.find((b) => b.modeTag === 'swarm (切模型) · worker-switch');
    assert.ok(swSwitch);
    assert.equal(swSwitch.providerLabel, 'GPT-6.3-Astra');

    // Bailian ask & balance
    const blAsk = branches.find((b) => b.providerLabel === 'Qwen4-Max');
    assert.ok(blAsk);
    assert.equal(blAsk.costText, '¥0.84');
    assert.equal(blAsk.statusLabel, '直连完成');

    const blBal = branches.find((b) => b.providerLabel === '百炼 Qwen CLI');
    assert.ok(blBal);
    assert.equal(blBal.costText, '零外部费用');
    assert.equal(blBal.statusLabel, '状态/余额查询');

    // Legal wrapped dual script (100 points, deduped!)
    const lgDual = branches.find((b) => b.modeTag === 'wrapped_dual_legal.py');
    assert.ok(lgDual);
    assert.equal(lgDual.providerLabel, '元典 / 得理法律库');
    assert.equal(lgDual.costText, '100 积分 (2笔)');
    assert.equal(lgDual.briefSummary, '通过 元典 / 得理法律库 完成法规与类案检索');

    // legal_db_client points-reconcile & search
    const lgMeta = branches.find((b) => String(b.modeTag).includes('points-reconcile'));
    assert.ok(lgMeta);
    assert.equal(lgMeta.statusLabel, '状态/积分查询');
    assert.equal(lgMeta.costText, '零外部费用');

    const lgSearch = branches.find((b) => String(b.modeTag).includes('search · 直连'));
    assert.ok(lgSearch);
    assert.equal(lgSearch.statusLabel, '检索完成');
    assert.equal(lgSearch.costText, '25 积分');

    // Launcher --probe vs normal
    const lgProbe = branches.find((b) => String(b.modeTag).startsWith('probe · 只读查询'));
    assert.ok(lgProbe);
    assert.equal(lgProbe.statusLabel, '状态/积分查询');
    assert.equal(lgProbe.costText, '零外部费用');

    const lgLauncherCall = branches.find((b) => b.providerLabel === '得理法律库' && String(b.modeTag).startsWith('mcp · 直连'));
    assert.ok(lgLauncherCall);
    assert.equal(lgLauncherCall.statusLabel, 'MCP 检索完成');
    assert.equal(lgLauncherCall.costText, '得理积分池');

    // MCP call_mcp_tool & direct mcp_deli_legal_search
    const ydMcp = branches.find((b) => b.modeTag === 'mcp · search_laws');
    assert.ok(ydMcp);
    assert.equal(ydMcp.providerLabel, '元典法律库');
    assert.equal(ydMcp.statusLabel, 'MCP 检索完成');

    const dlMcp = branches.find((b) => b.modeTag === 'mcp · search');
    assert.ok(dlMcp);
    assert.equal(dlMcp.providerLabel, '得理法律库');
    assert.equal(dlMcp.statusLabel, 'MCP 检索完成');

    // PowerShell Here-String tools/list probe -> 只读探活 / 零外部费用
    const hsProbe = branches.find((b) => b.modeTag === 'python -c · 只读查询');
    assert.ok(hsProbe);
    assert.equal(hsProbe.statusLabel, '只读探活');
    assert.equal(hsProbe.costText, '零外部费用');

    // Wrapped legal fail -> blocked / 检索异常
    const lgFail = branches.find((b) => b.modeTag === 'wrapped_legal_fail.py');
    assert.ok(lgFail);
    assert.equal(lgFail.status, 'blocked');
    assert.equal(lgFail.statusLabel, '检索异常');

    // Inline python -c unmatched -> 元典积分池
    const lgInline = branches.find((b) => b.modeTag === 'python -c');
    assert.ok(lgInline);
    assert.equal(lgInline.providerLabel, '元典法律库');
    assert.equal(lgInline.costText, '元典积分池');

    // buildPlainBrief mixed vs pure legal_db
    assert.equal(
      buildPlainBrief('branch', { lane: 'offload', providerLabel: '元典 / 得理法律库', modeTag: 'query_legal_dbs.py' }),
      '通过 元典 / 得理法律库 完成法规与类案检索'
    );
    assert.equal(
      buildPlainBrief('branch', { lane: 'offload', providerLabel: 'Qwen4-Max / 元典法律库', modeTag: '直连 · 多通道' }),
      '多通道并发调用 Qwen4-Max / 元典法律库 完成外部推理'
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('styles.css and app.js render legal_db, Swarm Claude (without subagent lane override), and Bailian Qwen', () => {
  const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');
  assert.match(stylesCss, /--brand-legal:\s*#B47B16;/);
  assert.match(stylesCss, /--brand-legal:\s*#E0A83B;/);

  const appCode = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  const pathsStart = appCode.indexOf('const BRAND_SVG_PATHS = {');
  const pathsEnd = appCode.indexOf('const SVG_NS =');
  const pmStart = appCode.indexOf('function parseModelIdentity(');
  const pmEnd = appCode.indexOf('let brandGradSeq = 0;');
  const iconEnd = appCode.indexOf('function formatDurationShort(');
  const calmStart = appCode.indexOf('function calmLaneAction(');
  const calmEnd = appCode.indexOf('function formatSpeechBubbleText(');

  assert.ok(pathsStart > 0 && pathsEnd > pathsStart && pmStart > pathsEnd && iconEnd > pmEnd && calmStart > 0 && calmEnd > calmStart);
  const ctx = {};
  vm.runInNewContext(
    `${appCode.slice(pathsStart, pathsEnd)}\n${appCode.slice(pmStart, iconEnd)}\n${appCode.slice(calmStart, calmEnd)}\nthis.parseModelIdentity = parseModelIdentity;\nthis.renderBrandIcon = renderBrandIcon;\nthis.calmLaneAction = calmLaneAction;`,
    ctx
  );

  // 1. Swarm Claude Opus 5.5 (High)
  const swClaude = ctx.parseModelIdentity('Claude Opus 5.5 (High)', 'subagent', 'swarm · reviewer-claude');
  assert.equal(swClaude.brandKey, 'claude');
  assert.equal(swClaude.brandLabel, 'Claude');
  assert.equal(swClaude.colorVar, 'var(--brand-claude)');
  assert.equal(swClaude.actionHint, 'Swarm · reviewer-claude');
  assert.equal(ctx.calmLaneAction({ lane: 'subagent', providerLabel: 'Claude Opus 5.5 (High)', modeTag: 'swarm · reviewer-claude' }), 'Swarm 内置池');

  // 2. Legal DB identities & evenodd icon
  const lgDual = ctx.parseModelIdentity('元典 / 得理法律库', 'offload', 'query_legal_dbs.py');
  assert.equal(lgDual.brandKey, 'legal_db');
  assert.equal(lgDual.brandLabel, '法律双库');
  assert.equal(lgDual.subModel, '元典 + 得理');
  assert.equal(lgDual.colorVar, 'var(--brand-legal)');
  const lgIconSvg = ctx.renderBrandIcon('legal_db', lgDual.colorVar);
  assert.match(lgIconSvg, /fill="var\(--brand-legal\)"/);
  assert.match(lgIconSvg, /fill-rule="evenodd"/);

  const lgYd = ctx.parseModelIdentity('元典法律库', 'offload', 'mcp · search_laws');
  assert.equal(lgYd.brandKey, 'legal_db');
  assert.equal(lgYd.brandLabel, '元典法律库');
  assert.equal(lgYd.subModel, 'MCP 检索');

  const lgDl = ctx.parseModelIdentity('得理法律库', 'offload', 'python -c');
  assert.equal(lgDl.brandKey, 'legal_db');
  assert.equal(lgDl.brandLabel, '得理法律库');

  const lgCli = ctx.parseModelIdentity('法律库 CLI', 'offload', 'points-reconcile · 只读查询');
  assert.equal(lgCli.brandKey, 'legal_db');
  assert.equal(lgCli.brandLabel, '法律数据库');
  assert.equal(lgCli.actionHint, '状态/积分');

  // 3. Bailian Qwen + mixed channel
  const qwenDirect = ctx.parseModelIdentity('Qwen4-Max', 'offload', 'ask · 直连 · legal_review');
  assert.equal(qwenDirect.brandKey, 'qwen');
  assert.equal(qwenDirect.colorVar, 'var(--brand-qwen)');
  assert.equal(qwenDirect.actionHint, '百炼直连');

  const qwenMeta = ctx.parseModelIdentity('百炼 Qwen CLI', 'offload', 'balance · 只读查询');
  assert.equal(qwenMeta.brandKey, 'qwen');
  assert.equal(qwenMeta.subModel, '百炼 CLI');
  assert.equal(qwenMeta.actionHint, '状态/余额');

  const mixedQwenLegal = ctx.parseModelIdentity('Qwen4-Max / 元典法律库', 'offload', 'ask · 直连 · 多通道');
  assert.equal(mixedQwenLegal.brandKey, 'qwen');
  assert.equal(mixedQwenLegal.brandLabel, '多通道 API');
  assert.equal(mixedQwenLegal.colorVar, 'var(--brand-qwen)');

  // 4. Full app.js wave rendering: 1 normal subagent + 1 Swarm Claude must NOT override Claude orange color
  const isSubagentAccentCheck = appCode.match(/const isSubagentAccent = Boolean\([\s\S]*?\);/)?.[0] || '';
  assert.match(isSubagentAccentCheck, /bIdent\.brandKey === 'subagent'/);
  const nonHandoffCheck = appCode.match(/const nonHandoffSubagents = displayedEntries\.filter\([\s\S]*?\}\);/)?.[0] || '';
  assert.match(nonHandoffCheck, /brandKey === 'subagent'/);
});

test('hooks/timeline-nudge.mjs accurately gates Swarm, Bailian, and legal-db tools', () => {
  const ctx = {
    DIRECT_API_META_SUBCMDS,
    NON_LOCAL_KNOWN_SCRIPTS,
    classifyBranchTool,
    classifyAsyncYieldTool
  };

  for (const s of ['bailian_client.py', 'legal_db_client.py', 'yuandian_mcp_launcher.py', 'deli_mcp_launcher.py']) {
    assert.equal(ctx.NON_LOCAL_KNOWN_SCRIPTS.has(s), true, `missing ${s} in NON_LOCAL_KNOWN_SCRIPTS`);
  }
  assert.equal(ctx.DIRECT_API_META_SUBCMDS.has('points-topup'), true);
  assert.equal(ctx.DIRECT_API_META_SUBCMDS.has('points-reconcile'), true);

  // Swarm noise vs add/model
  for (const act of ['models', 'status', 'title', 'kill']) {
    const tc = { name: 'swarm', args: { action: act, name: 'w1' } };
    assert.equal(ctx.classifyBranchTool(tc), '');
    assert.equal(ctx.classifyAsyncYieldTool(tc, { status: 'DONE', content: 'ok' }), '');
  }
  for (const act of ['add', 'model']) {
    const tc = { name: 'swarm', args: { action: act, name: 'reviewer-claude' } };
    assert.equal(ctx.classifyBranchTool(tc), 'Swarm 内置池');
    assert.equal(ctx.classifyAsyncYieldTool(tc, { status: 'DONE', content: 'ok' }), 'Swarm 内置池');
    assert.equal(ctx.classifyAsyncYieldTool(tc, { status: 'RUNNING', content: 'running' }), 'Swarm 内置池');
    assert.equal(ctx.classifyAsyncYieldTool(tc, { status: 'ERROR', error: 'fail', content: 'fail' }), '');
  }

  // Bailian
  assert.equal(ctx.classifyBranchTool({ name: 'run_command', args: { CommandLine: 'python bailian_client.py ask --prompt "hi"' } }), '百炼 Qwen API');
  assert.equal(ctx.classifyBranchTool({ name: 'run_command', args: { CommandLine: 'python bailian_client.py balance --json' } }), '');

  // Legal DB CLI + launchers + MCP
  assert.equal(ctx.classifyBranchTool({ name: 'run_command', args: { CommandLine: 'python legal_db_client.py search --query "x"' } }), '法律库检索');
  assert.equal(ctx.classifyBranchTool({ name: 'run_command', args: { CommandLine: 'python legal_db_client.py points-reconcile' } }), '');
  assert.equal(ctx.classifyBranchTool({ name: 'run_command', args: { CommandLine: 'python legal_db_client.py points-topup' } }), '');
  assert.equal(ctx.classifyBranchTool({ name: 'run_command', args: { CommandLine: 'python legal_db_client.py' } }), '');

  assert.equal(ctx.classifyBranchTool({ name: 'run_command', args: { CommandLine: 'python yuandian_mcp_launcher.py --tool search' } }), '法律库检索');
  assert.equal(ctx.classifyBranchTool({ name: 'run_command', args: { CommandLine: 'python yuandian_mcp_launcher.py --probe' } }), '');
  assert.equal(ctx.classifyBranchTool({ name: 'run_command', args: { CommandLine: 'python deli_mcp_launcher.py --check' } }), '');

  assert.equal(ctx.classifyBranchTool({ name: 'call_mcp_tool', args: { ServerName: 'yuandian-legal', ToolName: 'search_laws' } }), '法律库检索');
  assert.equal(ctx.classifyBranchTool({ name: 'call_mcp_tool', args: { ServerName: 'deli-legal', ToolName: 'list_tools' } }), '');
  assert.equal(ctx.classifyBranchTool({ name: 'call_mcp_tool', args: { ServerName: 'yuandian-legal', ToolName: 'get_user_balance' } }), '');
  assert.equal(
    ctx.classifyBranchTool({
      name: 'run_command',
      args: { CommandLine: 'python yuandian_mcp_launcher.py --probe; python yuandian_mcp_launcher.py --tool search' }
    }),
    '法律库检索'
  );
});

test('Astra R1 regressions: ledger key namespace, call_yd scope isolation, board timestamp without workerMeta, non-terminal progress post, and chained launcher probe+search', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-r1-reg-'));
  try {
    const brainDir = path.join(tmpRoot, 'brain');
    const apiDir = path.join(tmpRoot, 'api');
    const scriptsDir = path.join(tmpRoot, 'scripts');
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(apiDir, { recursive: true });
    fs.mkdirSync(scriptsDir, { recursive: true });

    const ydOnlyPy = path.join(scriptsDir, 'yd_call_only.py');
    fs.writeFileSync(
      ydOnlyPy,
      [
        'import legal_db_client',
        'def run():',
        '    return legal_db_client.call_yd("search_regs")',
        'if __name__ == "__main__":',
        '    run()'
      ].join('\n'),
      'utf8'
    );

    // 1. Cross-ledger same id ('shared-1') & same event_id with different id ('id-a' vs 'id-b')
    fs.writeFileSync(
      path.join(apiDir, 'bailian_ledger.jsonl'),
      JSON.stringify({
        id: 'shared-1',
        ts: '2026-12-18T11:00:05+08:00',
        provider: 'bailian',
        model: 'qwen4-max',
        cost_cny: 0.5
      }) + '\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(apiDir, 'legal_db_ledger.jsonl'),
      [
        JSON.stringify({
          id: 'shared-1',
          event_id: 'evt_deli_1',
          event_type: 'call',
          ts: '2026-12-18T11:01:02+08:00',
          provider: 'deli',
          points_used: 30
        }),
        JSON.stringify({
          id: 'id-a',
          event_id: 'evt_yd_dup',
          event_type: 'call',
          ts: '2026-12-18T11:02:02+08:00',
          provider: 'yuandian',
          points_used: 15
        }),
        JSON.stringify({
          id: 'id-b',
          event_id: 'evt_yd_dup',
          event_type: 'call',
          ts: '2026-12-18T11:02:02+08:00',
          provider: 'yuandian',
          points_used: 15
        })
      ].join('\n') + '\n',
      'utf8'
    );

    const loaded = loadLedgers(apiDir);
    const keys = loaded.map((r) => r._ledgerKey);
    assert.equal(keys.includes('bailian:id:shared-1'), true);
    assert.equal(keys.includes('legal_db:eid:deli:evt_deli_1'), true);
    assert.equal(keys.filter((k) => k === 'legal_db:eid:yuandian:evt_yd_dup').length, 2, 'both duplicate rows share the exact legal_db:eid:provider:event_id key');

    const convId = 'conv_r1_regressions';
    fs.mkdirSync(path.join(brainDir, convId, '.system_generated', 'logs'), { recursive: true });
    const steps = [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-18T11:00:00+08:00', content: 'R1 regression checks' },
      // Bailian + Deli sharing id='shared-1'
      ...makePlannerCmdStep(1, '2026-12-18T11:00:05+08:00', 'python bailian_client.py ask --model qwen4-max --prompt "hi"', 'Command exited with code 0.'),
      // call_yd wrapper at 11:01:00 while a deli record exists at 11:01:02 -> must NOT absorb deli points; deli launcher later at 11:01:04 claims deli
      ...makePlannerCmdStep(3, '2026-12-18T11:01:00+08:00', `python "${ydOnlyPy}"`, 'Command exited with code 0.'),
      ...makePlannerCmdStep(5, '2026-12-18T11:01:03+08:00', 'python deli_mcp_launcher.py --tool search', 'Command exited with code 0.'),
      // Chained yuandian launcher --probe; --tool search -> must NOT skip ledger and must deduplicate evt_yd_dup (15 points once, not 30!)
      ...makePlannerCmdStep(
        7,
        '2026-12-18T11:02:00+08:00',
        'python yuandian_mcp_launcher.py --probe; python yuandian_mcp_launcher.py --tool search',
        'Command exited with code 0.'
      ),
      // Swarm workers WITHOUT nested transcripts:
      // w-ts: tests [board] timestamp=... duration without workerMeta
      // w-prog-kill: non-terminal progress post followed by kill -> must settle as Swarm 已终止
      // w-prog-run: non-terminal progress post with no kill -> must stay running
      {
        type: 'PLANNER_RESPONSE',
        step_index: 9,
        created_at: '2026-12-18T11:10:00+08:00',
        model: 'gemini-4-neon',
        tool_calls: [
          { id: 'sw_ts', name: 'swarm', args: { action: 'add', name: 'w-ts', model: 'claude-opus-5-5-high', brief: 'board ts check' } },
          { id: 'sw_pk', name: 'swarm', args: { action: 'add', name: 'w-prog-kill', model: 'claude-opus-5-5-high', brief: 'progress kill check' } },
          { id: 'sw_pr', name: 'swarm', args: { action: 'add', name: 'w-prog-run', model: 'claude-opus-5-5-high', brief: 'progress run check' } }
        ]
      },
      { type: 'GENERIC', step_index: 10, created_at: '2026-12-18T11:10:01+08:00', status: 'DONE', content: '{"status":"added"}' },
      { type: 'GENERIC', step_index: 11, created_at: '2026-12-18T11:10:01+08:00', status: 'DONE', content: '{"status":"added"}' },
      { type: 'GENERIC', step_index: 12, created_at: '2026-12-18T11:10:01+08:00', status: 'DONE', content: '{"status":"added"}' },
      {
        type: 'SYSTEM_MESSAGE',
        step_index: 13,
        created_at: '2026-12-18T11:10:42+08:00',
        content: '[board] timestamp=2026-12-18T11:10:42+08:00 the latest message is #20'
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 14,
        created_at: '2026-12-18T11:12:00+08:00',
        model: 'gemini-4-neon',
        tool_calls: [{ id: 'rb_r1', name: 'read_board', args: {} }]
      },
      {
        type: 'GENERIC',
        step_index: 15,
        created_at: '2026-12-18T11:12:01+08:00',
        status: 'DONE',
        content: `Created At: 2026-12-18T11:12:00+08:00\nCompleted At: 2026-12-18T11:12:01+08:00\n${JSON.stringify({
          messages: [
            { seq: 20, agent: 'w-ts', text: '@coordinator [done] finished at 42s' },
            { seq: 21, agent: 'w-prog-kill', text: '正在核查第1部分，尚未完成' },
            { seq: 22, agent: 'w-prog-run', text: '进度 50%，继续处理中' }
          ]
        })}`
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 16,
        created_at: '2026-12-18T11:12:30+08:00',
        model: 'gemini-4-neon',
        tool_calls: [{ id: 'sw_kill_pk', name: 'swarm', args: { action: 'kill', name: 'w-prog-kill' } }]
      },
      { type: 'GENERIC', step_index: 17, created_at: '2026-12-18T11:12:31+08:00', status: 'DONE', content: 'killed' }
    ];

    fs.writeFileSync(
      path.join(brainDir, convId, '.system_generated', 'logs', 'transcript.jsonl'),
      steps.map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    const tl = parseConversationTimeline(convId, {
      brainDir,
      apiDataDir: apiDir,
      lineagePath: path.join(tmpRoot, 'lineage.json'),
      summariesDbPath: path.join(tmpRoot, 'summaries.db')
    });
    const branches = tl.nodes.flatMap((n) => n.branches || []);

    // 1. Bailian cash unaffected by Deli sharing id='shared-1'
    assert.equal(tl.summary.totalCostCny, 0.5);
    const deliB = branches.find((b) => b.providerLabel === '得理法律库');
    assert.equal(deliB.costText, '30 积分');

    // 2. call_yd wrapper stays yuandian-only and does NOT absorb deli points
    const ydWrap = branches.find((b) => b.modeTag === 'yd_call_only.py');
    assert.equal(ydWrap.providerLabel, '元典法律库');
    assert.equal(ydWrap.costText, '元典积分池');

    // 3. Chained --probe + --tool search is NOT skipped as probe and deduplicates evt_yd_dup
    const ydChained = branches.find((b) => b.providerLabel === '元典法律库' && String(b.modeTag).startsWith('mcp · 直连'));
    assert.ok(ydChained);
    assert.equal(ydChained.statusLabel, 'MCP 检索完成');
    assert.equal(ydChained.costText, '15 积分');

    // 4. [board] timestamp=... gives 42s even without workerMeta (not 120s from read_board)
    const wTs = branches.find((b) => b.modeTag === 'swarm · w-ts');
    assert.equal(wTs.status, 'ok');
    assert.equal(wTs.durationSec, 42);

    // 5. Non-terminal progress posts do not settle early or mask kill/running
    const wPk = branches.find((b) => b.modeTag === 'swarm · w-prog-kill');
    assert.equal(wPk.status, 'blocked');
    assert.equal(wPk.statusLabel, 'Swarm 已终止');

    const wPr = branches.find((b) => b.modeTag === 'swarm · w-prog-run');
    assert.equal(wPr.status, 'running');
    assert.equal(wPr.statusLabel, 'Swarm 执行中');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Astra R2 regressions: mixed explicit id vs row fallback key isolation and chained dual legal wrapper scripts', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-r2-reg-'));
  try {
    const brainDir = path.join(tmpRoot, 'brain');
    const apiDir = path.join(tmpRoot, 'api');
    const scriptsDir = path.join(tmpRoot, 'scripts');
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(apiDir, { recursive: true });
    fs.mkdirSync(scriptsDir, { recursive: true });

    const ydWrapPy = path.join(scriptsDir, 'yd_wrap_r2.py');
    const dlWrapPy = path.join(scriptsDir, 'dl_wrap_r2.py');
    fs.writeFileSync(ydWrapPy, 'import legal_db_client\nlegal_db_client.call_yd("search")\n', 'utf8');
    fs.writeFileSync(dlWrapPy, 'import legal_db_client\nlegal_db_client.call_deli("search")\n', 'utf8');

    // Row 0 has explicit id: 1; Row 1 has NO id/event_id (row index fallback = 1) -> must NOT collide!
    fs.writeFileSync(
      path.join(apiDir, 'bailian_ledger.jsonl'),
      [
        JSON.stringify({ id: 1, ts: '2026-12-18T12:00:02+08:00', provider: 'bailian', model: 'qwen4-max', cost_cny: 0.4 }),
        JSON.stringify({ ts: '2026-12-18T12:00:03+08:00', provider: 'bailian', model: 'qwen4-max', cost_cny: 0.6 })
      ].join('\n') + '\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(apiDir, 'legal_db_ledger.jsonl'),
      [
        JSON.stringify({ event_id: 'r2_yd_1', event_type: 'call', ts: '2026-12-18T12:01:02+08:00', provider: 'yuandian', points_used: 20 }),
        JSON.stringify({ event_id: 'r2_dl_1', event_type: 'call', ts: '2026-12-18T12:01:03+08:00', provider: 'deli', points_used: 35 })
      ].join('\n') + '\n',
      'utf8'
    );

    const loaded = loadLedgers(apiDir);
    const blKeys = loaded.filter((r) => r._family === 'bailian').map((r) => r._ledgerKey);
    assert.deepEqual(blKeys, ['bailian:id:1', 'bailian:row:1']);

    const convId = 'conv_r2_regressions';
    fs.mkdirSync(path.join(brainDir, convId, '.system_generated', 'logs'), { recursive: true });
    const steps = [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-18T12:00:00+08:00', content: 'R2 regression checks' },
      ...makePlannerCmdStep(1, '2026-12-18T12:00:00+08:00', 'python bailian_client.py ask --model qwen4-max --prompt "hi"', 'Command exited with code 0.'),
      ...makePlannerCmdStep(3, '2026-12-18T12:01:00+08:00', `python "${ydWrapPy}"; python "${dlWrapPy}"`, 'Command exited with code 0.')
    ];
    fs.writeFileSync(
      path.join(brainDir, convId, '.system_generated', 'logs', 'transcript.jsonl'),
      steps.map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    const tl = parseConversationTimeline(convId, {
      brainDir,
      apiDataDir: apiDir,
      lineagePath: path.join(tmpRoot, 'lineage.json'),
      summariesDbPath: path.join(tmpRoot, 'summaries.db')
    });
    const branches = tl.nodes.flatMap((n) => n.branches || []);

    // Both Bailian rows must be billed (0.4 + 0.6 = 1.0)
    assert.equal(tl.summary.totalCostCny, 1.0);
    assert.equal(branches[0].costText, '¥1.00 (2笔)');

    // Chained yd + dl wrappers must merge into 元典 / 得理法律库 and sum 20 + 35 = 55 points
    assert.equal(branches[1].providerLabel, '元典 / 得理法律库');
    assert.equal(branches[1].laneLabel, '元典 / 得理法律库');
    assert.equal(branches[1].costText, '55 积分 (2笔)');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Astra R3 regressions: non-legal wrapper + yuandian wrapper does not widen scope to deli, and standalone bailian wrapper ignores legal ledger', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-r3-reg-'));
  try {
    const brainDir = path.join(tmpRoot, 'brain');
    const apiDir = path.join(tmpRoot, 'api');
    const scriptsDir = path.join(tmpRoot, 'scripts');
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(apiDir, { recursive: true });
    fs.mkdirSync(scriptsDir, { recursive: true });

    const blWrapPy = path.join(scriptsDir, 'bl_wrap_r3.py');
    const ydWrapPy = path.join(scriptsDir, 'yd_wrap_r3.py');
    fs.writeFileSync(blWrapPy, 'import bailian_client\nbailian_client.ask("hi")\n', 'utf8');
    fs.writeFileSync(ydWrapPy, 'import legal_db_client\nlegal_db_client.call_yd("search")\n', 'utf8');

    fs.writeFileSync(
      path.join(apiDir, 'bailian_ledger.jsonl'),
      [
        JSON.stringify({ id: 'bl_r3_1', ts: '2026-12-18T13:00:02+08:00', provider: 'bailian', model: 'qwen4-max', cost_cny: 0.75 }),
        JSON.stringify({ id: 'bl_r3_2', ts: '2026-12-18T13:02:02+08:00', provider: 'bailian', model: 'qwen4-max', cost_cny: 0.25 })
      ].join('\n') + '\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(apiDir, 'legal_db_ledger.jsonl'),
      [
        JSON.stringify({ event_id: 'r3_yd_1', event_type: 'call', ts: '2026-12-18T13:00:03+08:00', provider: 'yuandian', points_used: 20 }),
        JSON.stringify({ event_id: 'r3_dl_1', event_type: 'call', ts: '2026-12-18T13:00:04+08:00', provider: 'deli', points_used: 45 }),
        JSON.stringify({ event_id: 'r3_dl_2', event_type: 'call', ts: '2026-12-18T13:02:03+08:00', provider: 'deli', points_used: 18 })
      ].join('\n') + '\n',
      'utf8'
    );

    const convId = 'conv_r3_regressions';
    fs.mkdirSync(path.join(brainDir, convId, '.system_generated', 'logs'), { recursive: true });
    const steps = [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-18T13:00:00+08:00', content: 'R3 regression checks' },
      // 1. Chained Bailian wrapper + Yuandian-only wrapper while Deli record exists in same window
      ...makePlannerCmdStep(1, '2026-12-18T13:00:00+08:00', `python "${blWrapPy}"; python "${ydWrapPy}"`, 'Command exited with code 0.'),
      // 2. Standalone Bailian wrapper while Deli record exists in same window
      ...makePlannerCmdStep(3, '2026-12-18T13:02:00+08:00', `python "${blWrapPy}"`, 'Command exited with code 0.')
    ];
    fs.writeFileSync(
      path.join(brainDir, convId, '.system_generated', 'logs', 'transcript.jsonl'),
      steps.map((o) => JSON.stringify(o)).join('\n') + '\n',
      'utf8'
    );

    const tl = parseConversationTimeline(convId, {
      brainDir,
      apiDataDir: apiDir,
      lineagePath: path.join(tmpRoot, 'lineage.json'),
      summariesDbPath: path.join(tmpRoot, 'summaries.db')
    });
    const branches = tl.nodes.flatMap((n) => n.branches || []);

    // Total cash: 0.75 + 0.25 = 1.00
    assert.equal(tl.summary.totalCostCny, 1.0);

    // Branch 0: Qwen4-Max / 元典法律库, must include ¥0.75 and + 20积分, and NEVER absorb Deli's 45 points
    assert.equal(branches[0].providerLabel, 'Qwen4-Max / 元典法律库');
    assert.match(branches[0].costText, /¥0\.75/);
    assert.match(branches[0].costText, /\+ 20积分/);
    assert.doesNotMatch(branches[0].costText, /65|45/);

    // Branch 1: standalone Bailian wrapper must only bill ¥0.25 and NEVER absorb Deli's 18 points
    assert.equal(branches[1].providerLabel, 'Qwen4-Max');
    assert.equal(branches[1].costText, '¥0.25');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
