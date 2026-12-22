import crypto from 'node:crypto';

function toFiniteMs(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string' && val.trim()) {
    const ms = Date.parse(val);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function formatClock(isoStr = '') {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-CN', { hour12: false });
}

function summarizeHeadline(text = '', maxLen = 42) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '工具调度轮次';
  const firstSentence = clean.split(/[。！？\n]/)[0] || clean;
  return firstSentence.length > maxLen ? `${firstSentence.slice(0, maxLen)}…` : firstSentence;
}

function cleanUserInputText(raw = '') {
  return String(raw || '')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, '')
    .replace(/^\s*<USER_REQUEST>\s*/i, '')
    .replace(/\s*<\/USER_REQUEST>\s*$/i, '')
    .trim();
}

function stripMachineNoise(raw = '', maxChars = 1600) {
  const bounded = String(raw || '').slice(0, maxChars);
  const keptTokens = [];
  const pushKept = (token) => {
    const idx = keptTokens.length;
    keptTokens.push(token);
    return `\uE000K${idx}\uE001`;
  };
  let text = bounded
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, ' ')
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<\/?[A-Z_]+>/g, ' ')
    .replace(/^\s*(?:COMPLETED\s*\/\s*TASK_COMPLETED|TASK_COMPLETED|COMPLETED|BLOCKED|PAUSED)\s*/gim, ' ')
    .replace(/^\s*(?:JOB|INPUT\s*&\s*OWNED\s*FILES|REUSE\s*&\s*NEVER|DONE\s*WELL|HANDOFF|ESCALATE\s*IF)\s*:?\s*$/gim, ' ')
    .replace(/^\s*JOB:\s*/gim, ' ')
    .replace(/^>\s*\*\*(?:上一窗口|溯源路径|衔接来源|致\s*`?[^*\r\n]+`?|建档[^\r\n]*|定位说明)[^\r\n]*$/gim, ' ')
    .replace(/^🧭\s*可点开[^\r\n]*$/gim, ' ')
    .replace(/🧭\s*可点开\s*\[?协作时间线\]?(?:\([^)\r\n]*\))?[^\r\n。]*[。.]?/gi, ' ')
    .replace(/（(?:请在|用户已|本任务为|每会话|注：|注意：|参见)[^）]{0,900}）/g, ' ')
    .replace(/（[^）\r\n]{18,220}）/g, ' ')
    .replace(/\((?:请在|注：|参见)[^)\r\n]{0,200}\)/g, ' ')
    .replace(/^\|[^\r\n]*\|$/gm, ' ')
    .replace(/^Created At:[^\r\n]*$/gim, ' ')
    .replace(/^Completed At:[^\r\n]*$/gim, ' ')
    .replace(/^#{1,4}\s*审查结论摘要\s*/gim, ' ')
    .replace(/^VERDICT:\s*(?:APPROVE|CHANGES_REQUESTED|NEEDS_DISCUSSION)\s*[—\-–:：]?\s*/gim, '')
    .replace(/\[([^\[\]\r\n]{1,120})\]\(([^()\s]{1,240})\)/g, '$1')
    .replace(/(?:https?|conversation|sidecar|file):\/\/[^\s`"'<>()（）【】[\]、，。；！？]+/gi, ' ')
    .replace(/(?:按|按照|遵循|依据|根据)\s*`?[A-Za-z][\w.-]{1,48}`?\s*(?:规范|流程|SOP|规则)/gi, ' ')
    .replace(/`([^`\r\n]{1,200})`/g, (_, rawInner) => {
      const inner = rawInner.trim();
      if (!inner) return ' ';
      if ((/[\u4e00-\u9fff]/.test(inner) && inner.length <= 24) || /^[0-9]+(?:\.[0-9]+)?%?$/.test(inner)) {
        return pushKept(inner);
      }
      if (/^[A-Za-z]:\\[^\s"'`<>|]+$/.test(inner) || /^\/(?:[\w.-]+\/)+[\w.-]+$/.test(inner)) {
        const stripped = inner
          .replace(/(?::L?\d+(?:[:\-–]L?\d+)*|#L\d+(?:[-–]L?\d+)?)$/i, '')
          .replace(/[\\/]+$/, '');
        const base = stripped.split(/[\\/]/).pop() || '';
        if (base && !/^[A-Za-z]:$/.test(base) && base.length <= 36) {
          return pushKept(base);
        }
        return ' ';
      }
      if (
        inner.length <= 36 &&
        !/\s/.test(inner) &&
        !/^(?:https?|conversation|sidecar|file):\/\//i.test(inner) &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(inner) &&
        !/[0-9a-f]{16,}/i.test(inner) &&
        !/[{}[\]"';=<>|&$]/.test(inner) &&
        !/^L\d+(?:-L?\d+)?$/.test(inner) &&
        /[A-Za-z0-9]/.test(inner) &&
        /^(?:--[A-Za-z][\w-]{1,33}|[A-Za-z0-9_@.-]+(?:\/[A-Za-z0-9_.-]+){0,2}(?:\(\))?)$/.test(inner)
      ) {
        return pushKept(inner);
      }
      return ' ';
    })
    .replace(/[A-Za-z]:\\[^\s"'`<>|]+/g, ' ')
    .replace(/(?:^|\s)\/(?:[\w.-]+\/)+[\w.-]*/g, ' ')
    .replace(/(?<=^|\s)--[A-Za-z][\w-]{0,39}(?:=(?:"[^"\r\n]{0,160}"|'[^'\r\n]{0,160}'|[A-Za-z0-9_./:@+-]{1,160})|[ \t]+(?:"[^"\r\n]{0,160}"|'[^'\r\n]{0,160}'|[A-Za-z0-9_./:@+-]{1,160}))?/gm, ' ')
    .replace(/^\s*at\s+.*$/gm, ' ')
    .replace(/\bL\d+(?:-L?\d+)?\b/g, ' ')
    .replace(/\uE000K(\d+)\uE001/g, (m, i) => (Number(i) < keptTokens.length ? keptTokens[Number(i)] : m))
    .replace(/\*\*([^*\r\n]{1,120})\*\*/g, '$1')
    .replace(/^[#>*\t ]+/gm, '');

  for (let pass = 0; pass < 4; pass++) {
    const next = text
      .replace(/(?<![A-Za-z0-9_$])\(\s*\)/g, ' ')
      .replace(/（\s*）/g, ' ')
      .replace(/【\s*】/g, ' ')
      .replace(/\[\s*\]/g, ' ')
      .replace(/、(?:[ \t]*、)+/g, '、')
      .replace(/^[ \t]*、+/gm, '')
      .replace(/([，。！？；：、(\[（【"“'‘])[ \t]*、+/g, '$1')
      .replace(/、+[ \t]*$/gm, '')
      .replace(/、+[ \t]*([，。！？；：、)\]）】"”'’])/g, '$1')
      .replace(/(?:^|\s)、(?=\s|$)/g, ' ');
    if (next === text) break;
    text = next;
  }

  return text
    .replace(/[ \t\f\v\r]+/g, ' ')
    .replace(/ *\n+ */g, '\n')
    .replace(/(?<=[\u4e00-\u9fff])[ \t]+(?=[\u4e00-\u9fff])/g, '')
    .replace(/(?<=[\u4e00-\u9fff])[ \t]+(?=[，。！？；：、])/g, '')
    .replace(/(?<=[，。！？；：、])[ \t]+(?=[\u4e00-\u9fff])/g, '')
    .trim();
}

function stripPoliteOpener(text = '') {
  let curr = String(text || '').trim();
  for (let i = 0; i < 3; i++) {
    const next = curr.replace(
      /^(?:收到|好的|太好了|明白|没问题|非常感谢|谢谢|感谢|辛苦了|你说得太对|你说得太透彻了|你说得太中肯了|哈哈|嗯嗯|OK)[，,！!：:\s—\-–]+/i,
      ''
    );
    if (next === curr) break;
    curr = next.trim();
  }
  return curr;
}

function trimBriefText(text = '', maxLen = 72) {
  const clean = stripPoliteOpener(
    String(text || '')
      .replace(/\s+/g, ' ')
      .replace(/^[，。、；：！？\s\-—–·]+/, '')
      .replace(/[，。、；：！？\s\-—–·]+$/, '')
      .trim()
  );
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  let cut = maxLen - 1;
  if (/[A-Za-z0-9._-]/.test(clean[cut]) && /[A-Za-z0-9._-]/.test(clean[cut - 1])) {
    let back = cut - 1;
    while (back > Math.floor(maxLen * 0.6) && /[A-Za-z0-9._-]/.test(clean[back - 1])) {
      back--;
    }
    if (back > Math.floor(maxLen * 0.6)) cut = back;
  }
  return `${clean.slice(0, cut).replace(/[，。、；：！？\s\-—–·]+$/, '')}…`;
}

const MACHINE_LABEL_PREFIX_RE =
  /^(?:[A-Za-z][A-Za-z0-9_/\s-]{0,24}\s*[:：\-—–]\s*|[(\[（【]\s*[A-Za-z0-9_/\s-]{0,16}\s*[)\]）】]\s*)(?=[\u4e00-\u9fff])/;

function extractChineseSentence(raw = '', maxLen = 72, preferredKeywordRe = null) {
  const cleaned = stripMachineNoise(raw);
  if (!cleaned) return '';
  const parts = cleaned.split(/[。！？\n；]+/);
  const candidates = [];
  for (const part of parts) {
    const cleanPart = stripPoliteOpener(part.trim().replace(MACHINE_LABEL_PREFIX_RE, ''));
    const s = trimBriefText(cleanPart, maxLen);
    if (!s) continue;
    const zhCount = (s.match(/[\u4e00-\u9fff]/g) || []).length;
    if (zhCount >= 5 && !/^(无返回正文|已提交异步任务|执行中或已转入异步|未附说明)$/.test(s)) {
      candidates.push({ trimmed: s, full: cleanPart });
    }
  }
  if (candidates.length === 0) return '';
  if (preferredKeywordRe) {
    const hit = candidates.find((c) => preferredKeywordRe.test(c.full));
    if (hit) return hit.trimmed;
  }
  return candidates[0].trimmed;
}

function extractPlannerDispatchSentence(raw = '', maxLen = 76) {
  const cleaned = stripMachineNoise(raw);
  if (!cleaned) return '';
  const firstSentence = cleaned.split(/[。！？\n]+/).map((s) => s.trim()).find(Boolean) || '';
  if (!firstSentence || !firstSentence.includes('；')) {
    return extractChineseSentence(raw, maxLen);
  }
  const segs = firstSentence.split(/；+/).map((s) => stripPoliteOpener(s)).filter(Boolean);
  if (segs.length < 2) return extractChineseSentence(raw, maxLen);

  let premise = segs[0].trim().replace(MACHINE_LABEL_PREFIX_RE, '').trim();
  const action = segs.slice(1).join('，').trim().replace(MACHINE_LABEL_PREFIX_RE, '').trim();
  const zhAction = (action.match(/[\u4e00-\u9fff]/g) || []).length;
  if (zhAction < 4) return extractChineseSentence(raw, maxLen);

  const combined = `${premise}，${action}`;
  const enumCount = (premise.match(/、/g) || []).length;
  if (combined.length <= maxLen && enumCount < 2) {
    return trimBriefText(combined, maxLen);
  }
  if (enumCount >= 2 || combined.length > maxLen) {
    const firstItem = premise.split('、')[0].trim();
    const outcomeTail = premise.match(/(?:回归|校验|测试|验证)?(?:已全部通过|全部通过|已通过|已完成|已落盘|通过|完成)$/)?.[0] || '已通过';
    if (firstItem && !firstItem.endsWith(outcomeTail)) {
      premise = `${firstItem}等${outcomeTail}`;
    }
  }
  const condensed = trimBriefText(`${premise}，${action}`, maxLen);
  return (condensed.match(/[\u4e00-\u9fff]/g) || []).length >= 5
    ? condensed
    : extractChineseSentence(raw, maxLen);
}

function isHandoffBranch(modeTag = '', providerLabel = '') {
  const mode = String(modeTag || '').trim();
  const modeLow = mode.toLowerCase();
  const provider = String(providerLabel || '').trim();
  const provLow = provider.toLowerCase();
  if (/^(?:invoke_subagent|send_message|swarm|run_workflow)\b/i.test(modeLow)) {
    return false;
  }
  if (/^(?:handoff\.py|conv_handoff\.py|spawn_conv\.py|createconversation|handoff)$/i.test(modeLow)) {
    return true;
  }
  if (mode === '跨窗热切接力' || mode === '跨窗接力' || mode === '拉起新对话窗口') {
    return true;
  }
  if (!modeLow) {
    return (
      provLow === 'handoff.py' ||
      provLow === 'conv_handoff.py' ||
      provLow === 'spawn_conv.py' ||
      provLow === 'createconversation' ||
      provLow === 'handoff' ||
      provider === '跨窗热切接力' ||
      provider === '跨窗接力' ||
      provider === '拉起新对话窗口'
    );
  }
  return false;
}

function buildBranchIntent(b = {}) {
  const lane = String(b.lane || '');
  const modeLow = String(b.modeTag || '').toLowerCase();
  const provider = String(b.providerLabel || '');
  const inst = String(b.instruction || '').trim();

  if (lane === 'subagent' && isHandoffBranch(b.modeTag, provider)) {
    const titleHit = extractChineseSentence(inst, 32);
    return titleHit ? `热切拉起「${titleHit}」` : '生成交接单并拉起下游新窗接力';
  }

  const zhHit = extractChineseSentence(inst, 68);
  if (zhHit) {
    if (lane === 'subagent' && modeLow.includes('send_message')) {
      return trimBriefText(`追问子代理：${zhHit}`, 72);
    }
    return zhHit;
  }

  if (lane === 'review') {
    if (String(b.modeTag || '').toLowerCase().includes('chem-paper-qa')) {
      if (String(b.modeTag || '').includes('视觉审版') && !String(b.modeTag || '').includes('full')) {
        return '执行化学试卷逐页渲染与 Gemini 视觉审版';
      }
      if (String(b.modeTag || '').includes('三家族盲测')) {
        return '派发三家族模型并发零剧透盲测化学试卷';
      }
      return '执行化学试卷三关质检（静态体检 + 视觉审版 + 三家族盲测）';
    }
    if (modeLow.includes('arch-consult')) {
      const roundM = String(b.modeTag || '').match(/第(\d+)轮/);
      return roundM
        ? `请 ${provider} 执行第 ${roundM[1]} 轮脱敏架构会诊`
        : `请 ${provider} 执行脱敏架构会诊`;
    }
    const roundM = String(b.modeTag || '').match(/第(\d+)轮/);
    return roundM
      ? `请 ${provider} 执行第 ${roundM[1]} 轮只读复审`
      : `请 ${provider} 对本次改动执行只读复审`;
  }
  if (lane === 'relay') {
    if (modeLow.includes('diagnose')) return `请 ${provider} 跨文件只读排查根因`;
    if (modeLow.includes('blueprint')) return `请 ${provider} 只读生成施工蓝图`;
    if (modeLow.includes('check')) return '检查外部编程通道配置与余额';
    if (modeLow.includes('probe')) return '执行外部模型防降智基线体检';
    return `交由 ${provider} 编写或修补代码`;
  }
  if (lane === 'offload') {
    const isMulti = provider.includes(' / ');
    if (modeLow.includes('化学教研')) {
      return /只读查询/.test(modeLow)
        ? '预检化学教研内容隐私合规性或账户状态'
        : `交由 ${provider || 'Claude'} 执行化学通用教研二审`;
    }
    if (modeLow.includes('法律脱敏')) {
      return /只读查询/.test(modeLow)
        ? '预检法律脱敏文本隐私红线或账户状态'
        : `交由 ${provider || '外脑'} 执行法律脱敏逻辑核查`;
    }
    if (isMulti) {
      return /只读查询/.test(modeLow)
        ? `批量查询 ${provider} 状态与余额`
        : `多通道并发调用 ${provider} 执行外部推理`;
    }
    if (provider.includes('元典') || provider.includes('得理') || provider.includes('法律库')) {
      return /只读查询|探活/.test(modeLow)
        ? `探活或查询 ${provider} 积分状态`
        : `检索 ${provider} 法规与类案`;
    }
    if (/直连/.test(modeLow) || /直连/.test(String(b.laneLabel || ''))) {
      return /只读查询/.test(modeLow)
        ? `查询 ${provider || '外部 API'} 状态与余额`
        : `直连调用 ${provider || '外部 API'} 执行任务`;
    }
    if (/只读查询/.test(modeLow)) {
      return provider && !/gemini/i.test(provider)
        ? `查询 ${provider} 状态与余额`
        : '查询 Gemini API 账户额度或估费';
    }
    if (/account|estimate/.test(modeLow)) return '查询 Gemini API 账户额度或估费';
    if (/audio/.test(modeLow)) return '交由 Gemini API 分流转写长音频';
    if (/ocr|pdf/.test(modeLow)) return '交由 Gemini API 分流识图或解析文档';
    return provider && !/gemini/i.test(provider)
      ? `交由 ${provider} 执行外部 API 任务`
      : '交由 Gemini API 分流处理图文或长文';
  }
  if (lane === 'local') {
    const instLow = inst.toLowerCase();
    if (/blind audit|盲审/.test(instLow)) return `调用本地模型 ${provider} 执行离线盲审复核`;
    if (/tournament|交叉|fulltext/.test(instLow)) return `调度本地模型 ${provider} 执行多轮交叉评测`;
    if (/smoke test|测速|vram/.test(instLow)) return `本地运行 ${provider} 冒烟测速与显存校验`;
    if (/rerun|复跑/.test(instLow)) return `复跑本地模型 ${provider} 执行离线推理`;
    return `调用本地模型 ${provider || 'Local LLM'} 执行离线推理`;
  }
  if (lane === 'tri') {
    if (modeLow.includes('consult')) return '向法律模型即时核查法条与程序要件';
    return '派发三方法律模型并行初评文书';
  }
  if (lane === 'subagent') {
    if (modeLow.includes('swarm')) {
      return modeLow.includes('切模型')
        ? `切换 Swarm 内置池模型为 ${provider || '目标模型'} 继续执行`
        : `调度 Swarm 内置池 ${provider || '协作节点'} 推进任务`;
    }
    if (modeLow.includes('workflow')) return '运行多阶段编排工作流';
    if (modeLow.includes('send_message')) return '向子代理发送后续指令与追问';
    return '派发内置子代理并行处理子任务';
  }
  return '派发外援协助处理当前子任务';
}

function classifyPlannerPhaseTitle({ text = '', branches = [], hasCardTool = false, hasAskCard = false }) {
  if (branches.length > 0) {
    if (branches.every((b) => b?.lane === 'subagent' && isHandoffBranch(b.modeTag, b.providerLabel))) {
      return '交接确认';
    }
    return '派发外援';
  }
  if (hasAskCard) return '交接确认';
  if (hasCardTool) return '执行交付';
  const head = String(text || '').slice(0, 140);
  if (/已完成|已修复|已修改|已部署|已生成|已落盘|交付|通过/.test(head)) return '执行交付';
  if (/方案|排查|根因|定位|设计|架构|计划|分析/.test(head)) return '定位与方案';
  if (/热切|交接|新窗|请回复|确认|开工/.test(head)) return '交接确认';
  return '阶段结论';
}

function buildPlainBrief(kind, obj = {}, options = {}) {
  if (!obj || typeof obj !== 'object') return '';
  const maxLen = options?.full ? 240 : 72;

  if (kind === 'user') {
    const hit = extractChineseSentence(obj.content || '', maxLen);
    if (hit) return hit;
    const fallback = trimBriefText(stripMachineNoise(obj.content || ''), maxLen);
    return fallback || '发起新一轮任务或指令';
  }

  if (kind === 'planner') {
    const count = Array.isArray(obj.branches) ? obj.branches.length : 0;
    const hit = count > 0
      ? extractPlannerDispatchSentence(obj.text || '', options?.full ? 240 : 76)
      : extractChineseSentence(obj.text || '', maxLen);
    if (hit) return hit;
    if (count > 0) return `调起 ${count} 路并发协作推进当前任务`;
    return '完成本轮分析并继续下一步';
  }

  if (kind === 'branch') {
    const status = String(obj.status || 'ok');
    const statusLabel = String(obj.statusLabel || '');
    const lane = String(obj.lane || '');
    const modeLow = String(obj.modeTag || '').toLowerCase();

    if (status === 'running') {
      return options?.full ? '正在后台执行，等待外部或子代理结果回传' : '正在后台执行…';
    }
    if (status === 'blocked') {
      if (/隐私|exit\s*3/i.test(statusLabel)) return '触发本地隐私检查，已自动拦截未往外发';
      if (/余额|exit\s*4/i.test(statusLabel)) return '外部通道余额不足，已暂停等待确认';
      const errHit = extractChineseSentence(obj.result || '', maxLen);
      return errHit || (statusLabel === '参数超限' ? '输入内容超出单次审查上限，请拆片后重试' : '外部协作被中断或异常，可展开查看原因');
    }
    if (status === 'warn' && /exit\s*2|跳过|回退/i.test(statusLabel)) {
      if (/超时/i.test(statusLabel)) return '中转站请求超时，已按降级策略温和跳过';
      if (/余额/i.test(statusLabel)) return '外部通道余额不足，已按降级策略温和跳过';
      return '外部通道暂不可用，已自动切回本地兜底';
    }
    if (lane === 'subagent' && isHandoffBranch(obj.modeTag, obj.providerLabel)) {
      return '已生成交接单并拉起下游新窗';
    }

    const resRaw = String(obj.result || '').trim();
    const hasRealRes = resRaw && !/^\((?:无返回正文|已提交异步任务|执行中或已转入异步|正在后台执行，等待子代理回传…|已发送追问指令，等待子代理回传…)\)$/.test(resRaw);
    if (hasRealRes) {
      const resHit = extractChineseSentence(resRaw, maxLen);
      if (resHit) return resHit;
    }

    const instHit = extractChineseSentence(obj.instruction || '', maxLen);
    if (instHit) return instHit;

    if (lane === 'relay') {
      if (modeLow.includes('diagnose')) return '跨文件只读排查代码，定位问题根因';
      if (modeLow.includes('blueprint')) return '只读梳理架构并输出施工蓝图';
      if (modeLow.includes('opus') || String(obj.providerLabel || '').toLowerCase().includes('claude')) return '交由 Claude 负责复杂代码攻坚';
      if (modeLow.includes('minimax')) return '交由 MiniMax 负责界面与交互改造';
      return '交由外部编程模型编写或修补代码';
    }
    if (lane === 'review') {
      if (modeLow.includes('chem-paper-qa')) {
        if (status === 'blocked') return '质检发现阻断项，请展开查看明细';
        if (status === 'warn') return statusLabel.includes('超时') ? '视觉审版接口超时，可切换轻量视觉模型重跑' : '质检发现待优化告警，建议点开查看';
        return '化学试卷质检通过，未发现阻断问题';
      }
      if (modeLow.includes('arch-consult')) {
        return status === 'warn' ? '架构会诊建议调整方案，可点开查看详情' : '完成脱敏架构会诊，确认方案边界';
      }
      return status === 'warn' ? '复审发现待改问题，建议点开查看详情' : '完成只读代码复审，确认改动无明显隐患';
    }
    if (lane === 'tri') {
      if (modeLow.includes('consult')) return '向法律模型即时核查法条与程序要件';
      return '派发三方法律模型并行初评文书';
    }
    if (lane === 'offload') {
      const providerStr = String(obj.providerLabel || '');
      const laneStr = String(obj.laneLabel || '');
      if (modeLow.includes('化学教研') || laneStr.includes('化学教研')) {
        return /只读查询/.test(modeLow) ? '完成化学教研隐私预检或状态核查' : `调用 ${providerStr || 'Claude'} 完成化学通用教研二审`;
      }
      if (modeLow.includes('法律脱敏') || laneStr.includes('法律脱敏')) {
        return /只读查询/.test(modeLow) ? '完成法律脱敏隐私预检或状态核查' : `调用 ${providerStr || '外脑'} 完成法律脱敏逻辑核查`;
      }
      const providerParts = providerStr.split(' / ').map((p) => p.trim()).filter(Boolean);
      const isPureLegalDb = providerParts.length > 0 && providerParts.every((p) => /元典|得理|法律库/.test(p));
      if (isPureLegalDb) {
        if (/只读查询|探活/.test(modeLow)) {
          return `查询 ${providerStr} 连接或积分状态`;
        }
        return `通过 ${providerStr} 完成法规与类案检索`;
      }
      if (providerStr.includes(' / ')) {
        return /只读查询/.test(modeLow)
          ? `完成 ${providerStr} 多通道状态查询`
          : `多通道并发调用 ${providerStr} 完成外部推理`;
      }
      if (/直连/.test(modeLow) || /直连/.test(laneStr)) {
        if (/只读查询|status|balance|models|config/.test(modeLow)) {
          return `查询 ${providerStr || '直连 API'} 账户状态与余额`;
        }
        return `直连调用 ${providerStr || '外部 API'} 执行任务`;
      }
      if (/只读查询/.test(modeLow)) {
        return providerStr && !/gemini/i.test(providerStr)
          ? `查询 ${providerStr} 账户状态与余额`
          : '查询 Gemini API 分流账户额度与估费';
      }
      if (/account|estimate/.test(modeLow)) return '查询 Gemini API 分流账户额度与估费';
      if (/audio/.test(modeLow)) return '调用 Gemini 分流完成长音频转写';
      if (/ocr|pdf/.test(modeLow)) return '调用 Gemini 分流识图并整理文字';
      return providerStr && !/gemini/i.test(providerStr)
        ? `调用 ${providerStr} 完成外部 API 处理`
        : '通过 Gemini API 分流处理图文或长文本';
    }
    if (lane === 'local') {
      const providerStr = String(obj.providerLabel || '本地模型');
      const doneLines = (resRaw.match(/\[完成\]/g) || []).length;
      const runsMatch = resRaw.match(/"runs"\s*:\s*(\d+)/);
      const runCount = Math.max(doneLines, runsMatch ? Number(runsMatch[1]) : 0);
      if (runCount > 1) {
        return `完成 ${runCount} 轮本地模型离线推理（${providerStr}）`;
      }
      if (status === 'warn' && /超时/i.test(statusLabel)) {
        return `本地模型 ${providerStr} 推理超时`;
      }
      return `本地模型 ${providerStr} 离线推理完成`;
    }
    if (lane === 'subagent') {
      if (modeLow.includes('swarm')) {
        const prov = String(obj.providerLabel || '').trim();
        return prov ? `调度 Swarm 内置池 ${prov} 协同完成任务` : '调度 Swarm 内置池协作节点推进任务';
      }
      return '派发内置子代理并行处理只读或子任务';
    }
    return '完成协作步骤，点击可展开查看完整记录';
  }

  return '';
}

function describePlannerPersona(rawModel = '') {
  const low = String(rawModel || '').toLowerCase();
  if (low.includes('claude') || low.includes('opus') || low.includes('sonnet')) {
    return 'Claude（温润克制主控：礼貌有分寸，先接住细节再温柔收口）';
  }
  if (low.includes('gpt') || low.includes('astra') || low.includes('sol')) {
    return 'GPT（沉稳干练主控：结论利落，肯定亮点简短实在）';
  }
  return 'Gemini（极其猫·暖系主控：真诚鼓励、先夸具体亮点再自然暖收，偶带“极其～”）';
}

function describePersonaRole(rawName = '', lane = '', modeTag = '') {
  const raw = String(rawName || '');
  const low = raw.toLowerCase();
  const modeLow = String(modeTag || '').toLowerCase();

  if (lane === 'subagent') {
    if (isHandoffBranch(modeTag, raw)) {
      return '跨窗接力（接力信使：利落传递上下文与交接单）';
    }
    return `${raw || 'Flash'}子代理（机灵小跟班：手脚麻利、跑腿摸底欢快）`;
  }
  if (raw.includes(' / ')) {
    return `多通道并发（${raw}协同执行）`;
  }
  const isTriLegal =
    (lane === 'tri' && (low.includes('+') || (low.includes('deepseek') && low.includes('glm')) || low.includes('hy4'))) ||
    (low.includes('deepseek') && low.includes('glm') && (low.includes('hy4') || low.includes('+'))) ||
    (low.includes('hy4') && low.includes('+'));
  if (isTriLegal) {
    return '三方联审（DeepSeek大肥鱼 + 混元掌柜 + GLM阔耳狐并行核查）';
  }
  if (low.includes('minimax')) {
    return 'MiniMax（海螺小导演：元气创意、偶带片场Action/卡/杀青节奏）';
  }
  if (low.includes('claude') || low.includes('opus') || low.includes('sonnet')) {
    return 'Claude（小C·温润严谨的知性大小姐：礼貌克制、重边界与措辞）';
  }
  if (low.includes('hy4') || low.includes('混元')) {
    return '腾讯混元（雪夜掌柜：豪爽务实盘账风、爱顺手拎出风险口）';
  }
  if (lane === 'local') {
    if (low.includes('qwen') && (low.includes('gemma') || low.includes('glm'))) {
      return '本地多模型（本机显卡轮跑：离线保密不外发、零费用硬扛全卷）';
    }
    if (low.includes('qwen')) return 'Qwen 本地版（本机主力推理：离线保密、显存直算）';
    if (low.includes('gemma')) return 'Gemma 本地版（异构离线审校：本机独立视角挑漏）';
    if (low.includes('glm')) return 'GLM 本地版（国产 MLA 离线复核：本机隐私不外发）';
    return '本地模型（本机离线推理：零外发、不花云端额度）';
  }
  if (low.includes('qwen')) {
    return 'Qwen（千问模型：认真对接当前分工）';
  }
  if (low.includes('gemma')) {
    return 'Gemma（模型搭档：认真对接当前分工）';
  }
  if (low.includes('glm')) {
    return '智谱GLM（阔耳狐·机敏学院派智囊：竖耳朵速记、讲究依据与章法）';
  }
  if (low.includes('deepseek')) {
    return 'DeepSeek（大肥鱼·直爽实干打工人：嘴直心热、偶带干饭/摸鱼反差萌）';
  }
  if (low.includes('gpt') || low.includes('astra') || low.includes('sol')) {
    return 'GPT（小白龙·沉稳干练的豪门前辈：笃定压阵、少废话、边界清晰）';
  }
  if (lane === 'offload' || low.includes('gemini') || low.includes('flash')) {
    return 'Gemini分流（极其猫·暖系快手分流：麻利清爽整理大块头）';
  }
  return `${raw || '外援'}（协作搭档：认真对接当前分工）`;
}

function computeContentHash(kind, normalizedText) {
  return crypto
    .createHash('sha256')
    .update(`v1|${String(kind || '')}|${String(normalizedText || '')}`, 'utf8')
    .digest('hex');
}

function stripVoiceAndPoliteLeadIn(raw = '') {
  const cleaned = stripPoliteOpener(stripMachineNoise(raw, 2400));
  return cleaned
    .replace(/^(?:整体效果不错|这个不错|效果不错|目前来看|看起来不错|刚才看了下)[，,。！!：:\s]*(?:但是|不过|只是)?\s*/i, '')
    .replace(/^(?:先逐一回答你的[^，,。：:\n]{1,16}|先回答你的[^，,。：:\n]{1,16}|你这\s*\d+\s*条观察[^，,。：:\n]{1,20})[，,。：:\s]*(?:再|然后)?\s*/i, '')
    .trim();
}

function extractAskCardChoices(raw = '') {
  const text = String(raw || '').trim();
  const titleM = text.match(/【回答\s*·\s*([^】\r\n]+)】/);
  if (!titleM) return null;
  const choices = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*→\s*(.+)$/);
    if (m && m[1]) {
      const val = m[1].replace(/（推荐）|\(推荐\)/g, '').trim();
      if (val) choices.push(val);
    }
  }
  const lastChoice = choices[choices.length - 1] || '';
  const isGoChoice = /(?:直接开工|确认后直接开工|立刻执行|按方案执行)/.test(lastChoice);
  const nonGoChoices = isGoChoice ? choices.slice(0, -1) : choices;
  return {
    title: titleM[1].trim(),
    choices: nonGoChoices,
    decision: isGoChoice ? trimBriefText(lastChoice.replace(/（[^）]*）/g, '').trim(), 32) : trimBriefText(lastChoice, 32)
  };
}

function extractPlannerHeadings(raw = '') {
  const out = [];
  const lines = String(raw || '').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let heading = '';
    const hMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (hMatch) {
      heading = hMatch[1];
    } else {
      const boldNumMatch = trimmed.match(/^\d+\.\s+\*\*([^*]{2,48})\*\*/);
      if (boldNumMatch) heading = boldNumMatch[1];
    }
    if (!heading) continue;
    heading = stripMachineNoise(heading, 200)
      .replace(/^[一二三四五六七八九十\d]+[、.．]\s*/, '')
      .replace(/[：:]\s*$/, '')
      .trim();
    if (!heading || /^(?:审查结论摘要|总结|附注)$/.test(heading)) continue;
    if ((heading.match(/[\u4e00-\u9fff]/g) || []).length < 2) continue;
    const shortH = trimBriefText(heading, 30);
    if (shortH && !out.includes(shortH)) {
      out.push(shortH);
      if (out.length >= 3) break;
    }
  }
  return out;
}

function isClosingDecisionUserNode(node) {
  if (!node || node.kind !== 'user') return false;
  const content = String(node.content || '').trim();
  if (content.startsWith('【回答')) return true;
  if (content.length <= 120) return true;
  return /^(?:开工|开始执行|动手|按方案执行|直接改|落盘|确认|好的|行|可以|没问题)/.test(content);
}

function buildDialogueAiTargetText(exchanges = []) {
  const parts = [];
  for (const ex of exchanges) {
    const roleLabel = ex.role === 'user' ? '用户' : '主控';
    const cleaned = stripMachineNoise(ex.content || '', 2200);
    if (!cleaned) continue;
    parts.push(`${roleLabel}：${cleaned}`);
  }
  return parts.join('\n\n').slice(0, 5500).trim();
}

function buildDialogueLocalOutline(exchanges = [], decisionTag = '') {
  const userExs = exchanges.filter((e) => e.role === 'user');
  const plannerExs = exchanges.filter((e) => e.role === 'planner');

  let localTopic = '';
  for (const u of userExs) {
    const ask = extractAskCardChoices(u.content);
    if (ask) {
      localTopic = trimBriefText(ask.title, 34);
      break;
    }
    const lead = stripVoiceAndPoliteLeadIn(u.content);
    const sentences = lead.split(/[。！？\n]+/).map((s) => trimBriefText(s, 34)).filter((s) => (s.match(/[\u4e00-\u9fff]/g) || []).length >= 4);
    let sent = sentences[0] || '';
    if (sent && sent.length <= 14 && /(?:问题|疑问|想法|细节|建议|看法)$/.test(sent) && sentences[1]) {
      sent = sentences[1];
    }
    if (sent && !/^(?:开工|动手|落盘方案|确认)$/.test(sent)) {
      localTopic = sent;
      break;
    }
  }
  if (!localTopic) {
    const firstP = plannerExs[0];
    localTopic = firstP ? (extractChineseSentence(stripVoiceAndPoliteLeadIn(firstP.content), 34) || '人机讨论回合') : '人机讨论回合';
  }

  const localBullets = [];
  const askSummaries = [];
  const userPoints = [];
  for (const u of userExs) {
    const ask = extractAskCardChoices(u.content);
    if (ask) {
      if (ask.choices.length > 0) {
        askSummaries.push(ask.choices.map((c) => trimBriefText(c, 24)).join(' / '));
      }
      continue;
    }
    const lead = stripVoiceAndPoliteLeadIn(u.content);
    const s = extractChineseSentence(lead, 52);
    if (s && !/^(?:开工|开始执行|动手|落盘方案热切新窗开工)$/.test(s.replace(/\s+/g, ''))) {
      userPoints.push(s);
    }
  }
  if (userPoints.length > 0) {
    localBullets.push(`提出：${trimBriefText(userPoints.slice(0, 2).join('；'), 62)}`);
  }

  const headingPool = [];
  for (const p of plannerExs) {
    for (const h of extractPlannerHeadings(p.content)) {
      if (!headingPool.includes(h)) headingPool.push(h);
    }
  }
  if (headingPool.length > 0) {
    localBullets.push(`主控：${trimBriefText(headingPool.slice(0, 3).join(' → '), 62)}`);
  } else if (plannerExs.length > 0) {
    const pSent = extractChineseSentence(stripVoiceAndPoliteLeadIn(plannerExs[plannerExs.length - 1].content), 60);
    if (pSent) localBullets.push(`主控：${pSent}`);
  }

  if (askSummaries.length > 0) {
    localBullets.push(`已选：${trimBriefText(askSummaries.join('；'), 58)}`);
  } else if (decisionTag && localBullets.length < 2) {
    localBullets.push(`拍板：${decisionTag}`);
  }

  if (localBullets.length === 0) {
    localBullets.push(`展开了 ${Math.max(1, plannerExs.length)} 轮人机沟通与方案对齐`);
  }

  const briefSummary = trimBriefText(
    localBullets.join(' · ') + (decisionTag ? ` · 拍板：${decisionTag}` : ''),
    120
  );

  return {
    localTopic,
    localBullets: localBullets.slice(0, 3),
    briefSummary
  };
}

function attachSingleNodeAiMeta(node) {
  if (!node || (node.kind !== 'user' && node.kind !== 'planner')) return node;
  const raw = node.kind === 'user' ? node.content : node.conclusion;
  const cleaned = stripMachineNoise(raw || '', 5500);
  if (cleaned.length >= 150) {
    node.contentHash = computeContentHash(node.kind, cleaned);
    node.aiTargetText = cleaned;
  } else {
    node.contentHash = '';
    node.aiTargetText = '';
  }
  node.aiBrief = null;
  delete node._hasDeliveryCard;
  delete node._turnHadMilestone;
  return node;
}

function buildDialogueGroupNode(runItems) {
  const first = runItems[0];
  const last = runItems[runItems.length - 1];
  const exchanges = runItems.map((it) => ({
    role: it.kind === 'user' ? 'user' : 'planner',
    stepIndex: it.stepIndex,
    timestamp: it.timestamp,
    title: it.title || (it.kind === 'user' ? '你' : '主控'),
    briefSummary: it.briefSummary || '',
    content: it.kind === 'user' ? String(it.content || '') : String(it.conclusion || '')
  }));

  let decisionTag = '';
  if (last.kind === 'user' && isClosingDecisionUserNode(last)) {
    const rawLast = String(last.content || '').trim();
    const ask = extractAskCardChoices(rawLast);
    if (ask && ask.decision) {
      decisionTag = ask.decision;
    } else if (
      rawLast.length <= 45 &&
      !rawLast.includes('？') &&
      !rawLast.endsWith('?') &&
      /(?:开工|开始执行|动手|按方案|直接改|落盘|热切|切新窗|拍板|就这么定|^(?:确认|好的|行|可以|没问题)$)/.test(rawLast)
    ) {
      const cleanedDec = trimBriefText(rawLast.replace(/\s+/g, ' '), 34);
      if (cleanedDec) decisionTag = cleanedDec;
    }
  }

  const { localTopic, localBullets, briefSummary } = buildDialogueLocalOutline(exchanges, decisionTag);
  const aiTargetText = buildDialogueAiTargetText(exchanges);
  const hasEnoughForAi = aiTargetText.replace(/\s+/g, '').length >= 120;

  return {
    id: `dlg-${first.stepIndex}`,
    kind: 'dialogue_group',
    stepIndex: first.stepIndex,
    endStepIndex: last.stepIndex,
    timestamp: first.timestamp,
    endTimestamp: last.timestamp,
    timestampMs: Number.isFinite(first.timestampMs) ? first.timestampMs : null,
    endTimestampMs: Number.isFinite(last.timestampMs) ? last.timestampMs : null,
    turnCount: Math.max(1, exchanges.filter((e) => e.role === 'planner').length),
    exchanges,
    decisionTag,
    localTopic,
    localBullets,
    briefSummary,
    contentHash: hasEnoughForAi ? computeContentHash('dialogue_group', aiTargetText) : '',
    aiTargetText: hasEnoughForAi ? aiTargetText : '',
    aiSummary: null
  };
}

function mergeDialogueGroups(rawNodes = []) {
  const isPureDialoguePlanner = (n) =>
    Boolean(n && n.kind === 'planner' && (!n.branches || n.branches.length === 0) && !n._hasDeliveryCard && !n._turnHadMilestone);

  const findNextNonNoise = (startIdx) => {
    let k = startIdx;
    while (k < rawNodes.length && rawNodes[k].kind === 'noise_group') k++;
    return k < rawNodes.length ? rawNodes[k] : null;
  };

  const result = [];
  let i = 0;
  while (i < rawNodes.length) {
    const head = rawNodes[i];
    if (head.kind === 'noise_group') {
      result.push(head);
      i++;
      continue;
    }
    if (head.kind === 'planner' && !isPureDialoguePlanner(head)) {
      result.push(attachSingleNodeAiMeta(head));
      i++;
      continue;
    }

    const runItems = [];
    const runNoises = [];
    let j = i;
    while (j < rawNodes.length) {
      const cur = rawNodes[j];
      if (cur.kind === 'noise_group') {
        const nextNonNoise = findNextNonNoise(j + 1);
        const canContinueThroughNoise =
          nextNonNoise &&
          (isPureDialoguePlanner(nextNonNoise) ||
            (nextNonNoise.kind === 'user' && runItems.length > 0 && isClosingDecisionUserNode(nextNonNoise)));
        if (canContinueThroughNoise) {
          runNoises.push(cur);
          j++;
          continue;
        }
        break;
      }

      if (isPureDialoguePlanner(cur)) {
        runItems.push(cur);
        j++;
        continue;
      }

      if (cur.kind === 'user') {
        const afterUser = findNextNonNoise(j + 1);
        if (runItems.length === 0) {
          if (isPureDialoguePlanner(afterUser)) {
            runItems.push(cur);
            j++;
            continue;
          }
          break;
        }
        if (afterUser && afterUser.kind === 'planner' && !isPureDialoguePlanner(afterUser)) {
          if (isClosingDecisionUserNode(cur)) {
            runItems.push(cur);
            j++;
          }
          break;
        }
        if (!afterUser && !isClosingDecisionUserNode(cur)) {
          break;
        }
        runItems.push(cur);
        j++;
        continue;
      }

      break;
    }

    const hasUser = runItems.some((x) => x.kind === 'user');
    const hasPlanner = runItems.some((x) => x.kind === 'planner');
    if (runItems.length >= 2 && hasUser && hasPlanner) {
      for (const n of runNoises) result.push(n);
      result.push(buildDialogueGroupNode(runItems));
      i = j;
    } else {
      result.push(attachSingleNodeAiMeta(head));
      i++;
    }
  }

  return result;
}

function stepCreatedAtMs(step) {
  const raw = step?.created_at ?? step?.createdAt;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  if (typeof raw !== 'string' || !raw) return NaN;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : NaN;
}

export {
  buildBranchIntent,
  buildPlainBrief,
  classifyPlannerPhaseTitle,
  cleanUserInputText,
  computeContentHash,
  describePersonaRole,
  describePlannerPersona,
  extractChineseSentence,
  extractPlannerDispatchSentence,
  formatClock,
  isHandoffBranch,
  mergeDialogueGroups,
  stepCreatedAtMs,
  stripMachineNoise,
  stripPoliteOpener,
  summarizeHeadline,
  toFiniteMs,
  trimBriefText
};
