import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  isHelpOrDryRunInvocation,
  isSelfParserPath,
  hasSymlinkInChain,
  safeReadScriptHeadCached
} from '../lib/command-detect.mjs';
import { classifyBranchTool, classifyAsyncYieldTool } from '../hooks/timeline-nudge.mjs';
import { parseConversationTimeline } from '../parser.mjs';
import { ROOT_DIR, waitForChildExit } from './helpers.mjs';

test('Spec 6.7: timeline-nudge.mjs mutes auto nudges by default while silently recording active-conv.json', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-spec6-nudge-'));
  const hookScript = path.join(ROOT_DIR, 'hooks', 'timeline-nudge.mjs');
  const transcriptPath = path.join(tmpDir, 'transcript.jsonl');
  fs.writeFileSync(transcriptPath, '{"stepIndex":0,"type":"USER_INPUT","content":"你好"}\n', 'utf8');

  const runHook = (payload, extraEnv = {}) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [hookScript], {
      env: { ...process.env, PLUGIN_DATA: tmpDir, AGY_TIMELINE_ENABLE_AUTO_NUDGE: '', ...extraEnv },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let out = '';
    child.stdout.on('data', (c) => { out += c; });
    child.on('error', reject);
    child.on('exit', (code) => resolve({ code, out: out.trim() }));
    child.stdin.write(payload);
    child.stdin.end();
  });

  try {
    // 1. Human first turn with go keyword + BOM: returns {} silently, writes active-conv.json, no nudge-state
    const r1 = await runHook('\uFEFF' + JSON.stringify({
      hookEventName: 'PreInvocation',
      conversationId: 'conv-spec6-human-1234',
      invocationNum: 0,
      lastUserInput: '开工',
      transcriptPath
    }));
    assert.equal(r1.code, 0);
    assert.equal(r1.out, '{}');
    const activeConv = JSON.parse(fs.readFileSync(path.join(tmpDir, 'active-conv.json'), 'utf8'));
    assert.equal(activeConv.conversationId, 'conv-spec6-human-1234');
    assert.equal(fs.existsSync(path.join(tmpDir, 'nudge-state')), false, 'muted hook must not create nudge-state');

    // 2. Background auto prompt does NOT overwrite active-conv.json
    const r2 = await runHook(JSON.stringify({
      hookEventName: 'PreInvocation',
      conversationId: 'conv-spec6-bg-567890',
      invocationNum: 0,
      lastUserInput: '[定时任务] 每日巡检汇总',
      transcriptPath
    }));
    assert.equal(r2.out, '{}');
    assert.equal(JSON.parse(fs.readFileSync(path.join(tmpDir, 'active-conv.json'), 'utf8')).conversationId, 'conv-spec6-human-1234');

    // 3. PostToolUse returns {} silently
    const r3 = await runHook(JSON.stringify({
      hookEventName: 'PostToolUse',
      conversationId: 'conv-spec6-human-1234',
      toolName: 'open_timeline',
      transcriptPath
    }));
    assert.equal(r3.out, '{}');

    // 4. Opt-in debug env AGY_TIMELINE_ENABLE_AUTO_NUDGE=1 re-enables legacy nudge output
    const r4 = await runHook(JSON.stringify({
      hookEventName: 'PreInvocation',
      conversationId: 'conv-spec6-debug-1234',
      invocationNum: 0,
      lastUserInput: '开工',
      transcriptPath
    }), { AGY_TIMELINE_ENABLE_AUTO_NUDGE: '1' });
    assert.equal(r4.code, 0);
    assert.notEqual(r4.out, '{}', 'debug flag must restore legacy prompt injection');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('lib/command-detect.mjs and hooks/timeline-nudge.mjs unify --dry_run, -DryRun, and -WhatIf dry-run detection', () => {
  for (const seg of [
    'python gpt_relay_client.py ask --help',
    'python gpt_relay_client.py -h',
    'python gpt_relay_client.py --version',
    'python gpt_relay_client.py ask --dry-run --prompt "hi"',
    'python gpt_relay_client.py ask --dry_run --prompt "hi"',
    'python gpt_relay_client.py ask -DryRun --prompt "hi"',
    'python gpt_relay_client.py ask -WhatIf --prompt "hi"',
    'python gpt_relay_client.py ask -dryrun --prompt "hi"',
    'python gpt_relay_client.py ask -whatif --prompt "hi"'
  ]) {
    assert.equal(isHelpOrDryRunInvocation(seg), true, `expected dry-run/help match for: ${seg}`);
  }

  for (const seg of [
    'python gpt_relay_client.py ask --prompt "hi"',
    'python gpt_relay_client.py ask --prompt "--dry_run -DryRun -WhatIf"',
    "python gpt_relay_client.py ask --prompt '--dry_run -WhatIf'"
  ]) {
    assert.equal(isHelpOrDryRunInvocation(seg), false, `expected non-dry-run for: ${seg}`);
  }

  assert.equal(isHelpOrDryRunInvocation('python gpt_relay_client.py ask --dry-run', { includePowerShellDryRun: false }), true);
  assert.equal(isHelpOrDryRunInvocation('python gpt_relay_client.py ask --dry_run', { includePowerShellDryRun: false }), false);
  assert.equal(isHelpOrDryRunInvocation('python gpt_relay_client.py ask -DryRun', { includePowerShellDryRun: false }), false);
  assert.equal(isHelpOrDryRunInvocation('python gpt_relay_client.py ask -WhatIf', { includePowerShellDryRun: false }), false);

  for (const cmd of [
    'python gpt_relay_client.py ask --dry_run --prompt "hi"',
    'python gpt_relay_client.py ask -DryRun --prompt "hi"',
    'python gpt_relay_client.py ask -WhatIf --prompt "hi"'
  ]) {
    const tc = { name: 'run_command', args: { CommandLine: cmd, toolSummary: 'dry run' } };
    assert.equal(classifyBranchTool(tc), '', `classifyBranchTool must skip: ${cmd}`);
    assert.equal(
      classifyAsyncYieldTool(tc, { status: 'DONE', content: 'ok' }),
      '',
      `classifyAsyncYieldTool must skip DONE: ${cmd}`
    );
    assert.equal(
      classifyAsyncYieldTool(tc, { status: 'RUNNING', content: 'Tool is running as a background task with task id: dry-1' }),
      '后台任务',
      `classifyAsyncYieldTool must not label dry-run as direct API: ${cmd}`
    );
  }

  const realTc = { name: 'run_command', args: { CommandLine: 'python gpt_relay_client.py ask --prompt "hi"', toolSummary: 'real call' } };
  assert.equal(classifyBranchTool(realTc), 'GPT 直连 API', 'non-dry-run direct API call must still classify');
  assert.equal(
    classifyAsyncYieldTool(realTc, { status: 'RUNNING', content: 'Tool is running as a background task with task id: real-1' }),
    'GPT 直连 API',
    'non-dry-run running direct API call must keep API label'
  );

  // Pin run_paper_qa.py --mode format-only (without --vision-review) as non-branch in both hook and parser
  const formatOnlyCmd = 'python run_paper_qa.py --mode format-only --docx sample.docx';
  const formatOnlyTc = { name: 'run_command', args: { CommandLine: formatOnlyCmd, toolSummary: 'format check' } };
  assert.equal(classifyBranchTool(formatOnlyTc), '', 'format-only paper QA must not trigger branch label');
  const tmpQa = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-paper-qa-fmt-'));
  try {
    const brainDir = path.join(tmpQa, 'brain');
    const convId = 'conv_paper_qa_fmt_0001';
    const logDir = path.join(brainDir, convId, '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const steps = [
      { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-22T01:00:00Z', content: '检查版式' },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: '2026-12-22T01:00:05Z',
        model: 'gemini-4-neon',
        tool_calls: [{ id: 'tc_fmt', name: 'run_command', args: { CommandLine: formatOnlyCmd, toolSummary: 'format check' } }]
      },
      { type: 'GENERIC', step_index: 2, created_at: '2026-12-22T01:00:06Z', status: 'DONE', content: 'ok' }
    ];
    fs.writeFileSync(path.join(logDir, 'transcript.jsonl'), steps.map((s) => JSON.stringify(s)).join('\n') + '\n', 'utf8');
    const tl = parseConversationTimeline(convId, {
      brainDir,
      apiDataDir: path.join(tmpQa, 'api'),
      summariesDbPath: path.join(tmpQa, 'missing.db'),
      lineagePath: path.join(tmpQa, 'missing-lineage.json'),
      activeHintPath: path.join(tmpQa, 'missing-hint.json'),
      nowMs: Date.parse('2026-12-22T01:00:10Z')
    });
    const branchCount = (tl.nodes || []).reduce((acc, n) => acc + ((n.branches || []).length), 0);
    assert.equal(branchCount, 0, 'format-only run_paper_qa.py must produce 0 branches without falling through');
  } finally {
    fs.rmSync(tmpQa, { recursive: true, force: true });
  }
});

test('isSelfParserPath anchors to package root independent of cwd and rejects symlink/junction chains without realpath erasure', () => {
  const origCwd = process.cwd();
  try {
    process.chdir(os.tmpdir());
    assert.equal(isSelfParserPath(path.join(ROOT_DIR, 'parser.mjs')), true);
    assert.equal(isSelfParserPath(path.join(ROOT_DIR, 'lib', 'command-detect.mjs')), true);
    assert.equal(isSelfParserPath(path.join(ROOT_DIR, 'parser', 'sources.mjs')), true);
    assert.equal(isSelfParserPath(path.join(ROOT_DIR, 'parser', 'branches.mjs')), true);

    assert.equal(isSelfParserPath(path.join(ROOT_DIR, 'server.mjs')), false);
    assert.equal(isSelfParserPath(path.join(os.tmpdir(), 'parser.mjs')), false);
    assert.equal(isSelfParserPath(''), false);
    assert.equal(isSelfParserPath(null), false);
  } finally {
    process.chdir(origCwd);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-symlink-test-'));
  const linkDir = path.join(tmpDir, 'parser-junction');
  let linkCreated = false;
  try {
    fs.symlinkSync(
      path.join(ROOT_DIR, 'parser'),
      linkDir,
      process.platform === 'win32' ? 'junction' : 'dir'
    );
    linkCreated = true;
    const throughLink = path.join(linkDir, 'sources.mjs');
    assert.equal(hasSymlinkInChain(throughLink), true, 'junction/symlink chain must be detected');
    assert.equal(isSelfParserPath(throughLink), false, 'isSelfParserPath must reject junction/symlink before realpath');
    assert.equal(safeReadScriptHeadCached(throughLink), null, 'safeReadScriptHeadCached must reject junction/symlink');
  } finally {
    // SAFETY: always unlink the junction/symlink FIRST so recursive rm never follows into ROOT_DIR/parser
    if (linkCreated) {
      try {
        fs.unlinkSync(linkDir);
      } catch {
        fs.rmdirSync(linkDir);
      }
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Tier-B 4-layer ESM DAG has zero circular imports, zero reverse imports to parser.mjs, and exact 15 function exports', async () => {
  const rank = {
    'lib/command-detect.mjs': 0,
    'parser/sources.mjs': 0,
    'parser/text.mjs': 0,
    'parser/subagents.mjs': 1,
    'hooks/timeline-nudge.mjs': 1,
    'parser/branches.mjs': 2,
    'parser.mjs': 3
  };
  const files = Object.keys(rank);
  const graph = new Map();
  const re = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;

  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT_DIR, f), 'utf8');
    const deps = [];
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(src)) !== null) {
      const spec = m[1];
      if (spec.startsWith('node:')) continue;
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(f), spec));
      deps.push(resolved);
      assert.notEqual(resolved, 'parser.mjs', `FORBIDDEN reverse import of parser.mjs from ${f}`);
      assert.ok(resolved in rank, `Unexpected internal dependency ${resolved} from ${f}`);
      assert.ok(rank[f] > rank[resolved], `LAYER VIOLATION: ${f} (L${rank[f]}) -> ${resolved} (L${rank[resolved]})`);
    }
    graph.set(f, deps);
  }

  const state = new Map();
  let cycles = 0;
  const dfs = (u) => {
    state.set(u, 1);
    for (const v of graph.get(u) || []) {
      if (state.get(v) === 1) cycles++;
      else if (!state.get(v)) dfs(v);
    }
    state.set(u, 2);
  };
  for (const f of files) if (!state.get(f)) dfs(f);
  assert.equal(cycles, 0, 'DAG must have zero cycles');

  const mod = await import(pathToFileURL(path.join(ROOT_DIR, 'parser.mjs')).href);
  const expectedExports = [
    'buildLineageChain',
    'buildPlainBrief',
    'getConversationSignature',
    'getConversationSignatureDetails',
    'getSharedDataSignature',
    'isHandoffBranch',
    'isValidConvId',
    'listRecentConversations',
    'loadConversationSummaries',
    'loadLedgers',
    'loadLineage',
    'loadNormalizedTranscriptSteps',
    'normalizeRewoundSteps',
    'parseConversationTimeline',
    'readActiveConversationHint'
  ];
  assert.deepEqual(Object.keys(mod).sort(), expectedExports);
  for (const k of expectedExports) {
    assert.equal(typeof mod[k], 'function', `parser.mjs export ${k} must be a function`);
  }
});

test('deploy-plugin.ps1 deploys cleanly and rolls back overwritten and newly created files on mid-copy failure in isolated profile', async () => {
  if (process.platform !== 'win32') return;

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-deploy-test-'));
  const fakeSource = path.join(tmpRoot, 'src');
  const fakeProfile = path.join(tmpRoot, 'profile');
  const isolatedTemp = path.join(tmpRoot, 'temp');
  const configDir = path.join(fakeProfile, '.gemini', 'config');
  const pluginRoot = path.join(configDir, 'plugins', 'agy-timeline');
  const configPath = path.join(configDir, 'config.json');
  const lockTarget = path.join(pluginRoot, 'drawer', 'stop-drawer.ps1');
  const repoDistApp = path.join(ROOT_DIR, 'dist', 'app.html');
  const repoDistMtimeBefore = fs.existsSync(repoDistApp) ? fs.statSync(repoDistApp).mtimeMs : null;
  let holder = null;

  const spawnFileLockHolder = async (targetPath, shareMode) => {
    const lockScript = [
      '$ErrorActionPreference = "Stop"',
      `$fs = [IO.File]::Open($env:LOCK_PATH, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::${shareMode})`,
      'try {',
      '  [Console]::Out.WriteLine("LOCKED")',
      '  [Console]::Out.Flush()',
      '  [void][Console]::In.ReadLine()',
      '} finally {',
      '  $fs.Dispose()',
      '}'
    ].join('; ');

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-NonInteractive', '-Command', lockScript],
      {
        env: { ...process.env, LOCK_PATH: targetPath },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      }
    );

    try {
      await new Promise((resolve, reject) => {
        let buf = '';
        let errBuf = '';
        let settled = false;
        const finish = (fn, arg) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          child.stdout.off('data', onStdout);
          child.stderr.off('data', onStderr);
          child.off('error', onError);
          child.off('exit', onExit);
          fn(arg);
        };
        const timer = setTimeout(() => finish(reject, new Error(`Lock holder timed out. stderr=${errBuf}`)), 10000);
        const onStdout = (chunk) => {
          buf += chunk.toString('utf8');
          if (buf.includes('LOCKED')) finish(resolve);
        };
        const onStderr = (chunk) => { errBuf += chunk.toString('utf8'); };
        const onError = (err) => finish(reject, err);
        const onExit = (code) => {
          if (!buf.includes('LOCKED')) {
            finish(reject, new Error(`Lock holder exited early (code=${code}): ${errBuf}`));
          }
        };
        child.stdout.on('data', onStdout);
        child.stderr.on('data', onStderr);
        child.once('error', onError);
        child.once('exit', onExit);
      });
    } catch (err) {
      if (child.exitCode === null) {
        try { child.kill(); } catch {}
      }
      throw err;
    }

    return child;
  };

  try {
    fs.mkdirSync(fakeSource, { recursive: true });
    for (const relFile of [
      'deploy-plugin.ps1',
      'parser.mjs',
      'summarizer.mjs',
      'server.mjs',
      'index.html',
      'styles.css',
      'app.js',
      'mock-data.js'
    ]) {
      fs.copyFileSync(path.join(ROOT_DIR, relFile), path.join(fakeSource, relFile));
    }
    for (const relDir of [
      'assets',
      'diag',
      'drawer',
      'hooks',
      'lib',
      'mcp',
      'parser',
      'plugin-manifest',
      'scripts',
      'skills'
    ]) {
      fs.cpSync(path.join(ROOT_DIR, relDir), path.join(fakeSource, relDir), { recursive: true });
    }

    fs.mkdirSync(isolatedTemp, { recursive: true });
    fs.mkdirSync(path.join(pluginRoot, 'lib'), { recursive: true });
    fs.mkdirSync(path.join(pluginRoot, 'drawer'), { recursive: true });

    const sentinelConfig = '{"sentinel":"do-not-touch"}';
    const oldPluginJson = '{"name":"agy-timeline","version":"0.4.2-old"}';
    const oldParser = '// OLD_PARSER_SENTINEL';
    const oldLib = '// OLD_LIB_SENTINEL';
    const lockedStopPs1 = '// LOCKED_TARGET_SENTINEL';

    fs.writeFileSync(configPath, sentinelConfig, 'utf8');
    fs.writeFileSync(path.join(pluginRoot, 'plugin.json'), oldPluginJson, 'utf8');
    fs.writeFileSync(path.join(pluginRoot, 'lib', 'command-detect.mjs'), oldLib, 'utf8');
    fs.writeFileSync(lockTarget, lockedStopPs1, 'utf8');

    const isolatedEnv = {
      ...process.env,
      USERPROFILE: fakeProfile,
      TEMP: isolatedTemp,
      TMP: isolatedTemp,
      ANTIGRAVITY_CSRF_TOKEN: ''
    };
    const isolatedDeployScript = path.join(fakeSource, 'deploy-plugin.ps1');

    // Sub-case 1: Precheck rejects existing destination directory (e.g. parser.mjs as a dir)
    const dirTarget = path.join(pluginRoot, 'parser.mjs');
    fs.mkdirSync(dirTarget, { recursive: true });
    const dirTargetRes = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-NonInteractive', '-File', isolatedDeployScript],
      { env: isolatedEnv, encoding: 'utf8', windowsHide: true, timeout: 30000 }
    );
    assert.notEqual(dirTargetRes.status, 0, 'deploy-plugin.ps1 must reject non-leaf existing target directory');
    assert.equal(fs.statSync(dirTarget).isDirectory(), true, 'pre-existing directory must remain a directory');
    assert.deepEqual(fs.readdirSync(dirTarget), [], 'no file may be copied into pre-existing directory');
    assert.equal(fs.readFileSync(path.join(pluginRoot, 'plugin.json'), 'utf8'), oldPluginJson, 'plugin.json must remain untouched on precheck failure');
    assert.deepEqual(
      fs.readdirSync(isolatedTemp).filter((n) => n.startsWith('agy-timeline-deploy-bak-')),
      [],
      'no backup dir should be created on precheck failure'
    );
    fs.rmdirSync(dirTarget);
    fs.writeFileSync(path.join(pluginRoot, 'parser.mjs'), oldParser, 'utf8');

    // Sub-case 2: Clean rollback with FileShare.None (backup fails before copy, earlier files restore, backup dir deleted)
    holder = await spawnFileLockHolder(lockTarget, 'None');
    const failRes = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-NonInteractive', '-File', isolatedDeployScript],
      { env: isolatedEnv, encoding: 'utf8', windowsHide: true, timeout: 30000 }
    );
    holder.stdin.end('\n');
    await waitForChildExit(holder, 5000);
    holder = null;

    assert.notEqual(failRes.status, 0, 'deploy-plugin.ps1 must fail when target file is locked');
    assert.equal(fs.readFileSync(path.join(pluginRoot, 'plugin.json'), 'utf8'), oldPluginJson, 'plugin.json must roll back');
    assert.equal(fs.readFileSync(path.join(pluginRoot, 'parser.mjs'), 'utf8'), oldParser, 'parser.mjs must roll back');
    assert.equal(fs.readFileSync(path.join(pluginRoot, 'lib', 'command-detect.mjs'), 'utf8'), oldLib, 'lib/command-detect.mjs must roll back');
    assert.equal(fs.readFileSync(lockTarget, 'utf8'), lockedStopPs1, 'locked stop-drawer.ps1 must stay untouched');
    assert.equal(fs.existsSync(path.join(pluginRoot, 'parser', 'branches.mjs')), false, 'newly created parser/branches.mjs must be removed on rollback');
    assert.equal(fs.readFileSync(configPath, 'utf8'), sentinelConfig, 'config.json must never be modified');
    const leftoverBakAfterFail = fs.readdirSync(isolatedTemp).filter((n) => n.startsWith('agy-timeline-deploy-bak-'));
    assert.deepEqual(leftoverBakAfterFail, [], 'backup temp dir must be cleaned after clean rollback');

    // Sub-case 3: Partial rollback failure with FileShare.Read MUST preserve $BackupRoot and warn
    holder = await spawnFileLockHolder(lockTarget, 'Read');
    const partialFailCmd = `[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); & '${isolatedDeployScript.replace(/'/g, "''")}'`;
    const partialFailRes = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-NonInteractive', '-Command', partialFailCmd],
      { env: isolatedEnv, encoding: 'utf8', windowsHide: true, timeout: 30000 }
    );
    holder.stdin.end('\n');
    await waitForChildExit(holder, 5000);
    holder = null;

    assert.notEqual(partialFailRes.status, 0, 'deploy-plugin.ps1 must fail when target file blocks write');
    assert.equal(fs.readFileSync(path.join(pluginRoot, 'plugin.json'), 'utf8'), oldPluginJson, 'earlier plugin.json must still roll back');
    assert.equal(fs.readFileSync(path.join(pluginRoot, 'parser.mjs'), 'utf8'), oldParser, 'earlier parser.mjs must still roll back');
    assert.equal(fs.readFileSync(path.join(pluginRoot, 'lib', 'command-detect.mjs'), 'utf8'), oldLib, 'earlier lib/command-detect.mjs must still roll back');
    assert.equal(fs.existsSync(path.join(pluginRoot, 'parser', 'branches.mjs')), false, 'newly created parser/branches.mjs must be removed on partial rollback');
    assert.equal(fs.readFileSync(configPath, 'utf8'), sentinelConfig, 'config.json must never be modified');
    const preservedBaks = fs.readdirSync(isolatedTemp).filter((n) => n.startsWith('agy-timeline-deploy-bak-'));
    assert.equal(preservedBaks.length, 1, 'backup dir must be preserved when any rollback step fails');
    const preservedBakDir = path.join(isolatedTemp, preservedBaks[0]);
    assert.ok(fs.readdirSync(preservedBakDir).length > 0, 'preserved backup dir must contain backed-up files');
    const flatPartialOut = `${partialFailRes.stdout}\n${partialFailRes.stderr}`.replace(/\r?\n/g, '');
    assert.match(flatPartialOut, /已保留备份目录/, 'warning must mention preserved backup directory');
    assert.ok(flatPartialOut.includes(preservedBaks[0]), 'warning must include preserved backup directory name');
    fs.rmSync(preservedBakDir, { recursive: true, force: true });

    // Sub-case 4: Clean deploy with legacy sidecars/timeline planted
    const legacyDir = path.join(pluginRoot, 'sidecars', 'timeline');
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(path.join(legacyDir, 'sidecar.json'), '{"legacy":true}', 'utf8');

    const okRes = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-NonInteractive', '-File', isolatedDeployScript],
      { env: isolatedEnv, encoding: 'utf8', windowsHide: true, timeout: 30000 }
    );
    assert.equal(okRes.status, 0, `clean deploy must succeed: ${okRes.stderr || okRes.stdout}`);

    const byteChecks = [
      ['lib/command-detect.mjs', 'lib/command-detect.mjs'],
      ['parser/sources.mjs', 'parser/sources.mjs'],
      ['parser/branches.mjs', 'parser/branches.mjs'],
      ['parser.mjs', 'parser.mjs'],
      ['hooks/timeline-nudge.mjs', 'hooks/timeline-nudge.mjs'],
      ['plugin-manifest/sidecar.json', 'sidecars/drawer/sidecar.json']
    ];
    for (const [srcRel, dstRel] of byteChecks) {
      const srcBuf = fs.readFileSync(path.join(fakeSource, srcRel));
      const dstBuf = fs.readFileSync(path.join(pluginRoot, dstRel));
      assert.equal(dstBuf.equals(srcBuf), true, `deployed ${dstRel} must match fakeSource ${srcRel} byte-for-byte`);
    }
    assert.equal(fs.existsSync(legacyDir), false, 'legacy sidecars/timeline must be removed');
    assert.equal(fs.readFileSync(configPath, 'utf8'), sentinelConfig, 'config.json must stay untouched after clean deploy');
    const leftoverBakAfterOk = fs.readdirSync(isolatedTemp).filter((n) => n.startsWith('agy-timeline-deploy-bak-'));
    assert.deepEqual(leftoverBakAfterOk, [], 'backup temp dir must be cleaned after clean deploy');

    // Confirm real repo dist/ was never rebuilt/touched by the isolated deploy test
    const repoDistMtimeAfter = fs.existsSync(repoDistApp) ? fs.statSync(repoDistApp).mtimeMs : null;
    assert.equal(repoDistMtimeAfter, repoDistMtimeBefore, 'isolated deploy test must not modify repo dist/app.html');
  } finally {
    if (holder && holder.exitCode === null) {
      try { holder.kill(); } catch {}
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('portable path resolution respects env > BOM settings.json > generic fallback and survives malformed settings', async () => {
  const {
    readPluginSettings,
    resolveDefaultApiDataDir,
    resolveDefaultScratchParent,
    resolvePluginDataDir,
    resolvePluginSettingsPath
  } = await import(pathToFileURL(path.join(ROOT_DIR, 'parser', 'sources.mjs')).href);
  const { resolveCapturesDir } = await import(pathToFileURL(path.join(ROOT_DIR, 'server.mjs')).href);
  const { createSummarizer } = await import(pathToFileURL(path.join(ROOT_DIR, 'summarizer.mjs')).href);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-portable-'));
  try {
    const fakeHome = path.join(tmpRoot, 'home');
    const customPluginData = path.join(tmpRoot, 'plugin-data');
    const settingsDir = path.join(tmpRoot, 'cfg');
    const settingsPath = path.join(settingsDir, 'settings.json');
    const cfgApiDir = path.join(tmpRoot, 'cfg-ledgers');
    const cfgScratchDir = path.join(tmpRoot, 'cfg-scratch');
    const envApiDir = path.join(tmpRoot, 'env-ledgers');
    const envScratchDir = path.join(tmpRoot, 'env-scratch');
    const fakeOffloadPy = path.join(tmpRoot, 'offload-py.exe');
    const fakeOffloadScript = path.join(tmpRoot, 'offload.py');
    const envOffloadPy = path.join(tmpRoot, 'env-py.exe');
    const envOffloadScript = path.join(tmpRoot, 'env-offload.py');
    const cacheFile = path.join(tmpRoot, 'cache.json');

    fs.mkdirSync(settingsDir, { recursive: true });
    fs.mkdirSync(cfgScratchDir, { recursive: true });
    fs.mkdirSync(envScratchDir, { recursive: true });
    fs.writeFileSync(fakeOffloadPy, 'stub', 'utf8');
    fs.writeFileSync(fakeOffloadScript, 'stub', 'utf8');
    fs.writeFileSync(envOffloadPy, 'stub', 'utf8');
    fs.writeFileSync(envOffloadScript, 'stub', 'utf8');

    // 1. Generic fallback when neither env nor settings.json is set
    const baseEnv = {
      USERPROFILE: fakeHome,
      HOME: fakeHome,
      PLUGIN_DATA: '',
      AGY_TIMELINE_SETTINGS_PATH: path.join(tmpRoot, 'missing-settings.json'),
      AGY_TIMELINE_API_DATA_DIR: '',
      AGY_TIMELINE_SCRATCH_DIR: '',
      AGY_TIMELINE_CAPTURES_DIR: '',
      AGY_TIMELINE_OFFLOAD_PYTHON: '',
      AGY_TIMELINE_OFFLOAD_SCRIPT: '',
      GEMINI_API_KEY: ''
    };
    assert.equal(resolvePluginDataDir(baseEnv), path.join(fakeHome, '.gemini', 'antigravity', 'plugin_data', 'agy-timeline'));
    assert.equal(resolvePluginSettingsPath({ ...baseEnv, AGY_TIMELINE_SETTINGS_PATH: '' }), path.join(resolvePluginDataDir(baseEnv), 'settings.json'));
    assert.equal(resolvePluginDataDir({ ...baseEnv, PLUGIN_DATA: customPluginData }), path.resolve(customPluginData));
    assert.equal(resolveDefaultApiDataDir(baseEnv), path.join(resolvePluginDataDir(baseEnv), 'ledgers'));
    assert.equal(resolveDefaultScratchParent(baseEnv), '');
    assert.equal(resolveCapturesDir({}, baseEnv), path.join(os.tmpdir(), 'agy-timeline-captures'));
    assert.equal(createSummarizer({ env: baseEnv, cachePath: cacheFile }).isAvailable(), false);

    // 2. UTF-8 BOM settings.json takes precedence over generic defaults
    fs.writeFileSync(
      settingsPath,
      `\uFEFF${JSON.stringify({
        apiDataDir: './relative-ledgers',
        scratchDir: cfgScratchDir,
        offloadPython: fakeOffloadPy,
        offloadScript: fakeOffloadScript,
        ignoredKey: 'should-not-leak'
      }, null, 2)}`,
      'utf8'
    );
    const settingsEnv = { ...baseEnv, AGY_TIMELINE_SETTINGS_PATH: settingsPath };
    const loaded = readPluginSettings(settingsEnv);
    assert.equal(loaded.apiDataDir, path.resolve(settingsDir, './relative-ledgers'));
    assert.equal(loaded.scratchDir, path.resolve(cfgScratchDir));
    assert.equal(Object.prototype.hasOwnProperty.call(loaded, 'ignoredKey'), false);
    assert.equal(resolveDefaultApiDataDir(settingsEnv), path.resolve(settingsDir, './relative-ledgers'));
    assert.equal(resolveDefaultScratchParent(settingsEnv), path.resolve(cfgScratchDir));
    assert.equal(resolveCapturesDir({}, settingsEnv), path.join(path.resolve(cfgScratchDir), 'timeline-captures'));
    assert.equal(createSummarizer({ env: settingsEnv, cachePath: cacheFile }).isAvailable(), true);

    // 3. Explicit env vars and options override settings.json
    const overrideEnv = {
      ...settingsEnv,
      AGY_TIMELINE_API_DATA_DIR: envApiDir,
      AGY_TIMELINE_SCRATCH_DIR: envScratchDir,
      AGY_TIMELINE_OFFLOAD_PYTHON: envOffloadPy,
      AGY_TIMELINE_OFFLOAD_SCRIPT: envOffloadScript
    };
    assert.equal(resolveDefaultApiDataDir(overrideEnv), path.resolve(envApiDir));
    assert.equal(resolveDefaultScratchParent(overrideEnv), path.resolve(envScratchDir));
    assert.equal(resolveCapturesDir({}, overrideEnv), path.join(path.resolve(envScratchDir), 'timeline-captures'));
    const explicitOptDir = path.join(tmpRoot, 'opt-captures');
    assert.equal(resolveCapturesDir({ capturesDir: explicitOptDir }, overrideEnv), path.resolve(explicitOptDir));

    // 4. Relative apiDataDir from settings.json with absolute path works cleanly
    fs.writeFileSync(settingsPath, JSON.stringify({ apiDataDir: cfgApiDir }), 'utf8');
    assert.equal(resolveDefaultApiDataDir(settingsEnv), path.resolve(cfgApiDir));

    // 5. Malformed settings.json falls back cleanly without throwing
    fs.writeFileSync(settingsPath, '{not-valid-json', 'utf8');
    assert.deepEqual(readPluginSettings(settingsEnv), {});
    assert.equal(resolveDefaultApiDataDir(settingsEnv), path.join(resolvePluginDataDir(settingsEnv), 'ledgers'));
    assert.equal(resolveCapturesDir({}, settingsEnv), path.join(os.tmpdir(), 'agy-timeline-captures'));

    // 6. Array root in settings.json falls back cleanly
    fs.writeFileSync(settingsPath, '["invalid"]', 'utf8');
    assert.deepEqual(readPluginSettings(settingsEnv), {});
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('scripts/privacy-scan.mjs blocks custom terms, paths, secrets, staged blobs, and UTF-16LE without leaking context', async (t) => {
  const { decodeBufferForScan, runPrivacyScan, scanContent } = await import(
    pathToFileURL(path.join(ROOT_DIR, 'scripts', 'privacy-scan.mjs')).href
  );

  // Use purely fictional terms & dynamic joins so this test file contains zero real names or secrets
  const fictionalOwner = 'ExampleOwnerName';
  const fictionalDocDir = 'D:\\MyPrivateDocs\\';
  const fakeApiKey = ['AI', 'za', 'FakeKey1234567890123'].join('');
  const fakeGhToken = ['gh', 'p_', '0123456789abcdef0123'].join('');
  const extraTerms = [fictionalOwner, fictionalDocDir];

  const nameHits = scanContent('src/demo.mjs', `const owner = "${fictionalOwner}";`, { extraTerms });
  assert.ok(nameHits.some((v) => v.ruleId === 'custom-privacy-term'), 'must flag configured custom term');

  const docHitsSingle = scanContent('src/demo.mjs', `const p = "${fictionalDocDir}note.txt";`, { extraTerms });
  const docHitsDouble = scanContent('src/demo.mjs', 'const p = "D:\\\\MyPrivateDocs\\\\note.txt";', { extraTerms });
  const docHitsSlash = scanContent('src/demo.mjs', 'const p = "D:/MyPrivateDocs/note.txt";', { extraTerms });
  assert.ok(docHitsSingle.some((v) => v.ruleId === 'custom-privacy-term'), 'must flag single-backslash private doc path');
  assert.ok(docHitsDouble.some((v) => v.ruleId === 'custom-privacy-term'), 'must flag JS-escaped double-backslash private doc path');
  assert.ok(docHitsSlash.some((v) => v.ruleId === 'custom-privacy-term'), 'must flag forward-slash private doc path');

  const userDirPrefix = ['C:', 'Users'].join('\\\\');
  const userHits = scanContent('src/demo.mjs', `const u = "${userDirPrefix}\\\\someone\\\\secret.txt";`);
  assert.ok(userHits.some((v) => v.ruleId === 'win-user-path'), 'must flag non-test user path');

  const testAllowHits = scanContent('diag/sample.test.mjs', `const u = "${userDirPrefix}\\\\Alice\\\\secret.txt";`);
  assert.equal(testAllowHits.length, 0, 'test file synthetic placeholder username should be allowed');

  const testBlockHits = scanContent('diag/sample.test.mjs', `const u = "${userDirPrefix}\\\\realperson\\\\secret.txt";`);
  assert.ok(testBlockHits.some((v) => v.ruleId === 'win-user-path'), 'test file must still block non-placeholder username');

  // Multiple hits on the same line must NEVER leak neighboring secrets or names in snippet/JSON
  const multiHits = scanContent(
    'src/demo.mjs',
    `const a="${fakeApiKey}", b="${fakeGhToken}", c="${fictionalOwner}";`,
    { extraTerms }
  );
  assert.equal(multiHits.filter((v) => v.ruleId === 'plaintext-secret').length, 2, 'must flag both plaintext secrets');
  assert.equal(multiHits.filter((v) => v.ruleId === 'custom-privacy-term').length, 1, 'must flag custom term on same line');
  const serializedHits = JSON.stringify(multiHits);
  assert.equal(serializedHits.includes(fakeApiKey), false, 'violation output must never echo raw API key');
  assert.equal(serializedHits.includes(fakeGhToken), false, 'violation output must never echo raw GitHub token');
  assert.equal(serializedHits.includes(fictionalOwner), false, 'violation output must never echo custom privacy term');
  assert.equal(serializedHits.includes('FakeKey'), false, 'violation output must never echo partial key fragment');

  // UTF-16LE BOM buffer (e.g. PS5.1 redirection) must be decoded and scanned, not skipped as binary
  const utf16Text = `const token = "${fakeGhToken}";\r\n`;
  const utf16Buf = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(utf16Text, 'utf16le')]);
  const decoded16 = decodeBufferForScan(utf16Buf, 'notes.txt');
  assert.equal(decoded16.kind, 'text');
  assert.equal(scanContent('notes.txt', decoded16.text).some((v) => v.ruleId === 'plaintext-secret'), true);

  // Unknown text file containing NUL bytes without UTF-16 BOM must fail-closed as unreadable
  const badNulBuf = Buffer.from([0x61, 0x00, 0x62, 0x00]);
  assert.equal(decodeBufferForScan(badNulBuf, 'mystery.txt').kind, 'unreadable');
  assert.equal(decodeBufferForScan(badNulBuf, 'media.png').kind, 'binary');

  const cleanHits = scanContent('src/demo.mjs', 'export function ok() { return "hello"; }', { extraTerms });
  assert.equal(cleanHits.length, 0, 'clean source must pass');

  // Staged index vs clean worktree check in an isolated temporary Git repository
  const tmpGit = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-scan-idx-'));
  try {
    spawnSync('git', ['init'], { cwd: tmpGit, windowsHide: true });
    const leakFile = path.join(tmpGit, 'leak.mjs');
    fs.writeFileSync(leakFile, `export const k = "${fakeApiKey}";\n`, 'utf8');
    spawnSync('git', ['add', 'leak.mjs'], { cwd: tmpGit, windowsHide: true });
    // Overwrite worktree with clean content while staged blob still has secret
    fs.writeFileSync(leakFile, 'export const k = "clean";\n', 'utf8');
    const idxReport = runPrivacyScan({ rootDir: tmpGit, extraTerms: [] });
    assert.equal(idxReport.ok, false, 'scanner must catch secret staged in git index even when worktree is clean');
    assert.equal(Object.prototype.hasOwnProperty.call(idxReport, 'rootDir'), false, 'report must omit rootDir');
    assert.equal(JSON.stringify(idxReport).includes(tmpGit), false, 'report JSON must not leak local repo path');
    assert.ok(
      idxReport.violations.some((v) => v.source === 'index' && v.ruleId === 'plaintext-secret'),
      'violation must report source=index'
    );
  } finally {
    fs.rmSync(tmpGit, { recursive: true, force: true });
  }

  // Verify real repository passes privacy-scan CLI cleanly (skip if downloaded as ZIP without .git)
  if (!fs.existsSync(path.join(ROOT_DIR, '.git'))) {
    t.skip('no .git directory in standalone ZIP copy');
    return;
  }
  const res = spawnSync(
    process.execPath,
    [path.join(ROOT_DIR, 'scripts', 'privacy-scan.mjs'), '--json'],
    { cwd: ROOT_DIR, encoding: 'utf8', windowsHide: true, timeout: 20000 }
  );
  assert.equal(res.status, 0, `privacy-scan.mjs must exit 0 on repo: ${res.stdout}\n${res.stderr}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(report, 'rootDir'), false, 'CLI JSON report must omit rootDir');
  assert.equal(res.stdout.includes(ROOT_DIR), false, 'CLI JSON report must not leak local workspace path');
  assert.ok(report.scannedCount > 40, `expected > 40 scanned files, got ${report.scannedCount}`);
  assert.equal(report.violations.length, 0, 'repo must have 0 privacy violations');
});
