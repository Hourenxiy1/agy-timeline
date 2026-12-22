import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const TEST_FILES = [
  'parser-swarm-new-api.test.mjs',
  'diag/diag.test.mjs',
  'drawer/drawer.test.mjs',
  'tests/app-ui.test.mjs',
  'tests/parser-regression.test.mjs',
  'tests/hooks-nudge.test.mjs'
];

// Canonical 66 baseline test names locked from Window 1 (pre-split)
const BASELINE_TEST_NAMES = [
  // parser-swarm-new-api.test.mjs (6)
  'parser.mjs parses Swarm lifecycle, Bailian cash ledger, and legal-db 4 entrypoints with strict points isolation',
  'styles.css and app.js render legal_db, Swarm Claude (without subagent lane override), and Bailian Qwen',
  'hooks/timeline-nudge.mjs accurately gates Swarm, Bailian, and legal-db tools',
  'Astra R1 regressions: ledger key namespace, call_yd scope isolation, board timestamp without workerMeta, non-terminal progress post, and chained launcher probe+search',
  'Astra R2 regressions: mixed explicit id vs row fallback key isolation and chained dual legal wrapper scripts',
  'Astra R3 regressions: non-legal wrapper + yuandian wrapper does not widen scope to deli, and standalone bailian wrapper ignores legal ledger',
  // diag/diag.test.mjs (9)
  '1. diag/tape.mjs: sanitization, safe filename whitelist, and pre-JSON NaN detection',
  '2. diag/diag-client.js: S1-S5 sentinels and non-false-positives',
  '3. parser.mjs: preloadedSteps [] / undefined, sliceIsRunning false, nowMs future shield',
  '4. server.mjs: debug 3 routes security, atomic concurrent queue, 30-file rotation & pruneWarning',
  '5. scripts/extract-tape.mjs: gap compression & synthetic extraction',
  '6. diag/diag-client.js: replay pause, speed sync & deterministic rewind epoch',
  '7. Astra R1 regressions: S5 X->A->B->B->A, numericAnomalies cap, dispatch-blocked, maxFrames=1 & speed reschedule',
  '8. diag/diag-client.js: absolute epoch tMs in capture tapes must not double-add baseVirtualNowMs',
  '9. diag/diag-client.js: pure dtMs tapes keep frame 0 anchored at baseVirtualNowMs without adding dtMs',
  // Original drawer/drawer.test.mjs (51)
  'createTimelineServer enforces bootToken, isolates dual instances, keeps prefs disabled by default, and stops cleanly',
  'createTimelineServer /api/drawer/prefs enforces auth, origin, strict validation, atomic persistence, BOM tolerance, and junction safety',
  'discoverActivePort handles valid, missing, malformed, oversized files and overrides',
  'isEligibleTarget filters Antigravity main page targets safely',
  'host-drawer.js V5 layout, 520px safety valve, 4-tier conv detection, prefs sync, and zero OP coupling',
  'host-drawer.js serializes POST /api/drawer/prefs with latest-wins coalescing',
  'host-drawer.js preserves localStorage prefs when GET /api/drawer/prefs returns source: default',
  'host-drawer.js reinjection reuses single instance and destroy leaves zero global residue',
  'index.html + app.js pass validateDomIds, compile cleanly, clamp narrowBusX, and never revert synced host conv',
  'app.js + styles.css V5.1 drawer visual polish, parallel fan-out, dedup, whisper, and brand icons',
  'app.js V5.1 regressions: cross-midnight sort, directional dedup, and 5-branch SVG fan-out geometry',
  'parser.mjs V5.2 populates timestampMs, endTimestampMs, dispatchStepIndex, completedStepIndex, startMs, and completedMs',
  'app.js V5.2 true timeline plan: causal interleaving, fixed lane reuse, turn floor, dedup followup, max-lane gutter, and dialogue_group order',
  'app.js V5.2 5-layer SVG, vertical-tangent symmetric S-curves, and overpass halo only when crossing inner rails',
  'app.js V5.2 renders 9 official brand SVGs, monochrome blocked icons, 900ms scrollbar reveal, and passes validateDomIds',
  'V5.2 review regressions: null callback stepIndex, slot-first wave merge, and exact Bezier halo intersection',
  'host-drawer.js V5.3 TanStack Router navigation, honest failure without pushState, and close-popovers',
  'app.js V5.3 slim-bar lineage dropdown, popover mutual exclusion, verified open-conv ack & Google 4-color CSS tokens',
  'V5.4 multi-select highlight focus UI contract works in both drawer and standalone modes',
  'V5.4 wrapped external API script detection, VERIFY FAIL accounting, negative guards, and batch affinity',
  'V5.4.1 syntax-check/test guards, self-parser exclusion, and line-anchored VERIFY FAIL',
  'V5.4.3 lifecycle closure: system idle/error/canceled, task canceled, server restart, manage_subagents kill & dual-endpoint sync',
  'V5.4.9 native 4-color running ring CSS contract, quiet dispatch entry, and stop-at-avatar running branch',
  'V5.4.9 multi-lane running branches stop at avatar (drawer/wide/narrow), chained entry, reduced-motion, and tight nextRow clamping',
  'V5.4.3 review regressions: anchored /task- progress guard, non-DONE kill rejection & truncated transcript_full scan parity',
  'V5.4.4 auto-scrolls to bottom on open/switch, smoothly follows running updates, respects manual scroll up, and flushes on drawer reveal',
  'V5.4.6 bidirectional flow transitions, negative-delay resumption, and zero false triggers',
  'V5.4.6 adaptive polling switches 3000ms <-> 1000ms based on running branches',
  'V5.4.6 fixed dispatch order, tightened shouldChainVertical, wave-tail merge band, and maxSpineDotY running extension',
  'V5.4.7 slow choreography: scroll lead shift, wave-tail merge chaining, concurrent overpass halo flow, fast-roundtrip mid-flight upgrade, and interaction reset',
  'V5.4.8 gentle scroll easing, choreoBatchId=0 rAF glide, reveal scroll 480-650ms, breathing handoffs, and optical radial pulse',
  'Claude relay recognition, shared ledger split, multi-API concurrency, hook classification, and frontend identity labels',
  'V5.4.9 visual unification: arrow-free mirrored gradients, solid purple spine dots, dual-layer optical heads, prework non-inversion & late-reveal, and running-wave waitAck folding',
  'V5.5.0 zero-freeze merge-return, physical linear flow engine, horizontal card wipe, 70%-blue outline ring, stable cache hash, and strict isHandoffBranch',
  'V5.5.1 continuous choreography mutex, 3-step shift, zero air tail, border-overlay ring, and liveActivity thinking handoff',
  'V5.5.2 checkinAck folding, waveProgress thinking card, backtick/punctuation sanitization, choreo & camera regressions',
  'V5.6 pure drawer, floating bubble overlay, monotonic spine, bottom cushion, thinking stability & parser clauses',
  'V5.6.1 big foreground bubbles, quiet-beat timing, click-dismiss, zero first-frame jump, launch-window running guard, thinking relay, active spine lock & dialogue ID stability',
  'V5.6.2 serial relay chain, slim copy without corner quotes, frosted glass pill CSS/dot, true-completion yMerge crossings & R1 advisories',
  'V5.6.3 progressive wave checkpoints, parser wait/checkin guards, staircase corridor, sync extra space & R1 regressions',
  'V5.6.4 co-point return coalesce, 0px scale drift, drawer checkpoint parity & tight pacing',
  'Spec 6.1: server.mjs /health exposes pid, service, port while /api/health keeps auth gate',
  'Spec 6.2: daemon mutex enforces cross-process exclusion, reclaims dead PID, never steals old live PID',
  'Spec 6.3: dual daemon takeover retires previous owner silently without removing new files, removeOwnedFile checks ownership',
  'Spec 6.4: --sidecar watches config.json (BOM, transient malformed JSON, strict false exit)',
  'Spec 6.5: host-drawer.js deferred mount merges config idempotently, cancels on destroy, and times out cleanly',
  'Spec 6.6: buildInjectExpression, validateInjectResult, CHECK_MOUNT_EXPRESSION, and Page.loadEventFired guard',
  'Spec 6.7: timeline-nudge.mjs mutes auto nudges by default while silently recording active-conv.json',
  'Spec 6.8: sidecar.json, hooks.json, and deploy-plugin.ps1 match Spec 6 contract',
  'Spec 6.9: daemon command-line matcher & PS scripts match node/Antigravity daemons strictly without false hits',
  'Capture 20261222-044341 regression: in-flight missing GENERIC, thinking turnKey, ok->running ledger reset, and shift lead timing'
];

const REPORTER_URL = 'data:text/javascript,' + encodeURIComponent(
  'export default async function*(s){for await(const e of s){' +
  'if((e.type==="test:pass"||e.type==="test:fail")&&e.data.nesting===0&&e.data.details?.type!=="suite"){' +
  'yield JSON.stringify({type:e.type,name:e.data.name,skip:Boolean(e.data.skip),todo:Boolean(e.data.todo)})+"\\n";' +
  '}}}'
);

function main() {
  const baselineSet = new Set(BASELINE_TEST_NAMES);
  if (baselineSet.size !== BASELINE_TEST_NAMES.length) {
    console.error('[test-all] Duplicate names found inside BASELINE_TEST_NAMES.');
    process.exit(1);
  }

  console.log('\n=== [build check] scripts/build-mcp-ui.mjs --check (pre-test) ===');
  const buildRes = spawnSync(
    process.execPath,
    [path.join(ROOT_DIR, 'scripts', 'build-mcp-ui.mjs'), '--check'],
    { cwd: ROOT_DIR, stdio: 'inherit' }
  );
  if (buildRes.error || buildRes.signal || buildRes.status !== 0) {
    throw new Error(`build-mcp-ui.mjs --check failed (status=${buildRes.status}, signal=${buildRes.signal})`);
  }

  const runRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tl-test-all-'));
  const passedByName = new Map();
  let totalPass = 0;
  let totalFail = 0;
  let suitesPassed = 0;

  try {
    for (let i = 0; i < TEST_FILES.length; i++) {
      const relPath = TEST_FILES[i];
      const fullPath = path.join(ROOT_DIR, relPath);
      if (!fs.existsSync(fullPath)) {
        throw new Error(`Missing test file: ${relPath}`);
      }

      const childTmp = path.join(runRoot, `tmp-${i}`);
      const eventsFile = path.join(runRoot, `events-${i}.jsonl`);
      fs.mkdirSync(childTmp, { recursive: true });

      console.log(`\n=== [${i + 1}/${TEST_FILES.length}] ${relPath} ===`);
      let res;
      try {
        res = spawnSync(
          process.execPath,
          [
            '--test',
            '--test-concurrency=1',
            '--test-reporter=spec',
            '--test-reporter-destination=stdout',
            '--test-reporter',
            REPORTER_URL,
            '--test-reporter-destination',
            eventsFile,
            fullPath
          ],
          {
            cwd: ROOT_DIR,
            stdio: 'inherit',
            env: {
              ...process.env,
              TEMP: childTmp,
              TMP: childTmp,
              TMPDIR: childTmp
            }
          }
        );
      } finally {
        try {
          fs.rmSync(childTmp, { recursive: true, force: true });
        } catch {
          // Best-effort per-suite temp cleanup
        }
      }

      if (res.error) {
        throw new Error(`Failed spawning ${relPath}: ${res.error.message}`);
      }
      if (res.signal) {
        throw new Error(`Test process ${relPath} killed by signal ${res.signal}`);
      }
      if (res.status !== 0) {
        throw new Error(`Suite failed (${relPath}) with exit code ${res.status}`);
      }
      if (!fs.existsSync(eventsFile)) {
        throw new Error(`Reporter events file missing for ${relPath}`);
      }

      const rawEvents = fs.readFileSync(eventsFile, 'utf8').replace(/^\uFEFF/, '');
      const eventLines = rawEvents.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (eventLines.length === 0) {
        throw new Error(`No test events recorded for ${relPath}`);
      }

      let filePass = 0;
      let fileFail = 0;
      let fileSkip = 0;
      let fileTodo = 0;

      for (const line of eventLines) {
        let ev;
        try {
          ev = JSON.parse(line);
        } catch (err) {
          throw new Error(`Malformed event JSON in ${relPath}: ${err.message}`);
        }
        if (ev.skip) fileSkip++;
        if (ev.todo) fileTodo++;
        if (ev.type === 'test:pass') {
          filePass++;
          const prevCount = passedByName.get(ev.name) || 0;
          if (baselineSet.has(ev.name) && prevCount > 0) {
            throw new Error(`Duplicate baseline test name executed across suites: ${ev.name}`);
          }
          passedByName.set(ev.name, prevCount + 1);
        } else if (ev.type === 'test:fail') {
          fileFail++;
        } else {
          throw new Error(`Unexpected event type in ${relPath}: ${ev.type}`);
        }
      }

      if (filePass === 0 || fileFail > 0 || fileSkip > 0 || fileTodo > 0) {
        throw new Error(
          `Suite gate failed for ${relPath}: pass=${filePass}, fail=${fileFail}, skip=${fileSkip}, todo=${fileTodo}`
        );
      }

      totalPass += filePass;
      totalFail += fileFail;
      suitesPassed++;
    }

    const missingBaseline = BASELINE_TEST_NAMES.filter((name) => !passedByName.has(name));
    if (missingBaseline.length > 0) {
      throw new Error(
        `Missing ${missingBaseline.length} baseline test(s):\n- ${missingBaseline.join('\n- ')}`
      );
    }

    if (totalFail > 0) {
      throw new Error(`Unexpected failures: ${totalFail}`);
    }

    console.log(
      `\n[test-all] PASS: ${suitesPassed}/${TEST_FILES.length} suites, ${totalPass}/${totalPass} tests passed, ${BASELINE_TEST_NAMES.length}/${BASELINE_TEST_NAMES.length} baseline names verified, build-mcp-ui --check PASS`
    );
  } finally {
    fs.rmSync(runRoot, { recursive: true, force: true });
  }
}

try {
  main();
} catch (err) {
  console.error(`\n[test-all] FAIL: ${err.message}`);
  process.exit(1);
}
