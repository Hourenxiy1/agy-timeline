/*
 * agy-timeline 前端主模块目录（纯注释索引，不影响运行逻辑与测试切片锚点）
 *   §1  品牌 SVG 常量与全局运行态
 *   §2  滚动编舞、节点入场与退场动效
 *   §3  宿主通信（Sidecar / Drawer / MCP）与通用工具
 *   §4  模型身份解析与品牌图标渲染
 *   §5  筛选、高亮、人设文案与轨道布局参数
 *   §6  卡片模板、折叠组与悬浮气泡引擎
 *   §7  时间线主渲染入口
 *   §8  SVG 协作轨线与动画绘制
 *   §9  增量轮询、数据源切换与在线探测
 *   §10 应用初始化入口
 */
(() => {
  // ═══ §1 品牌 SVG 常量与全局运行态 ═══
  const BRAND_SVG_PATHS = {
    gemini:
      'M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z',
    claude:
      'M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z',
    openai:
      'M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z',
    glm:
      'M12.105 2L9.927 4.953H.653L2.83 2h9.276zM23.254 19.048L21.078 22h-9.242l2.174-2.952h9.244zM24 2L9.264 22H0L14.736 2H24z',
    deepseek:
      'M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 01-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 00-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 01-.465.137 9.597 9.597 0 00-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 001.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 011.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 01.415-.287.302.302 0 01.2.288.306.306 0 01-.31.307.303.303 0 01-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 01-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 01.016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 01-.254-.078c-.11-.054-.2-.19-.114-.358.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z',
    minimax:
      'M16.278 2c1.156 0 2.093.927 2.093 2.07v12.501a.74.74 0 00.744.709.74.74 0 00.743-.709V9.099a2.06 2.06 0 012.071-2.049A2.06 2.06 0 0124 9.1v6.561a.649.649 0 01-.652.645.649.649 0 01-.653-.645V9.1a.762.762 0 00-.766-.758.762.762 0 00-.766.758v7.472a2.037 2.037 0 01-2.048 2.026 2.037 2.037 0 01-2.048-2.026v-12.5a.785.785 0 00-.788-.753.785.785 0 00-.789.752l-.001 15.904A2.037 2.037 0 0113.441 22a2.037 2.037 0 01-2.048-2.026V18.04c0-.356.292-.645.652-.645.36 0 .652.289.652.645v1.934c0 .263.142.506.372.638.23.131.514.131.744 0a.734.734 0 00.372-.638V4.07c0-1.143.937-2.07 2.093-2.07zm-5.674 0c1.156 0 2.093.927 2.093 2.07v11.523a.648.648 0 01-.652.645.648.648 0 01-.652-.645V4.07a.785.785 0 00-.789-.78.785.785 0 00-.789.78v14.013a2.06 2.06 0 01-2.07 2.048 2.06 2.06 0 01-2.071-2.048V9.1a.762.762 0 00-.766-.758.762.762 0 00-.766.758v3.8a2.06 2.06 0 01-2.071 2.049A2.06 2.06 0 010 12.9v-1.378c0-.357.292-.646.652-.646.36 0 .653.29.653.646V12.9c0 .418.343.757.766.757s.766-.339.766-.757V9.099a2.06 2.06 0 012.07-2.048 2.06 2.06 0 012.071 2.048v8.984c0 .419.343.758.767.758.423 0 .766-.339.766-.758V4.07c0-1.143.937-2.07 2.093-2.07z',
    hy4:
      'M12 3a9 9 0 1 0 9 9h-2.4a6.6 6.6 0 1 1-6.6-6.6V3zm0 4.8A4.2 4.2 0 1 0 16.2 12h-2.1a2.1 2.1 0 1 1-2.1-2.1V7.8zm6.4-2.2a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0z',
    qwen:
      'M19.713 2.825h-5.907c0-.251-.066-.503-.196-.728L12.819.728A1.46 1.46 0 0 0 11.559 0h-1.58c-.52 0-1 .275-1.26.728l-2.42 4.19a1.45 1.45 0 0 0 0 1.453l.791 1.37c.26.448.74.727 1.26.727h11.36c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451l-.79-1.37a1.46 1.46 0 0 0-1.26-.728zM.195 9.905l2.951 5.115a1.46 1.46 0 0 0-.531.531l-.791 1.37a1.45 1.45 0 0 0 0 1.452l.79 1.37c.26.448.74.727 1.26.727h4.84c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451L5.086 7.083a1.46 1.46 0 0 0-1.26-.728h-1.58c-.52 0-1 .276-1.26.728l-.79 1.37a1.45 1.45 0 0 0 0 1.452m15.888 13.367 2.951-5.115c.217.125.469.196.728.196h1.582c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451l-2.42-4.191a1.46 1.46 0 0 0-1.259-.728h-1.582c-.52 0-1 .276-1.259.728l-5.678 9.838a1.45 1.45 0 0 0 0 1.452l.79 1.37c.26.448.74.727 1.26.727h1.582c.52 0 1-.275 1.26-.728z',
    gemma:
      'M12.34 5.953a8.233 8.233 0 01-.247-1.125V3.72a8.25 8.25 0 015.562 2.232H12.34zm-.69 0c.113-.373.199-.755.257-1.145V3.72a8.25 8.25 0 00-5.562 2.232h5.304zm-5.433.187h5.373a7.98 7.98 0 01-.267.696 8.41 8.41 0 01-1.76 2.65L6.216 6.14zm-.264-.187H2.977v.187h2.915a8.436 8.436 0 00-2.357 5.767H0v.186h3.535a8.436 8.436 0 002.357 5.767H2.977v.186h2.976v2.977h.187v-2.915a8.436 8.436 0 005.767 2.357V24h.186v-3.535a8.436 8.436 0 005.767-2.357v2.915h.186v-2.977h2.977v-.186h-2.915a8.436 8.436 0 002.357-5.767H24v-.186h-3.535a8.436 8.436 0 00-2.357-5.767h2.915v-.187h-2.977V2.977h-.186v2.915a8.436 8.436 0 00-5.767-2.357V0h-.186v3.535A8.436 8.436 0 006.14 5.892V2.977h-.187v2.976zm6.14 14.326a8.25 8.25 0 005.562-2.233H12.34c-.108.367-.19.743-.247 1.126v1.107zm-.186-1.087a8.015 8.015 0 00-.258-1.146H6.345a8.25 8.25 0 005.562 2.233v-1.087zm-8.186-7.285h1.107a8.23 8.23 0 001.125-.247V6.345a8.25 8.25 0 00-2.232 5.562zm1.087.186H3.72a8.25 8.25 0 002.232 5.562v-5.304a8.012 8.012 0 00-1.145-.258zm15.47-.186a8.25 8.25 0 00-2.232-5.562v5.315c.367.108.743.19 1.126.247h1.107zm-1.086.186c-.39.058-.772.144-1.146.258v5.304a8.25 8.25 0 002.233-5.562h-1.087zm-1.332 5.69V12.41a7.97 7.97 0 00-.696.267 8.409 8.409 0 00-2.65 1.76l3.346 3.346zm0-6.18v-5.45l-.012-.013h-5.451c.076.235.162.468.26.696a8.698 8.698 0 001.819 2.688 8.698 8.698 0 002.688 1.82c.228.097.46.183.696.259zM6.14 17.848V12.41c.235.078.468.167.696.267a8.403 8.403 0 012.688 1.799 8.404 8.404 0 011.799 2.688c.1.228.19.46.267.696H6.152l-.012-.012zm0-6.245V6.326l3.29 3.29a8.716 8.716 0 01-2.594 1.728 8.14 8.14 0 01-.696.259zm6.257 6.257h5.277l-3.29-3.29a8.716 8.716 0 00-1.728 2.594 8.135 8.135 0 00-.259.696zm-2.347-7.81a9.435 9.435 0 01-2.88 1.96 9.14 9.14 0 012.88 1.94 9.14 9.14 0 011.94 2.88 9.435 9.435 0 011.96-2.88 9.14 9.14 0 012.88-1.94 9.435 9.435 0 01-2.88-1.96 9.434 9.434 0 01-1.96-2.88 9.14 9.14 0 01-1.94 2.88z',
    local:
      'M9 2v2h2V2h2v2h2V2h2v2.1A2.9 2.9 0 0 1 19.9 7H22v2h-2v2h2v2h-2v2h2v2h-2.1A2.9 2.9 0 0 1 17 19.9V22h-2v-2h-2v2h-2v-2H9v2H7v-2.1A2.9 2.9 0 0 1 4.1 17H2v-2h2v-2H2v-2h2V9H2V7h2.1A2.9 2.9 0 0 1 7 4.1V2h2zm0 5v10h6V7H9z',
    legal_db:
      'M11 3h2v2h6v2h-1.2l2.7 6.2a3.2 3.2 0 0 1-6 0L17.2 7H13v12h4v2H7v-2h4V7H6.8l2.7 6.2a3.2 3.2 0 0 1-6 0L6.2 7H5V5h6V3zM6.5 9.2L4.8 13h3.4L6.5 9.2zm11 0L15.8 13h3.4l-1.7-3.8z',
    subagent:
      'M12 2.5L21.5 12 12 21.5 2.5 12 12 2.5zm0 4.3L6.8 12 12 17.2 17.2 12 12 6.8z',
    user:
      'M12 12a4.2 4.2 0 1 0-4.2-4.2A4.2 4.2 0 0 0 12 12zm0 2.2c-3.8 0-7 1.9-7 4.4 0 .8.6 1.4 1.4 1.4h11.2c.8 0 1.4-.6 1.4-1.4 0-2.5-3.2-4.4-7-4.4z'
  };

  const SVG_NS = 'http://www.w3.org/2000/svg';

  const CURRENT_SCRIPT_SRC =
    typeof document !== 'undefined' &&
    document.currentScript &&
    typeof document.currentScript.src === 'string'
      ? document.currentScript.src
      : '';

  function readStorage(key, fallback = '') {
    try {
      const val = window.localStorage?.getItem(key);
      return val !== null && val !== undefined ? val : fallback;
    } catch {
      return fallback;
    }
  }

  function writeStorage(key, val) {
    try {
      window.localStorage?.setItem(key, val);
    } catch {
      // Ignore storage errors in sandboxed blob/webview contexts
    }
  }

  function resolveApiBase() {
    if (/^https?:\/\//i.test(CURRENT_SCRIPT_SRC)) {
      try {
        return new URL('./', CURRENT_SCRIPT_SRC).href;
      } catch {
        // ignore invalid script URL
      }
    }
    if (typeof document !== 'undefined' && /^https?:\/\//i.test(document.baseURI || '')) {
      try {
        return new URL('./', document.baseURI).href;
      } catch {
        // ignore invalid baseURI
      }
    }
    const origin = String(window.location?.origin || '');
    if (/^https?:\/\//i.test(origin)) {
      return `${origin}/`;
    }
    const href = String(window.location?.href || '');
    if (/^blob:https?:\/\//i.test(href)) {
      try {
        return `${new URL(href.slice(5)).origin}/`;
      } catch {
        // ignore invalid blob URL
      }
    }
    return '';
  }

  const mcpRuntime = {
    bridge: null,
    clientId: `tl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    hostConvId: '',
    openSource: '',
    bootstrapped: false,
    receivedToolResult: false,
    heartbeatTimer: null,
    initialResultResolvers: []
  };

  const drawerRuntime = {
    hostOrigin: '',
    lastHostConvId: '',
    hasSyncedHostConv: false,
    hostVisible: true,
    syncEpoch: 0,
    settingsOpen: false,
    lineageOpen: false,
    highlightOpen: false
  };

  const ALLOWED_DRAWER_HOST_ORIGIN_RE =
    /^(?:(?:vscode-webview|vscode-file|plugin|antigravity|app):\/\/[a-zA-Z0-9._-]+(?::\d{1,5})?|https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?)$/i;
  const SAFE_CSS_VAR_RE =
    /^(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?|oklch|oklab|color-mix|var)\([^;{}\n]{1,180}\)|[a-zA-Z]{3,24})$/;

  function isMcpAppMode() {
    return Boolean(
      window.__AGY_TIMELINE_MCP_APP__ &&
        window.AgyTimelineMcpBridge &&
        window.parent &&
        window.parent !== window
    );
  }

  function isDrawerMode() {
    try {
      const params = new URLSearchParams(window.location.search || '');
      return (
        params.get('drawer') === '1' &&
        Boolean(window.parent && window.parent !== window) &&
        !isMcpAppMode()
      );
    } catch {
      return false;
    }
  }

  function isAllowedDrawerHostOrigin(origin) {
    return typeof origin === 'string' && ALLOWED_DRAWER_HOST_ORIGIN_RE.test(origin.trim());
  }

  function getDrawerTargetOrigin() {
    return drawerRuntime.hostOrigin || '*';
  }

  function getEffectiveHostConvId() {
    if (isDrawerMode()) {
      if (drawerRuntime.hasSyncedHostConv) {
        return drawerRuntime.lastHostConvId || '';
      }
      return drawerRuntime.lastHostConvId || getHostSidecarConfig().conversationId || '';
    }
    return getHostSidecarConfig().conversationId || '';
  }

  function isLocalFileContext() {
    if (isMcpAppMode()) return false;
    return window.location.protocol === 'file:' && !resolveApiBase();
  }

  function resolveApiUrl(apiPath) {
    const base = resolveApiBase();
    if (!base) return apiPath;
    const cleanPath = String(apiPath || '').replace(/^\/+/, '');
    try {
      return new URL(cleanPath, base).href;
    } catch {
      return apiPath;
    }
  }

  function getHostSidecarConfig() {
    const injected =
      typeof window.__ANTIGRAVITY_SIDECAR_CONFIG__ === 'object' &&
      window.__ANTIGRAVITY_SIDECAR_CONFIG__ !== null
        ? window.__ANTIGRAVITY_SIDECAR_CONFIG__
        : null;
    const rawSearch =
      typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' &&
      window.__ANTIGRAVITY_SIDECAR_SEARCH__
        ? window.__ANTIGRAVITY_SIDECAR_SEARCH__
        : window.location.search || '';
    const search = rawSearch && !rawSearch.startsWith('?') ? `?${rawSearch}` : rawSearch;
    const params = new URLSearchParams(search);
    const rawToken =
      (injected && typeof injected.token === 'string' ? injected.token : null) ??
      params.get('token') ??
      '';
    const rawConvId =
      window.sidecar?.conversationId ??
      (injected && typeof injected.conversationId === 'string' ? injected.conversationId : null) ??
      params.get('conversationId') ??
      (mcpRuntime.hostConvId || '');
    return {
      token: String(rawToken || '').trim(),
      conversationId: String(rawConvId || '').trim()
    };
  }

  const HIGHLIGHT_STORAGE_KEY = 'agy_timeline_highlight_v1';
  const HIGHLIGHT_KEYS = ['discussion', 'planner', 'external'];
  const HIGHLIGHT_LABELS = { discussion: '讨论', planner: '主控', external: '外援' };

  function createDefaultHighlightFocus() {
    return { discussion: true, planner: true, external: true };
  }

  function readHighlightFocus() {
    const raw = readStorage(HIGHLIGHT_STORAGE_KEY, '');
    if (!raw) return createDefaultHighlightFocus();
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return createDefaultHighlightFocus();
      }
      const next = createDefaultHighlightFocus();
      for (const k of HIGHLIGHT_KEYS) {
        if (typeof parsed[k] === 'boolean') next[k] = parsed[k];
      }
      if (!HIGHLIGHT_KEYS.some((k) => next[k])) {
        return createDefaultHighlightFocus();
      }
      return next;
    } catch {
      return createDefaultHighlightFocus();
    }
  }

  const state = {
    themeChoice: readStorage('agy_timeline_theme', 'auto') || 'auto',
    hostTheme: null,
    dataMode: 'mock',
    liveAvailable: false,
    autoFollow: true,
    aiCondense: readStorage('agy_timeline_ai_condense', '1') !== '0',
    interactionTone: readStorage('agy_timeline_interaction_tone', '1') !== '0',
    drawerShowCollabBar: readStorage('agy_timeline_drawer_collab_bar', '0') === '1',
    highlightFocus: readHighlightFocus(),
    followTimer: null,
    isPolling: false,
    isLoadingConv: false,
    modeEpoch: 0,
    convEpoch: 0,
    aiReqEpoch: 0,
    followEpoch: 0,
    userPinnedConv: false,
    hostConvId: getHostSidecarConfig().conversationId || '',
    lastLiveError: '',
    lastActiveHintId: '',
    lastActiveHintAt: 0,
    lastConvListSig: '',
    activeEtag: '',
    conversations: [],
    activeConvId: null,
    activeTimeline: null,
    recentPendingOpens: [],
    laneFilter: 'all',
    searchRaw: '',
    searchQuery: '',
    showNoise: false,
    filterOpen: false,
    defaultFoldConcurrent: false,
    expandedBundles: new Set(),
    expandedRows: new Set(),
    expandedNoise: new Set(),
    seenConvId: '',
    seenNodeIds: new Set(),
    seenBranchIds: new Set(),
    seenCheckpointIds: new Set(),
    branchStatusMap: new Map(),
    branchLiveReturnSeqMap: new Map(),
    checkpointSettledAtMap: new Map(),
    pendingReturnCoalesce: new Map(),
    latestRawLiveTimeline: null,
    activeWaitingCheckpointId: '',
    nodeHasRealTextMap: new Map(),
    branchAnimLedger: new Map(),
    nodeAnimLedger: new Map(),
    preworkLateAnimLedger: new Map(),
    mergeAnimLedger: new Map(),
    branchPulseAnchors: new Map(),
    pulseEpoch: Date.now(),
    choreoBatchSeq: 0,
    choreoRevealTimer: 0,
    ringRetractTimers: [],
    lastThinkingActiveAtMs: 0,
    seenBaselineReady: false,
    spineReachedY: 0,
    followIntervalMs: 3000,
    pendingNewNodeIds: new Set(),
    pendingNewBranchIds: new Set(),
    pendingSvgLineDraw: false,
    pinnedToBottom: true,
    hasUnseenUpdates: false,
    pendingScrollMode: null,
    pendingRestoreScrollTop: null,
    hasRenderedRows: false
  };

  const RETURN_COALESCE_WINDOW_MS = 2000;

  // ═══ §2 滚动编舞、节点入场与退场动效 ═══
  const CHOREO_TIMING = Object.freeze({
    scrollDurMinMs: 750,
    scrollDurMaxMs: 1150,
    scrollDurBaseMs: 680,
    scrollDurPerPxMs: 1.35,
    scrollSettlePauseMs: 120,
    scrollDeltaThresholdPx: 2,
    revealScrollMinMs: 480,
    revealScrollDurMs: 650,
    shiftDurMinMs: 240,
    shiftDurMaxMs: 420,
    shiftPostSettleMs: 60,

    dispatchEntryDurMs: 1100,
    dispatchAvatarOffsetMs: 1050,
    dispatchAvatarDurMs: 260,
    dispatchCardOffsetMs: 1550,
    dispatchCardDurMs: 420,
    dispatchMidFlightCutoffMs: 1200,
    dispatchTotalMs: 2150,

    mergeReturnDurMs: 1250,
    mergeImpactOffsetMs: 1200,
    mergeAnchorDurMs: 220,
    mergeRippleDurMs: 580,
    mergeRevealOffsetMs: 0,
    mergeCardRevealDurMs: 280,
    mergeBandOffsetMs: 1550,
    mergeBandDurMs: 480,
    mergePostImpactPauseMs: 350,
    mergeNextNodePauseMs: 160,
    mergeTotalMs: 2100,

    fastEntryDurMs: 950,
    fastAvatarOffsetMs: 900,
    fastAvatarDurMs: 240,
    fastReturnOffsetMs: 1100,
    fastReturnDurMs: 1150,
    fastImpactOffsetMs: 2200,
    fastRippleDurMs: 580,
    fastCardOffsetMs: 2550,
    fastCardDurMs: 420,
    fastTotalMs: 3100,

    blockedEntryDurMs: 900,
    blockedCrossOffsetMs: 850,
    blockedCrossDurMs: 240,
    blockedCardOffsetMs: 1350,
    blockedCardDurMs: 420,
    blockedTotalMs: 1850,
    blockedFromRunRevealOffsetMs: 260,
    blockedFromRunTotalMs: 750,

    nodeSpineDurMs: 900,
    nodeAvatarOffsetMs: 850,
    nodeAvatarDurMs: 260,
    nodeCardOffsetMs: 1360,
    nodeCardDurMs: 420,
    nodeTotalMs: 1900,
    forkSpineDurMs: 550,
    preworkForkLeadMs: 1420,
    forkOnlyLeadMs: 560,

    flowSpeedDrawerPxPerSec: 190,
    flowDurDrawerMinMs: 280,
    flowDurDrawerMaxMs: 1600,
    flowSpeedWidePxPerSec: 280,
    flowDurWideMinMs: 300,
    flowDurWideMaxMs: 1700,
    flowArrivalLeadMs: 50,
    flowCardAfterAvatarMs: 500,
    nodeCardAfterAvatarMs: 510,
    compactNodeCardAfterAvatarMs: 180,
    fastReturnGapMs: 150,

    ringSpinDurMs: 1350,
    thinkingDotPulseDurMs: 1200,
    ringRetractDurMs: 180,
    arrivalBloomDurMs: 280,
    maxPulseAnchorLeadMs: 7500
  });

  const BRANCH_ANIM_DURATIONS = Object.freeze({
    'dispatch-run': CHOREO_TIMING.dispatchTotalMs,
    'merge-return': CHOREO_TIMING.mergeTotalMs,
    'fast-roundtrip': CHOREO_TIMING.fastTotalMs,
    'dispatch-blocked': CHOREO_TIMING.blockedTotalMs
  });
  const MAX_PULSE_ANCHOR_LEAD_MS = CHOREO_TIMING.maxPulseAnchorLeadMs;

  function getChoreoStartAt(entry) {
    if (!entry) return NaN;
    const baseStart =
      Number(entry.startedAt) +
      (Number(entry.scrollLeadMs) || 0) +
      (Number(entry.sameBatchWaitMs) || 0);
    const minStart = Number.isFinite(entry.minStartAtMs) ? Number(entry.minStartAtMs) : -Infinity;
    return Math.max(baseStart, minStart);
  }

  function safeDiag(fn) {
    try {
      return fn();
    } catch {
      return undefined;
    }
  }

  function nowMs() {
    return safeDiag(() => (window.AgyTimelineDiag?.isReplayMode?.() ? window.AgyTimelineDiag.getVirtualNowMs() : Date.now())) ?? Date.now();
  }

  function scaleReplayDelay(ms) {
    return safeDiag(() => (window.AgyTimelineDiag?.isReplayMode?.() ? window.AgyTimelineDiag.scaleDelay(ms) : ms)) ?? ms;
  }

  function resolveChoreoLedgerName(ledger) {
    if (ledger === state.branchAnimLedger) return 'branchAnimLedger';
    if (ledger === state.nodeAnimLedger) return 'nodeAnimLedger';
    if (ledger === state.preworkLateAnimLedger) return 'preworkLateAnimLedger';
    if (ledger === state.mergeAnimLedger) return 'mergeAnimLedger';
    return 'choreoLedger';
  }

  function setChoreoLedgerEntry(ledgerName, ledger, key, entry, reason = 'set') {
    const before = ledger.get(key) || null;
    ledger.set(key, entry);
    safeDiag(() => window.AgyTimelineDiag?.recordChoreoTransition?.(ledgerName, key, before, entry, reason, nowMs()));
  }

  function deleteChoreoLedgerEntry(ledgerName, ledger, key, reason = 'delete') {
    if (!ledger.has(key)) return;
    const before = ledger.get(key);
    ledger.delete(key);
    safeDiag(() => window.AgyTimelineDiag?.recordChoreoTransition?.(ledgerName, key, before, null, reason, nowMs()));
  }

  function clearChoreoLedger(ledgerName, ledger, reason = 'reset') {
    if (ledger.size === 0) return;
    const t = nowMs();
    for (const [k, before] of ledger.entries()) {
      safeDiag(() => window.AgyTimelineDiag?.recordChoreoTransition?.(ledgerName, k, before, null, reason, t));
    }
    ledger.clear();
  }

  function getActiveChoreoEntry(ledger, key, now = nowMs()) {
    if (!ledger || !key) return null;
    const entry = ledger.get(key);
    if (!entry) return null;
    const effectiveStartAt = getChoreoStartAt(entry);
    if (
      !Number.isFinite(effectiveStartAt) ||
      !Number.isFinite(entry.durationMs) ||
      now < entry.startedAt - 1000 ||
      now >= effectiveStartAt + entry.durationMs
    ) {
      deleteChoreoLedgerEntry(resolveChoreoLedgerName(ledger), ledger, key, 'prune-expired');
      return null;
    }
    return {
      ...entry,
      effectiveStartAt,
      elapsed: now - effectiveStartAt
    };
  }

  function pruneChoreoLedger(ledger, now = nowMs()) {
    const lname = resolveChoreoLedgerName(ledger);
    for (const [k, entry] of ledger.entries()) {
      const effectiveStartAt = getChoreoStartAt(entry);
      if (
        !Number.isFinite(effectiveStartAt) ||
        !Number.isFinite(entry.durationMs) ||
        now < entry.startedAt - 1000 ||
        now >= effectiveStartAt + entry.durationMs
      ) {
        deleteChoreoLedgerEntry(lname, ledger, k, 'prune-expired');
      }
    }
  }

  function pruneExpiredBranchAnims(now = nowMs()) {
    if (now < state.pulseEpoch) {
      state.pulseEpoch = now;
    }
    pruneChoreoLedger(state.branchAnimLedger, now);
    pruneChoreoLedger(state.nodeAnimLedger, now);
    pruneChoreoLedger(state.preworkLateAnimLedger, now);
    pruneChoreoLedger(state.mergeAnimLedger, now);
    for (const [bid, anchorMs] of state.branchPulseAnchors.entries()) {
      if (!Number.isFinite(anchorMs) || anchorMs - now > MAX_PULSE_ANCHOR_LEAD_MS) {
        state.branchPulseAnchors.delete(bid);
      }
    }
  }

  function getActiveBranchAnim(branchId, now = nowMs()) {
    return getActiveChoreoEntry(state.branchAnimLedger, branchId, now);
  }

  function getActiveNodeAnim(nodeId, now = nowMs()) {
    return getActiveChoreoEntry(state.nodeAnimLedger, nodeId, now);
  }

  function getActivePreworkLateAnim(nodeId, now = nowMs()) {
    return getActiveChoreoEntry(state.preworkLateAnimLedger, nodeId, now);
  }

  function getActiveMergeAnim(parentId, now = nowMs()) {
    return getActiveChoreoEntry(state.mergeAnimLedger, parentId, now);
  }

  function clearChoreoRevealTimer() {
    if (state.choreoRevealTimer) {
      clearTimeout(state.choreoRevealTimer);
      state.choreoRevealTimer = 0;
    }
  }

  function clearRingRetractTimers() {
    if (Array.isArray(state.ringRetractTimers) && state.ringRetractTimers.length > 0) {
      for (const tid of state.ringRetractTimers) {
        clearTimeout(tid);
      }
      state.ringRetractTimers = [];
    }
  }

  function clearReturnCoalesceTimers({ invalidateEtag = false } = {}) {
    const hadPending = state.pendingReturnCoalesce.size > 0;
    for (const hold of state.pendingReturnCoalesce.values()) {
      if (hold?.timer) clearTimeout(hold.timer);
    }
    state.pendingReturnCoalesce.clear();
    state.latestRawLiveTimeline = null;
    if (invalidateEtag && hadPending) {
      state.activeEtag = '';
    }
  }

  function clearAnimLedgers({ clearAnchors = false, reason = 'reset' } = {}) {
    clearReturnCoalesceTimers({ invalidateEtag: true });
    clearChoreoLedger('branchAnimLedger', state.branchAnimLedger, reason);
    clearChoreoLedger('nodeAnimLedger', state.nodeAnimLedger, reason);
    clearChoreoLedger('preworkLateAnimLedger', state.preworkLateAnimLedger, reason);
    clearChoreoLedger('mergeAnimLedger', state.mergeAnimLedger, reason);
    state.checkpointSettledAtMap.clear();
    state.spineReachedY = 0;
    clearChoreoRevealTimer();
    clearRingRetractTimers();
    clearDeferredScrollQueue();
    cancelShiftAnim({ resetDom: false });
    if (clearAnchors) {
      state.branchPulseAnchors.clear();
    }
  }

  function scheduleChoreoRevealTimer(now = nowMs()) {
    clearChoreoRevealTimer();
    if (prefersReducedMotion()) return;
    if (safeDiag(() => window.AgyTimelineDiag?.isReplayPaused?.())) return;
    let earliestRevealAt = Infinity;
    for (const [bid, entry] of state.branchAnimLedger.entries()) {
      if (!entry?.prevBranchSnap || !Number.isFinite(entry.revealAtOffsetMs)) continue;
      const effStart = getChoreoStartAt(entry);
      if (
        !Number.isFinite(effStart) ||
        !Number.isFinite(entry.durationMs) ||
        now < entry.startedAt - 1000 ||
        now >= effStart + entry.durationMs
      ) {
        deleteChoreoLedgerEntry('branchAnimLedger', state.branchAnimLedger, bid, 'prune-expired');
        continue;
      }
      const revealAt = effStart + entry.revealAtOffsetMs;
      if (now < revealAt && revealAt < earliestRevealAt) {
        earliestRevealAt = revealAt;
      }
    }
    if (!Number.isFinite(earliestRevealAt)) return;
    const waitMs = scaleReplayDelay(Math.max(10, Math.round(earliestRevealAt - now + 8)));
    const targetConvEpoch = state.convEpoch;
    const targetModeEpoch = state.modeEpoch;
    state.choreoRevealTimer = setTimeout(() => {
      state.choreoRevealTimer = 0;
      if (
        state.convEpoch !== targetConvEpoch ||
        state.modeEpoch !== targetModeEpoch ||
        !state.activeTimeline
      ) {
        return;
      }
      renderTimeline({
        scrollMode: state.pinnedToBottom ? 'smooth' : 'keep',
        maxScrollDurMs: CHOREO_TIMING.revealScrollDurMs,
        isRevealScroll: true
      });
    }, waitMs);
  }

  function cloneBranchCardSnap(br) {
    if (!br || typeof br !== 'object') return null;
    return {
      status: br.status || 'running',
      statusLabel: br.statusLabel || '',
      durationSec: br.durationSec ?? null,
      completedTimestamp: br.completedTimestamp || '',
      summary: br.summary || '',
      briefSummary: br.briefSummary || '',
      intentSummary: br.intentSummary || '',
      result: br.result || '',
      followUpSummary: br.followUpSummary || '',
      followUpDetail: br.followUpDetail || '',
      costText: br.costText || '',
      tokensText: br.tokensText || '',
      checkinNote: br.checkinNote || null,
      nestedExternal: Array.isArray(br.nestedExternal) ? br.nestedExternal : []
    };
  }

  function isPlannerRealTextNode(n) {
    if (!n || n.kind !== 'planner') return false;
    if (n.hasRealText !== undefined) return Boolean(n.hasRealText);
    const conc = String(n.conclusion || '').trim();
    return Boolean(conc && !/^调度了\s*\d+\s*路并发协作$/.test(conc));
  }

  function timelineHasRunningBranch(timeline) {
    if (!timeline || !Array.isArray(timeline.nodes)) return false;
    for (const node of timeline.nodes) {
      for (const br of (node?.branches || [])) {
        if (br?.status === 'running') return true;
      }
    }
    return false;
  }

  function getDesiredFollowIntervalMs() {
    return (timelineHasRunningBranch(state.activeTimeline) || Boolean(state.activeTimeline?.liveActivity?.active))
      ? 1000
      : 3000;
  }

  function syncAutoFollowInterval() {
    const desiredMs = getDesiredFollowIntervalMs();
    if (state.dataMode !== 'live' || !state.autoFollow || !state.followTimer) {
      state.followIntervalMs = desiredMs;
      updateAutoFollowBtn();
      return;
    }
    if (state.followIntervalMs !== desiredMs) {
      clearInterval(state.followTimer);
      state.followIntervalMs = desiredMs;
      state.followTimer = setInterval(pollIncrementalTimeline, desiredMs);
    }
    updateAutoFollowBtn();
  }

  const els = {
    modePill: document.getElementById('dataModeBadge'),
    modeLabel: document.getElementById('dataModeLabel'),
    convSelect: document.getElementById('convSelect'),
    activeCollabBar: document.getElementById('activeCollabBar'),
    lineageBar: document.getElementById('lineageBar'),
    drawerLineagePopover: document.getElementById('drawerLineagePopover'),
    hudInline: document.getElementById('hudInline'),
    filterDrawer: document.getElementById('filterDrawer'),
    toggleFilterDrawerBtn: document.getElementById('toggleFilterDrawerBtn'),
    filterDot: document.getElementById('filterDot'),
    laneFilters: document.getElementById('laneFilters'),
    searchInput: document.getElementById('searchInput'),
    toggleNoiseCheck: document.getElementById('toggleNoiseCheck'),
    timelineScroll: document.getElementById('timelineScroll'),
    timelineStage: document.getElementById('timelineStage'),
    graphSvg: document.getElementById('graphSvg'),
    timelineCanvas: document.getElementById('timelineCanvas'),
    toggleAllFoldBtn: document.getElementById('toggleAllFoldBtn'),
    toggleAllFoldLabel: document.getElementById('toggleAllFoldLabel'),
    toggleAutoFollowBtn: document.getElementById('toggleAutoFollowBtn'),
    toggleAutoFollowLabel: document.getElementById('toggleAutoFollowLabel'),
    toggleAiCondenseBtn: document.getElementById('toggleAiCondenseBtn'),
    toggleInteractionBtn: document.getElementById('toggleInteractionBtn'),
    toggleHighlightBtn: document.getElementById('toggleHighlightBtn'),
    toggleHighlightLabel: document.getElementById('toggleHighlightLabel'),
    standaloneHighlightDot: document.getElementById('standaloneHighlightDot'),
    drawerHighlightPopover: document.getElementById('drawerHighlightPopover'),
    dhpResetBtn: document.getElementById('dhpResetBtn'),
    dhpList: document.getElementById('dhpList'),
    refreshLiveBtn: document.getElementById('refreshLiveBtn'),
    statusHint: document.getElementById('statusHint'),
    themeResolvedHint: document.getElementById('themeResolvedHint'),
    drawerConvBar: document.getElementById('drawerConvBar'),
    drawerConvTitle: document.getElementById('drawerConvTitle'),
    drawerFollowPill: document.getElementById('drawerFollowPill'),
    drawerFollowLabel: document.getElementById('drawerFollowLabel'),
    drawerSettingsBtn: document.getElementById('drawerSettingsBtn'),
    drawerSettingsDot: document.getElementById('drawerSettingsDot'),
    drawerSettingsPopover: document.getElementById('drawerSettingsPopover'),
    dspAiCondenseBtn: document.getElementById('dspAiCondenseBtn'),
    dspAiCondenseState: document.getElementById('dspAiCondenseState'),
    dspInteractionBtn: document.getElementById('dspInteractionBtn'),
    dspInteractionState: document.getElementById('dspInteractionState'),
    dspFoldAllBtn: document.getElementById('dspFoldAllBtn'),
    dspFoldAllState: document.getElementById('dspFoldAllState'),
    dspNoiseBtn: document.getElementById('dspNoiseBtn'),
    dspNoiseState: document.getElementById('dspNoiseState'),
    dspLaneFilters: document.getElementById('dspLaneFilters'),
    dspSearchInput: document.getElementById('dspSearchInput'),
    dspRefreshBtn: document.getElementById('dspRefreshBtn'),
    dspHudInline: document.getElementById('dspHudInline'),
    dspCollabBarBtn: document.getElementById('dspCollabBarBtn'),
    dspCollabBarState: document.getElementById('dspCollabBarState'),
    drawerLockedBar: document.getElementById('drawerLockedBar'),
    drawerLockedText: document.getElementById('drawerLockedText'),
    drawerLockedReturnBtn: document.getElementById('drawerLockedReturnBtn'),
    drawerToast: document.getElementById('drawerToast'),
    jumpLatestBtn: document.getElementById('jumpLatestBtn'),
    jumpLatestDot: document.getElementById('jumpLatestDot'),
    jumpLatestLabel: document.getElementById('jumpLatestLabel'),
    drawerFooter: document.getElementById('drawerFooter'),
    drawerCaptureBtn: document.getElementById('drawerCaptureBtn'),
    drawerCaptureHint: document.getElementById('drawerCaptureHint'),
    replayBar: document.getElementById('replayBar'),
    replayTapeSelect: document.getElementById('replayTapeSelect'),
    replayPlayBtn: document.getElementById('replayPlayBtn'),
    replaySpeedSelect: document.getElementById('replaySpeedSelect'),
    replayPrevBtn: document.getElementById('replayPrevBtn'),
    replayNextBtn: document.getElementById('replayNextBtn'),
    replayResetBtn: document.getElementById('replayResetBtn'),
    replayScrub: document.getElementById('replayScrub'),
    replayFlagTrack: document.getElementById('replayFlagTrack'),
    replayCounter: document.getElementById('replayCounter'),
    replayFlagsBtn: document.getElementById('replayFlagsBtn'),
    replayFlagsPanel: document.getElementById('replayFlagsPanel')
  };

  const mediaDark = window.matchMedia('(prefers-color-scheme: dark)');
  const VALID_CONV_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
  const BOTTOM_CUSHION_MIN_BREATHING_PX = 24;
  const BOTTOM_CUSHION_MAX_ABSORB_PX = 72;
  const BOTTOM_STICKY_THRESHOLD_PX = 80;
  const JUMP_BTN_SHOW_THRESHOLD_PX = 120;
  const AUTO_SCROLL_SETTLE_MS = 650;
  const PROGRAMMATIC_GUARD_MS = 120;
  const BUBBLE_HOLD_MS = 7500;
  const BUBBLE_FADE_IN_MS = 320;
  const BUBBLE_FADE_OUT_MS = 280;
  const BUBBLE_QUIET_DISPATCH_MS = 280;
  const BUBBLE_QUIET_ACK_MS = 260;
  const BUBBLE_ACK_STAGGER_MS = 360;
  const BUBBLE_QUIET_DELIVER_MS = 280;
  const BUBBLE_QUIET_PRAISE_MS = 320;
  const BUBBLE_STACK_GAP_PX = 12;
  let statusHintFlashTimer = 0;
  let drawerToastTimer = 0;
  let openConvReqSeq = 0;
  const pendingOpenConvRequests = new Map();
  const activeScrollTimers = new Map();
  let bubbleOverlayEl = null;
  const bubbleRuntime = {
    epoch: 0,
    entries: new Map(),
    hoveredRowEl: null
  };
  const scrollRuntime = {
    autoScrolling: false,
    nativeSmoothActive: false,
    autoScrollTimer: 0,
    scrollAnimRaf: 0,
    scrollAnimEndAtMs: 0,
    scrollAnimTargetTop: 0,
    deferredScrollTimer: 0,
    deferredScrollQueue: [],
    programmaticGuardUntil: 0,
    lastScrollTop: 0,
    lastScrollWidth: 0,
    postRenderRaf: 0,
    syncEpoch: 0
  };
  const shiftRuntime = {
    active: false,
    startAtMs: 0,
    endAtMs: 0,
    wakeTimer: 0,
    rafId: 0,
    resumeFn: null,
    items: [],
    stagedEls: [],
    stagedBranchIds: new Set(),
    movingBranchIds: new Set(),
    svgTargets: new Map(),
    epoch: 0
  };

  function cleanupPendingOpenConvRequests() {
    for (const entry of pendingOpenConvRequests.values()) {
      if (entry?.timer) clearTimeout(entry.timer);
    }
    pendingOpenConvRequests.clear();
  }

  function clearScrollRevealTimer(el) {
    if (!el) return;
    const prev = activeScrollTimers.get(el);
    if (prev) {
      clearTimeout(prev);
      activeScrollTimers.delete(el);
    }
    el.classList?.remove('is-scrolling');
  }

  function revealScrollbarBriefly(el, delayMs = 900) {
    if (!el || !el.classList) return;
    const prev = activeScrollTimers.get(el);
    if (prev) clearTimeout(prev);
    el.classList.add('is-scrolling');
    const tid = setTimeout(() => {
      activeScrollTimers.delete(el);
      el.classList?.remove('is-scrolling');
    }, delayMs);
    activeScrollTimers.set(el, tid);
  }

  function cleanupDetachedScrollTimers(forceAll = false) {
    for (const [el, tid] of activeScrollTimers.entries()) {
      if (forceAll || !el || el.isConnected === false) {
        clearTimeout(tid);
        activeScrollTimers.delete(el);
        el?.classList?.remove('is-scrolling');
      }
    }
  }

  function prefersReducedMotion() {
    try {
      return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch {
      return false;
    }
  }

  function getTimelineScrollMetrics() {
    const el = els.timelineScroll;
    if (!el) {
      return {
        scrollTop: 0,
        scrollHeight: 0,
        clientHeight: 0,
        clientWidth: 0,
        maxScrollTop: 0,
        distanceFromBottom: 0,
        canMeasure: false,
        isScrollable: false
      };
    }
    const scrollTop = Number.isFinite(el.scrollTop) ? Math.max(0, el.scrollTop) : 0;
    const scrollHeight = Number.isFinite(el.scrollHeight) ? Math.max(0, el.scrollHeight) : 0;
    const clientHeight = Number.isFinite(el.clientHeight) ? Math.max(0, el.clientHeight) : 0;
    const clientWidth = Number.isFinite(el.clientWidth) ? Math.max(0, el.clientWidth) : 0;
    const maxScrollTop = Math.max(0, scrollHeight - clientHeight);
    const distanceFromBottom = Math.max(0, maxScrollTop - scrollTop);
    const canMeasure = clientHeight > 0;
    const isScrollable = canMeasure && maxScrollTop > 2;
    return {
      scrollTop,
      scrollHeight,
      clientHeight,
      clientWidth,
      maxScrollTop,
      distanceFromBottom,
      canMeasure,
      isScrollable
    };
  }

  function isTimelineVisibleForScroll() {
    return Boolean(
      els.timelineScroll &&
      document.visibilityState === 'visible' &&
      (!isDrawerMode() || drawerRuntime.hostVisible) &&
      getTimelineScrollMetrics().canMeasure
    );
  }

  function clearDeferredScrollQueue() {
    if (scrollRuntime.deferredScrollTimer) {
      clearTimeout(scrollRuntime.deferredScrollTimer);
      scrollRuntime.deferredScrollTimer = 0;
    }
    scrollRuntime.deferredScrollQueue = [];
  }

  function applyShiftOffsetToItem(item, offsetY) {
    if (!item?.el) return;
    if (Math.abs(offsetY) <= 0.25) {
      item.el.style?.removeProperty?.('transform');
      item.el.classList?.remove?.('is-shift-moving');
    } else {
      item.el.style?.setProperty?.('transform', `translate3d(0, ${offsetY.toFixed(2)}px, 0)`);
      item.el.classList?.add?.('is-shift-moving');
    }
    const targets = shiftRuntime.svgTargets.get(item.branchId);
    if (!targets) return;
    if (targets.railEl) {
      const nextY2 = Math.max(targets.baseY1, targets.baseY2 + offsetY);
      const nextY1 = targets.y1Follows ? (targets.baseY1 + offsetY) : targets.baseY1;
      targets.railEl.setAttribute?.('y1', String(Number(nextY1.toFixed(2))));
      targets.railEl.setAttribute?.('y2', String(Number(Math.max(nextY1, nextY2).toFixed(2))));
      const len = Math.max(nextY1, nextY2) - nextY1;
      targets.railEl.setAttribute?.('stroke-opacity', len <= 0.5 ? '0' : '1');
    }
    if (targets.guideEl && Number.isFinite(targets.baseGuideY)) {
      const nextGy = Number((targets.baseGuideY + offsetY).toFixed(2));
      targets.guideEl.setAttribute?.('y1', String(nextGy));
      targets.guideEl.setAttribute?.('y2', String(nextGy));
    }
  }

  function finishShiftAnim(expectedEpoch = shiftRuntime.epoch) {
    if (!shiftRuntime.active || expectedEpoch !== shiftRuntime.epoch) return;
    if (shiftRuntime.wakeTimer) {
      clearTimeout(shiftRuntime.wakeTimer);
      shiftRuntime.wakeTimer = 0;
    }
    if (shiftRuntime.rafId) {
      cancelAnimationFrame(shiftRuntime.rafId);
      shiftRuntime.rafId = 0;
    }
    for (const item of shiftRuntime.items) {
      applyShiftOffsetToItem(item, 0);
    }
    for (const el of shiftRuntime.stagedEls) {
      el.classList?.remove?.('is-shift-staging');
      const cls = el.classList;
      const alreadyHasCardAnim = Boolean(
        cls?.contains?.('is-node-choreo') ||
        cls?.contains?.('is-prework-late-reveal') ||
        cls?.contains?.('is-flow-dispatch-run') ||
        cls?.contains?.('is-flow-fast-roundtrip') ||
        cls?.contains?.('is-flow-dispatch-blocked')
      );
      if (!alreadyHasCardAnim) {
        cls?.add?.('is-shift-reveal');
      }
    }
    shiftRuntime.active = false;
    shiftRuntime.resumeFn = null;
    shiftRuntime.startAtMs = 0;
    shiftRuntime.endAtMs = 0;
    shiftRuntime.items = [];
    shiftRuntime.stagedEls = [];
    shiftRuntime.stagedBranchIds.clear();
    shiftRuntime.movingBranchIds.clear();
    shiftRuntime.svgTargets.clear();
    scheduleDrawSvg();
  }

  function cancelShiftAnim({ resetDom = true } = {}) {
    shiftRuntime.epoch++;
    if (shiftRuntime.wakeTimer) {
      clearTimeout(shiftRuntime.wakeTimer);
      shiftRuntime.wakeTimer = 0;
    }
    if (shiftRuntime.rafId) {
      cancelAnimationFrame(shiftRuntime.rafId);
      shiftRuntime.rafId = 0;
    }
    if (resetDom) {
      for (const item of shiftRuntime.items) {
        applyShiftOffsetToItem(item, 0);
      }
      for (const el of shiftRuntime.stagedEls) {
        el.classList?.remove?.('is-shift-staging');
      }
    }
    shiftRuntime.active = false;
    shiftRuntime.resumeFn = null;
    shiftRuntime.startAtMs = 0;
    shiftRuntime.endAtMs = 0;
    shiftRuntime.items = [];
    shiftRuntime.stagedEls = [];
    shiftRuntime.stagedBranchIds.clear();
    shiftRuntime.movingBranchIds.clear();
    shiftRuntime.svgTargets.clear();
  }

  function getActiveFlowEndAtMs(now = nowMs(), { maxBatchId = Infinity, excludeBatchId = 0, includeShift = true } = {}) {
    let maxEnd = 0;
    for (const ledger of [state.branchAnimLedger, state.nodeAnimLedger, state.preworkLateAnimLedger, state.mergeAnimLedger]) {
      for (const entry of ledger.values()) {
        if (!entry) continue;
        const eBatch = Number(entry.batchId || 0);
        if (excludeBatchId > 0 && eBatch === excludeBatchId) continue;
        if (Number.isFinite(maxBatchId) && eBatch > maxBatchId) continue;
        const effStart = getChoreoStartAt(entry);
        const endAt = effStart + entry.durationMs;
        if (
          Number.isFinite(effStart) &&
          Number.isFinite(entry.durationMs) &&
          now >= entry.startedAt - 1000 &&
          endAt > now &&
          endAt > maxEnd
        ) {
          maxEnd = endAt;
        }
      }
    }
    if (includeShift && shiftRuntime.active && shiftRuntime.endAtMs > now) {
      maxEnd = Math.max(maxEnd, shiftRuntime.endAtMs);
    }
    return maxEnd > now ? maxEnd : 0;
  }

  function getRemainingAutoScrollMs(wallNow = Date.now()) {
    if (!scrollRuntime.autoScrolling) return 0;
    const endAt = Number(scrollRuntime.scrollAnimEndAtMs);
    if (!Number.isFinite(endAt) || endAt <= wallNow) return 0;
    return endAt - wallNow;
  }

  function armNextDeferredScrollTimer(now = nowMs()) {
    if (scrollRuntime.deferredScrollTimer) {
      clearTimeout(scrollRuntime.deferredScrollTimer);
      scrollRuntime.deferredScrollTimer = 0;
    }
    if (!Array.isArray(scrollRuntime.deferredScrollQueue) || scrollRuntime.deferredScrollQueue.length === 0) {
      return;
    }
    const head = scrollRuntime.deferredScrollQueue[0];
    const delayMs = Math.max(8, Math.round(head.runAtMs - now));
    const targetConvEpoch = head.convEpoch;
    const targetModeEpoch = head.modeEpoch;
    const targetSyncEpoch = head.syncEpoch;
    scrollRuntime.deferredScrollTimer = setTimeout(() => {
      scrollRuntime.deferredScrollTimer = 0;
      if (
        state.convEpoch !== targetConvEpoch ||
        state.modeEpoch !== targetModeEpoch ||
        scrollRuntime.syncEpoch !== targetSyncEpoch ||
        !state.pinnedToBottom ||
        !isTimelineVisibleForScroll() ||
        prefersReducedMotion()
      ) {
        clearDeferredScrollQueue();
        return;
      }
      const fireNow = nowMs();
      let blockingEnd = getActiveFlowEndAtMs(fireNow, {
        maxBatchId: head.batchId > 0 ? head.batchId - 1 : Infinity,
        excludeBatchId: head.batchId,
        includeShift: true
      });
      const scrollRemainMs = getRemainingAutoScrollMs();
      if (scrollRemainMs > 8) {
        blockingEnd = Math.max(blockingEnd, fireNow + scrollRemainMs);
      }
      if (blockingEnd > fireNow + 8 && (head.retries || 0) < 6) {
        head.runAtMs = blockingEnd;
        head.retries = (head.retries || 0) + 1;
        armNextDeferredScrollTimer(fireNow);
        return;
      }
      scrollRuntime.deferredScrollQueue.shift();
      const latestMetrics = getTimelineScrollMetrics();
      const curTop = latestMetrics.scrollTop;
      const destTop = Math.min(head.targetTop, latestMetrics.maxScrollTop);
      if (destTop > curTop + 2) {
        const durMs = head.durMs > 0 ? head.durMs : computeChoreoScrollDurMs(destTop - curTop);
        animateTimelineScrollTo(curTop, destTop, durMs);
      } else if (destTop > curTop) {
        scrollRuntime.programmaticGuardUntil = Date.now() + PROGRAMMATIC_GUARD_MS;
        els.timelineScroll.scrollTop = destTop;
        scrollRuntime.lastScrollTop = destTop;
      }
      if (scrollRuntime.deferredScrollQueue.length > 0) {
        armNextDeferredScrollTimer(fireNow);
      }
    }, delayMs);
  }

  function enqueueDeferredScroll(job) {
    if (!job || !Number.isFinite(job.runAtMs)) return;
    const prev = scrollRuntime.deferredScrollQueue[0] || null;
    if (prev) {
      const nextBatch = Number(job.batchId) || 0;
      scrollRuntime.deferredScrollQueue = [{
        ...job,
        runAtMs: Math.max(prev.runAtMs, job.runAtMs),
        targetTop: job.targetTop,
        batchId: nextBatch,
        retries: 0
      }];
    } else {
      scrollRuntime.deferredScrollQueue = [{ ...job, retries: 0 }];
    }
    armNextDeferredScrollTimer(nowMs());
  }

  function cancelAutoScroll(haltNative = false) {
    const wasAutoScrolling = scrollRuntime.autoScrolling;
    const wasNativeSmooth = scrollRuntime.nativeSmoothActive;
    scrollRuntime.autoScrolling = false;
    scrollRuntime.nativeSmoothActive = false;
    scrollRuntime.scrollAnimEndAtMs = 0;
    scrollRuntime.scrollAnimTargetTop = 0;
    clearDeferredScrollQueue();
    if (scrollRuntime.autoScrollTimer) {
      clearTimeout(scrollRuntime.autoScrollTimer);
      scrollRuntime.autoScrollTimer = 0;
    }
    if (scrollRuntime.scrollAnimRaf) {
      cancelAnimationFrame(scrollRuntime.scrollAnimRaf);
      scrollRuntime.scrollAnimRaf = 0;
    }
    if (scrollRuntime.postRenderRaf) {
      cancelAnimationFrame(scrollRuntime.postRenderRaf);
      scrollRuntime.postRenderRaf = 0;
    }
    if (haltNative && wasAutoScrolling && wasNativeSmooth && els.timelineScroll && isTimelineVisibleForScroll()) {
      const curTop = getTimelineScrollMetrics().scrollTop;
      if (typeof els.timelineScroll.scrollTo === 'function') {
        try {
          els.timelineScroll.scrollTo({ top: curTop, behavior: 'instant' });
        } catch {
          els.timelineScroll.scrollTop = curTop;
        }
      } else {
        els.timelineScroll.scrollTop = curTop;
      }
      scrollRuntime.lastScrollTop = curTop;
    }
  }

  function getLastVisibleRowCushionState(minBreathingPx = BOTTOM_CUSHION_MIN_BREATHING_PX) {
    const scrollRect = els.timelineScroll?.getBoundingClientRect?.();
    const rows = els.timelineCanvas?.querySelectorAll?.('.tl-row');
    const lastRowEl = rows && rows.length > 0 ? rows[rows.length - 1] : null;
    const lastRowRect = lastRowEl?.getBoundingClientRect?.();
    if (
      !scrollRect ||
      !lastRowRect ||
      !(scrollRect.height > 0) ||
      !(lastRowRect.height > 0) ||
      !(lastRowRect.width > 0)
    ) {
      return { measurable: false, comfortable: false, breathingPx: NaN };
    }
    const breathingPx = scrollRect.bottom - lastRowRect.bottom;
    const topInView = lastRowRect.top >= scrollRect.top - 2;
    return {
      measurable: true,
      comfortable: topInView && breathingPx >= minBreathingPx,
      breathingPx
    };
  }

  function isWithinStickyBottom(metrics = getTimelineScrollMetrics()) {
    if (!metrics.canMeasure) return state.pinnedToBottom;
    if (!metrics.isScrollable) return true;
    if (metrics.distanceFromBottom <= BOTTOM_STICKY_THRESHOLD_PX) return true;
    const cushion = getLastVisibleRowCushionState(BOTTOM_CUSHION_MIN_BREATHING_PX);
    return cushion.measurable && cushion.comfortable && metrics.distanceFromBottom <= JUMP_BTN_SHOW_THRESHOLD_PX;
  }

  function updateJumpLatestBtn() {
    const btn = els.jumpLatestBtn;
    if (!btn) return;
    if (!state.activeTimeline || !state.hasRenderedRows) {
      btn.classList.add('hidden');
      btn.classList.remove('has-updates');
      els.jumpLatestDot?.classList.add('hidden');
      return;
    }
    const metrics = getTimelineScrollMetrics();
    if (!metrics.canMeasure || !metrics.isScrollable) {
      btn.classList.add('hidden');
      btn.classList.remove('has-updates');
      els.jumpLatestDot?.classList.add('hidden');
      return;
    }
    const showBtn =
      !state.pinnedToBottom &&
      !scrollRuntime.autoScrolling &&
      (metrics.distanceFromBottom > JUMP_BTN_SHOW_THRESHOLD_PX ||
        (state.hasUnseenUpdates && !isWithinStickyBottom(metrics)));
    btn.classList.toggle('hidden', !showBtn);
    btn.classList.toggle('has-updates', Boolean(state.hasUnseenUpdates));
    els.jumpLatestDot?.classList.toggle('hidden', !state.hasUnseenUpdates);
    if (els.jumpLatestLabel) {
      els.jumpLatestLabel.textContent = state.hasUnseenUpdates ? '有新进展' : '回最新';
    }
    btn.title = state.hasUnseenUpdates
      ? '有新进展，点击回到底部查看'
      : '回到底部查看最新进展';
  }

  function computeChoreoScrollDurMs(deltaPx) {
    const delta = Number(deltaPx) || 0;
    if (delta <= CHOREO_TIMING.scrollDeltaThresholdPx) return 0;
    if (delta <= 8) {
      return Math.round(Math.max(180, 140 + delta * 24));
    }
    return Math.round(
      Math.max(
        CHOREO_TIMING.scrollDurMinMs,
        Math.min(
          CHOREO_TIMING.scrollDurMaxMs,
          CHOREO_TIMING.scrollDurBaseMs + delta * CHOREO_TIMING.scrollDurPerPxMs
        )
      )
    );
  }

  function animateTimelineScrollTo(fromTop, toTop, durationMs) {
    if (!els.timelineScroll) return false;
    if (!isTimelineVisibleForScroll()) {
      state.pendingScrollMode = 'smooth';
      updateJumpLatestBtn();
      return false;
    }
    if (scrollRuntime.nativeSmoothActive) {
      scrollRuntime.nativeSmoothActive = false;
      const curTop = getTimelineScrollMetrics().scrollTop;
      if (typeof els.timelineScroll.scrollTo === 'function') {
        try {
          els.timelineScroll.scrollTo({ top: curTop, behavior: 'instant' });
        } catch {
          els.timelineScroll.scrollTop = curTop;
        }
      } else {
        els.timelineScroll.scrollTop = curTop;
      }
      scrollRuntime.lastScrollTop = curTop;
    }
    if (scrollRuntime.autoScrollTimer) {
      clearTimeout(scrollRuntime.autoScrollTimer);
      scrollRuntime.autoScrollTimer = 0;
    }
    if (scrollRuntime.scrollAnimRaf) {
      cancelAnimationFrame(scrollRuntime.scrollAnimRaf);
      scrollRuntime.scrollAnimRaf = 0;
    }
    if (scrollRuntime.postRenderRaf) {
      cancelAnimationFrame(scrollRuntime.postRenderRaf);
      scrollRuntime.postRenderRaf = 0;
    }
    const delta = toTop - fromTop;
    if (durationMs <= 0 || prefersReducedMotion() || Math.abs(delta) <= 2) {
      const liveMax = getTimelineScrollMetrics().maxScrollTop;
      const finalTop = Math.min(toTop, liveMax);
      scrollRuntime.autoScrolling = false;
      scrollRuntime.nativeSmoothActive = false;
      scrollRuntime.scrollAnimEndAtMs = 0;
      scrollRuntime.scrollAnimTargetTop = 0;
      scrollRuntime.programmaticGuardUntil = Date.now() + PROGRAMMATIC_GUARD_MS;
      els.timelineScroll.scrollTop = finalTop;
      scrollRuntime.lastScrollTop = finalTop;
      state.pendingScrollMode = null;
      state.hasUnseenUpdates = false;
      updateJumpLatestBtn();
      return true;
    }

    const seq = scrollRuntime.syncEpoch;
    const startMs = Date.now();
    scrollRuntime.autoScrolling = true;
    scrollRuntime.nativeSmoothActive = false;
    scrollRuntime.scrollAnimEndAtMs = startMs + durationMs;
    scrollRuntime.scrollAnimTargetTop = Math.min(toTop, getTimelineScrollMetrics().maxScrollTop);
    scrollRuntime.programmaticGuardUntil = startMs + PROGRAMMATIC_GUARD_MS;
    els.timelineScroll.scrollTop = fromTop;
    scrollRuntime.lastScrollTop = fromTop;
    state.pendingScrollMode = null;
    state.hasUnseenUpdates = false;
    updateJumpLatestBtn();

    const step = () => {
      scrollRuntime.scrollAnimRaf = 0;
      if (!scrollRuntime.autoScrolling || seq !== scrollRuntime.syncEpoch || !isTimelineVisibleForScroll()) {
        scrollRuntime.scrollAnimEndAtMs = 0;
        scrollRuntime.scrollAnimTargetTop = 0;
        return;
      }
      const now = Date.now();
      const rawT = Math.min(1, Math.max(0, (now - startMs) / durationMs));
      const eased = 0.5 * (1 - Math.cos(Math.PI * rawT));
      const liveMax = getTimelineScrollMetrics().maxScrollTop;
      const clampedTo = Math.min(toTop, liveMax);
      const rawNext = rawT >= 1 ? clampedTo : Math.round(fromTop + (clampedTo - fromTop) * eased);
      const nextTop = Math.min(rawNext, liveMax);
      scrollRuntime.scrollAnimTargetTop = clampedTo;
      scrollRuntime.programmaticGuardUntil = now + PROGRAMMATIC_GUARD_MS;
      els.timelineScroll.scrollTop = nextTop;
      scrollRuntime.lastScrollTop = Math.min(nextTop, liveMax);
      if (rawT >= 1) {
        scrollRuntime.autoScrolling = false;
        scrollRuntime.scrollAnimEndAtMs = 0;
        scrollRuntime.scrollAnimTargetTop = 0;
        updateJumpLatestBtn();
        return;
      }
      let reenteredSync = false;
      let isInsideSchedule = true;
      scrollRuntime.scrollAnimRaf = requestAnimationFrame(() => {
        if (isInsideSchedule) {
          reenteredSync = true;
          return;
        }
        step();
      });
      isInsideSchedule = false;
      if (reenteredSync) {
        scrollRuntime.scrollAnimRaf = 0;
        if (!scrollRuntime.autoScrolling || seq !== scrollRuntime.syncEpoch) return;
        const syncLiveMax = getTimelineScrollMetrics().maxScrollTop;
        const finalTop = Math.min(toTop, syncLiveMax);
        scrollRuntime.programmaticGuardUntil = Date.now() + PROGRAMMATIC_GUARD_MS;
        els.timelineScroll.scrollTop = finalTop;
        scrollRuntime.lastScrollTop = Math.min(finalTop, syncLiveMax);
        scrollRuntime.autoScrolling = false;
        scrollRuntime.scrollAnimEndAtMs = 0;
        scrollRuntime.scrollAnimTargetTop = 0;
        updateJumpLatestBtn();
      }
    };

    let reenteredSync = false;
    let isInsideSchedule = true;
    scrollRuntime.scrollAnimRaf = requestAnimationFrame(() => {
      if (isInsideSchedule) {
        reenteredSync = true;
        return;
      }
      step();
    });
    isInsideSchedule = false;
    if (reenteredSync) {
      scrollRuntime.scrollAnimRaf = 0;
      if (!scrollRuntime.autoScrolling || seq !== scrollRuntime.syncEpoch) return true;
      const syncLiveMax = getTimelineScrollMetrics().maxScrollTop;
      const finalTop = Math.min(toTop, syncLiveMax);
      scrollRuntime.programmaticGuardUntil = Date.now() + PROGRAMMATIC_GUARD_MS;
      els.timelineScroll.scrollTop = finalTop;
      scrollRuntime.lastScrollTop = Math.min(finalTop, syncLiveMax);
      scrollRuntime.autoScrolling = false;
      scrollRuntime.scrollAnimEndAtMs = 0;
      scrollRuntime.scrollAnimTargetTop = 0;
      updateJumpLatestBtn();
    }
    return true;
  }

  function buildThinkingDotDelayStyle(anchorMs, nowMs) {
    const dur = CHOREO_TIMING.thinkingDotPulseDurMs;
    const d1 = computePhaseDelayStr(Number.isFinite(anchorMs) ? anchorMs : undefined, dur, 0, nowMs);
    const d2 = computePhaseDelayStr(Number.isFinite(anchorMs) ? anchorMs + 180 : undefined, dur, 180, nowMs);
    const d3 = computePhaseDelayStr(Number.isFinite(anchorMs) ? anchorMs + 360 : undefined, dur, 360, nowMs);
    return `--dot-delay-1:${d1};--dot-delay-2:${d2};--dot-delay-3:${d3};`;
  }

  function applyThinkingDotDelaysToEl(el, anchorMs, nowMs) {
    if (!el?.style?.setProperty) return;
    const dur = CHOREO_TIMING.thinkingDotPulseDurMs;
    el.style.setProperty('--dot-delay-1', computePhaseDelayStr(Number.isFinite(anchorMs) ? anchorMs : undefined, dur, 0, nowMs));
    el.style.setProperty('--dot-delay-2', computePhaseDelayStr(Number.isFinite(anchorMs) ? anchorMs + 180 : undefined, dur, 180, nowMs));
    el.style.setProperty('--dot-delay-3', computePhaseDelayStr(Number.isFinite(anchorMs) ? anchorMs + 360 : undefined, dur, 360, nowMs));
  }

  function scheduleRingRetractCleanup() {
    clearRingRetractTimers();
    if (prefersReducedMotion()) return;
    const retractAvatars = els.timelineCanvas?.querySelectorAll?.('.rail-avatar.is-ring-retracting') || [];
    if (retractAvatars.length === 0) return;
    const targetConvEpoch = state.convEpoch;
    const targetModeEpoch = state.modeEpoch;
    for (const avEl of retractAvatars) {
      const hostRow = avEl.closest?.('[data-choreo-id]') || null;
      const rawRetract = hostRow?.style?.getPropertyValue?.('--retract-elapsed') || '';
      const rawFlow = hostRow?.style?.getPropertyValue?.('--flow-elapsed') || '';
      const rawStyleAttr = hostRow?.getAttribute?.('style') || '';
      const retractM = rawRetract
        ? rawRetract.match(/(-?\d+(?:\.\d+)?)/)
        : rawStyleAttr.match(/--retract-elapsed:\s*(-?\d+(?:\.\d+)?)ms/);
      const flowM = rawFlow
        ? rawFlow.match(/(-?\d+(?:\.\d+)?)/)
        : rawStyleAttr.match(/--flow-elapsed:\s*(-?\d+(?:\.\d+)?)ms/);
      const elapsedMs = retractM
        ? Number(retractM[1])
        : (flowM ? Number(flowM[1]) : 0);
      const safeElapsed = Number.isFinite(elapsedMs)
        ? Math.max(-CHOREO_TIMING.maxPulseAnchorLeadMs, elapsedMs)
        : 0;
      const delayMs = Math.max(20, Math.round(CHOREO_TIMING.ringRetractDurMs - safeElapsed + 20));
      const tid = setTimeout(() => {
        if (state.convEpoch !== targetConvEpoch || state.modeEpoch !== targetModeEpoch) return;
        if (avEl.isConnected === false) return;
        avEl.classList?.remove?.('is-ring-retracting');
      }, delayMs);
      state.ringRetractTimers.push(tid);
    }
  }

  function stampBatchScrollLead(batchId, leadMs, now = nowMs()) {
    if (!batchId || !(leadMs > 0)) return;
    for (const ledger of [state.branchAnimLedger, state.nodeAnimLedger, state.preworkLateAnimLedger, state.mergeAnimLedger]) {
      for (const [key, entry] of ledger.entries()) {
        if (entry && entry.batchId === batchId) {
          if (ledger === state.nodeAnimLedger && entry.handoffFromThinking) continue;
          entry.scrollLeadMs = leadMs;
          if (ledger === state.branchAnimLedger && entry.type === 'dispatch-run') {
            const avOff = Number.isFinite(entry.avatarOffsetMs) ? entry.avatarOffsetMs : CHOREO_TIMING.dispatchAvatarOffsetMs;
            state.branchPulseAnchors.set(key, getChoreoStartAt(entry) + avOff);
          } else if (ledger === state.nodeAnimLedger && (key === '__live_thinking__' || entry.kind === 'checkpoint')) {
            const avOff = Number.isFinite(entry.avatarOffsetMs) ? entry.avatarOffsetMs : CHOREO_TIMING.nodeAvatarOffsetMs;
            state.branchPulseAnchors.set(key, getChoreoStartAt(entry) + avOff);
          }
        }
      }
    }
    const batchEls = els.timelineCanvas?.querySelectorAll?.(`[data-choreo-batch="${batchId}"]`) || [];
    for (const el of batchEls) {
      const cType = el.dataset?.choreoType || '';
      const cId = el.dataset?.choreoId || '';
      if (!cType || !cId) continue;
      let active = null;
      if (cType === 'branch') active = getActiveBranchAnim(cId, now);
      else if (cType === 'node') active = getActiveNodeAnim(cId, now);
      else if (cType === 'prework-late') active = getActivePreworkLateAnim(cId, now);
      else if (cType === 'merge') active = getActiveMergeAnim(cId, now);
      if (active) {
        el.style?.setProperty?.('--flow-elapsed', `${Math.round(active.elapsed)}ms`);
        if (cType === 'branch' && active.type === 'merge-return') {
          el.style?.setProperty?.('--retract-elapsed', `${Math.round(active.elapsed)}ms`);
        }
        if (
          (cType === 'branch' && active.type === 'dispatch-run') ||
          (cType === 'node' && (cId === '__live_thinking__' || cId.startsWith('cp:')))
        ) {
          const anchorMs = state.branchPulseAnchors.get(cId);
          const ringDelay = computePhaseDelayStr(
            anchorMs,
            CHOREO_TIMING.ringSpinDurMs,
            0,
            now,
            cId
          );
          el.style?.setProperty?.('--ag-ring-delay', ringDelay);
          if (cType === 'node' && (cId === '__live_thinking__' || cId.startsWith('cp:'))) {
            applyThinkingDotDelaysToEl(el, anchorMs, now);
          }
        }
      }
    }
    scheduleChoreoRevealTimer(now);
  }

  function scrollTimelineToBottom(mode = 'instant', opts = {}) {
    if (!els.timelineScroll) return false;
    if (!isTimelineVisibleForScroll()) {
      state.pendingScrollMode = state.pendingScrollMode === 'instant' ? 'instant' : mode;
      updateJumpLatestBtn();
      return false;
    }
    const { maxScrollTop, scrollTop } = getTimelineScrollMetrics();
    const customDurMs = Number(opts?.customDurMs) || 0;
    if (mode === 'smooth' && customDurMs > 0 && !prefersReducedMotion()) {
      return animateTimelineScrollTo(scrollTop, maxScrollTop, customDurMs);
    }
    if (scrollRuntime.autoScrollTimer) {
      clearTimeout(scrollRuntime.autoScrollTimer);
      scrollRuntime.autoScrollTimer = 0;
    }
    if (scrollRuntime.scrollAnimRaf) {
      cancelAnimationFrame(scrollRuntime.scrollAnimRaf);
      scrollRuntime.scrollAnimRaf = 0;
    }
    const useSmooth =
      mode === 'smooth' &&
      !prefersReducedMotion() &&
      typeof els.timelineScroll.scrollTo === 'function' &&
      Math.abs(maxScrollTop - scrollTop) > 4;
    scrollRuntime.programmaticGuardUntil = Date.now() + PROGRAMMATIC_GUARD_MS;
    scrollRuntime.lastScrollTop = scrollTop;
    if (useSmooth) {
      scrollRuntime.autoScrolling = true;
      scrollRuntime.nativeSmoothActive = true;
      try {
        els.timelineScroll.scrollTo({ top: maxScrollTop, behavior: 'smooth' });
      } catch {
        els.timelineScroll.scrollTop = maxScrollTop;
        scrollRuntime.lastScrollTop = maxScrollTop;
        scrollRuntime.autoScrolling = false;
        scrollRuntime.nativeSmoothActive = false;
      }
      if (scrollRuntime.autoScrolling) {
        const settleSeq = scrollRuntime.syncEpoch;
        scrollRuntime.autoScrollTimer = setTimeout(() => {
          scrollRuntime.autoScrollTimer = 0;
          if (!scrollRuntime.autoScrolling) return;
          scrollRuntime.autoScrolling = false;
          scrollRuntime.nativeSmoothActive = false;
          if (
            settleSeq === scrollRuntime.syncEpoch &&
            state.pinnedToBottom &&
            isTimelineVisibleForScroll()
          ) {
            const latestMetrics = getTimelineScrollMetrics();
            if (latestMetrics.distanceFromBottom > 2) {
              scrollRuntime.programmaticGuardUntil = Date.now() + PROGRAMMATIC_GUARD_MS;
              els.timelineScroll.scrollTop = latestMetrics.maxScrollTop;
              scrollRuntime.lastScrollTop = latestMetrics.maxScrollTop;
            }
          }
          updateJumpLatestBtn();
        }, AUTO_SCROLL_SETTLE_MS);
      }
    } else {
      scrollRuntime.autoScrolling = false;
      scrollRuntime.nativeSmoothActive = false;
      els.timelineScroll.scrollTop = maxScrollTop;
      scrollRuntime.lastScrollTop = maxScrollTop;
    }
    state.pendingScrollMode = null;
    state.hasUnseenUpdates = false;
    updateJumpLatestBtn();
    return true;
  }

  function schedulePostRenderScroll(mode = 'instant') {
    if (scrollRuntime.postRenderRaf) {
      cancelAnimationFrame(scrollRuntime.postRenderRaf);
      scrollRuntime.postRenderRaf = 0;
    }
    if (!isTimelineVisibleForScroll()) {
      state.pendingScrollMode = state.pendingScrollMode === 'instant' ? 'instant' : mode;
      updateJumpLatestBtn();
      return;
    }
    const seq = ++scrollRuntime.syncEpoch;
    if (mode === 'instant') {
      scrollTimelineToBottom('instant');
      scrollRuntime.postRenderRaf = requestAnimationFrame(() => {
        scrollRuntime.postRenderRaf = 0;
        if (seq !== scrollRuntime.syncEpoch || !state.pinnedToBottom || scrollRuntime.autoScrolling) return;
        scrollTimelineToBottom('instant');
      });
      return;
    }
    scrollRuntime.postRenderRaf = requestAnimationFrame(() => {
      scrollRuntime.postRenderRaf = 0;
      if (seq !== scrollRuntime.syncEpoch || !state.pinnedToBottom) return;
      scrollTimelineToBottom('smooth');
    });
  }

  function flushPendingScrollIfVisible({ preferInstant = false } = {}) {
    if (
      !state.pinnedToBottom &&
      state.pendingRestoreScrollTop !== null &&
      state.activeTimeline &&
      state.hasRenderedRows &&
      isTimelineVisibleForScroll()
    ) {
      const { maxScrollTop } = getTimelineScrollMetrics();
      const targetTop = Math.min(Math.max(0, Number(state.pendingRestoreScrollTop) || 0), maxScrollTop);
      scrollRuntime.programmaticGuardUntil = Math.max(
        scrollRuntime.programmaticGuardUntil,
        Date.now() + PROGRAMMATIC_GUARD_MS
      );
      els.timelineScroll.scrollTop = targetTop;
      scrollRuntime.lastScrollTop = targetTop;
      state.pendingRestoreScrollTop = null;
      updateJumpLatestBtn();
      return;
    }
    if (
      state.pendingScrollMode &&
      state.pinnedToBottom &&
      state.activeTimeline &&
      state.hasRenderedRows &&
      isTimelineVisibleForScroll()
    ) {
      const mode = preferInstant ? 'instant' : state.pendingScrollMode;
      schedulePostRenderScroll(mode);
      return;
    }
    updateJumpLatestBtn();
  }

  function hashTextFast(str) {
    const s = String(str || '');
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `${s.length}:${(h >>> 0).toString(36)}`;
  }

  function buildTimelineProgressSig(timeline) {
    const nodes = Array.isArray(timeline?.nodes) ? timeline.nodes : [];
    const la = timeline?.liveActivity;
    const laSig = la
      ? `LA:${la.active ? 1 : 0}:${la.phase || ''}:${la.turnKey || ''}:${hashTextFast(la.label)}:${la.isHostRunning ? 1 : 0}`
      : '';
    if (nodes.length === 0) return laSig;
    const nodesSig = nodes
      .map((n) => {
        const titleSig = hashTextFast(n?.title);
        const contentSig = hashTextFast(n?.content);
        const concSig = hashTextFast(n?.conclusion);
        const topicSig = hashTextFast(n?.localTopic);
        const exCount = Array.isArray(n?.exchanges) ? n.exchanges.length : 0;
        const brSig = Array.isArray(n?.branches)
          ? n.branches
              .map(
                (b) =>
                  `${b?.id || ''}:${b?.status || ''}:${hashTextFast(b?.statusLabel)}:${hashTextFast(b?.summary)}:${hashTextFast(b?.result)}:${hashTextFast(b?.followUpSummary)}:${hashTextFast(b?.checkinNote?.brief)}`
              )
              .join(',')
          : '';
        return `${n?.id || ''}:${n?.kind || ''}:${titleSig}:${contentSig}:${concSig}:${topicSig}:${exCount}[${brSig}]`;
      })
      .join('|');
    return laSig ? `${nodesSig}|${laSig}` : nodesSig;
  }

  function handleUserScrollInterrupt(fromUpwardIntent = false) {
    safeDiag(() => window.AgyTimelineDiag?.markUserInteraction?.('scroll', nowMs()));
    scrollRuntime.syncEpoch++;
    scrollRuntime.programmaticGuardUntil = 0;
    const hadPendingScroll = Boolean(
      scrollRuntime.autoScrolling ||
      scrollRuntime.deferredScrollTimer ||
      scrollRuntime.deferredScrollQueue.length > 0
    );
    clearDeferredScrollQueue();
    if (scrollRuntime.autoScrolling) {
      cancelAutoScroll(true);
    }
    if (hadPendingScroll) {
      if (fromUpwardIntent) {
        state.pinnedToBottom = false;
      }
      updateJumpLatestBtn();
    }
  }

  function showDrawerToast(msg, durationMs = 2600) {
    if (!isDrawerMode() || !els.drawerToast) return;
    if (drawerToastTimer) clearTimeout(drawerToastTimer);
    els.drawerToast.textContent = msg;
    els.drawerToast.classList.remove('hidden');
    drawerToastTimer = setTimeout(() => {
      drawerToastTimer = 0;
      els.drawerToast?.classList.add('hidden');
    }, durationMs);
  }

  // ═══ §3 宿主通信与通用辅助函数 ═══
  function canHostOpenConversation() {
    if (typeof window.sidecar?.ui?.toggleConversation === 'function') return true;
    return isDrawerMode();
  }

  function setBaseStatusHint(text) {
    if (statusHintFlashTimer) {
      clearTimeout(statusHintFlashTimer);
      statusHintFlashTimer = 0;
    }
    if (!els.statusHint) return;
    els.statusHint.dataset.baseText = text;
    els.statusHint.textContent = text;
  }

  function flashStatusHint(msg, durationMs = 2800) {
    showDrawerToast(msg, durationMs);
    if (!els.statusHint) return;
    if (!els.statusHint.dataset.baseText) {
      els.statusHint.dataset.baseText = els.statusHint.textContent || '';
    }
    if (statusHintFlashTimer) clearTimeout(statusHintFlashTimer);
    els.statusHint.textContent = msg;
    statusHintFlashTimer = setTimeout(() => {
      statusHintFlashTimer = 0;
      if (els.statusHint && els.statusHint.dataset.baseText) {
        els.statusHint.textContent = els.statusHint.dataset.baseText;
      }
    }, durationMs);
  }

  function flashButtonLabel(btn, nextText, durationMs = 1500) {
    if (!btn) return;
    if (!btn.dataset.origHtml) {
      btn.dataset.origHtml = btn.innerHTML;
    }
    if (btn._flashTimer) clearTimeout(btn._flashTimer);
    btn.textContent = nextText;
    btn._flashTimer = setTimeout(() => {
      btn._flashTimer = 0;
      if (btn.isConnected && btn.dataset.origHtml) {
        btn.innerHTML = btn.dataset.origHtml;
      }
    }, durationMs);
  }

  async function copyConversationLinkFallback(convId, title, triggerBtn = null, customSuccessMsg = '', customFailPrefix = '') {
    const label = String(title || '目标对话').replace(/[\[\]\r\n]/g, ' ').trim() || '目标对话';
    const mdLink = `[${label}](conversation://${convId})`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(mdLink);
        flashButtonLabel(triggerBtn, '✓ 已复制链接');
        flashStatusHint(customSuccessMsg || '当前环境未开放宿主直跳，已复制对话链接（可粘贴点开，或直接点「看时间线」）');
        return true;
      }
    } catch {
      // Clipboard blocked in sandboxed iframe/file context
    }
    const prefix = customFailPrefix ? `${customFailPrefix}，` : '';
    flashStatusHint(`${prefix}目标对话 ID：${convId}（可点预览先看时间线）`);
    return false;
  }

  function switchToTargetTimeline(convId, title = '') {
    const id = String(convId || '').trim();
    if (!VALID_CONV_ID_RE.test(id)) return;
    if (id === state.activeConvId) {
      flashStatusHint('当前已在查看该对话的时间线');
      return;
    }
    if (state.dataMode === 'live') {
      state.userPinnedConv = true;
      drawerRuntime.syncEpoch++;
      mcpRuntime.openSource = 'user_select';
      if (!state.conversations.some((c) => c.id === id)) {
        state.conversations.unshift({
          id,
          title: String(title || '').trim() || `对话 ${id.slice(0, 8)}`,
          lanes: [],
          hasLineage: true
        });
        state.lastConvListSig = '';
      }
    }
    selectConversation(id);
  }

  async function openTargetConversation(convId, title = '', triggerBtn = null) {
    const id = String(convId || '').trim();
    if (!VALID_CONV_ID_RE.test(id)) return;
    const cleanTitle = String(title || '').trim();
    if (state.dataMode === 'mock') {
      switchToTargetTimeline(id, cleanTitle);
      flashStatusHint('示例模式已在时间线内切换至目标示例对话');
      return;
    }
    if (typeof window.sidecar?.ui?.toggleConversation === 'function') {
      try {
        window.sidecar.ui.toggleConversation(id);
        flashButtonLabel(triggerBtn, '✓ 已请求跳转');
        flashStatusHint(`已请求 Antigravity 打开对话：${cleanTitle || id.slice(0, 8)}`);
        return;
      } catch {
        // Fall back to copying conversation:// link if host API throws
      }
    }
    if (isDrawerMode()) {
      cleanupPendingOpenConvRequests();
      const requestId = `oc-${++openConvReqSeq}`;
      const timer = setTimeout(() => {
        const entry = pendingOpenConvRequests.get(requestId);
        if (!entry) return;
        pendingOpenConvRequests.delete(requestId);
        void copyConversationLinkFallback(
          entry.convId,
          entry.title,
          entry.triggerBtn,
          '宿主未响应切对话请求，已复制对话链接（可点预览先看时间线）',
          '宿主未响应切对话请求且剪贴板不可用'
        );
      }, 2400);
      pendingOpenConvRequests.set(requestId, {
        convId: id,
        title: cleanTitle,
        triggerBtn,
        timer
      });
      try {
        window.parent.postMessage(
          { type: 'agy-timeline:open-conv', requestId, conversationId: id, title: cleanTitle },
          getDrawerTargetOrigin()
        );
        return;
      } catch {
        clearTimeout(timer);
        pendingOpenConvRequests.delete(requestId);
        // Fall back to copying conversation:// link if postMessage throws
      }
    }
    await copyConversationLinkFallback(id, cleanTitle, triggerBtn);
  }

  function getSidecarToken() {
    const meta = document.querySelector('meta[name="agy-sidecar-token"]');
    if (meta && meta.content && meta.content.trim()) {
      return meta.content.trim();
    }
    return getHostSidecarConfig().token;
  }

  async function mcpApiFetch(url, extraHeaders = {}) {
    const parsed = new URL(url, 'http://mcp.local');
    const pathname = parsed.pathname;
    const { createResponseShim } = window.AgyTimelineMcpBridge;

    if (pathname === '/api/health') {
      const res = await mcpRuntime.bridge.callServerTool('app_health', {});
      const sc = res?.structuredContent || {};
      return createResponseShim(res?.isError ? sc.status || 500 : 200, sc);
    }

    if (pathname === '/api/conversations') {
      const rawLimit = Number.parseInt(parsed.searchParams.get('limit') || '35', 10);
      const limit = Number.isFinite(rawLimit) ? rawLimit : 35;
      const current = String(parsed.searchParams.get('current') || '').trim();
      const res = await mcpRuntime.bridge.callServerTool('app_list_conversations', {
        limit,
        ...(current ? { current } : {})
      });
      const sc = res?.structuredContent || {};
      return createResponseShim(res?.isError ? sc.status || 500 : 200, sc);
    }

    if (pathname === '/api/timeline') {
      const id = String(parsed.searchParams.get('id') || '').trim();
      const aiParam = parsed.searchParams.get('ai');
      const ai = aiParam !== '0' && aiParam !== 'false';
      const ifNoneMatch = String(
        extraHeaders['If-None-Match'] || extraHeaders['if-none-match'] || ''
      ).trim();
      const res = await mcpRuntime.bridge.callServerTool('app_get_timeline', {
        id,
        ai,
        ...(ifNoneMatch ? { ifNoneMatch } : {})
      });
      const sc = res?.structuredContent || {};
      if (res?.isError) {
        return createResponseShim(sc.status || 500, sc);
      }
      if (sc.notModified) {
        return createResponseShim(304, null, { etag: sc.etag || '' });
      }
      return createResponseShim(200, { timeline: sc.timeline }, { etag: sc.etag || '' });
    }

    return createResponseShim(404, { error: 'API route not found' });
  }

  function apiFetch(url, extraHeaders = {}) {
    if (isMcpAppMode() && mcpRuntime.bridge) {
      return mcpApiFetch(url, extraHeaders);
    }
    const headers = Object.assign({}, extraHeaders);
    const token = getSidecarToken();
    if (token) headers['X-Sidecar-Token'] = token;
    return fetch(resolveApiUrl(url), { method: 'GET', headers });
  }

  function conversationsUrl(currentId = state.hostConvId) {
    const id = String(currentId || '').trim();
    return id
      ? `/api/conversations?limit=35&current=${encodeURIComponent(id)}`
      : '/api/conversations?limit=35';
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function inferThemeFromColor(colorStr) {
    if (typeof colorStr !== 'string') return null;
    const hex = colorStr.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
    let r, g, b;
    if (hex) {
      let h = hex[1];
      if (h.length === 3) h = h.split('').map((c) => c + c).join('');
      r = parseInt(h.slice(0, 2), 16);
      g = parseInt(h.slice(2, 4), 16);
      b = parseInt(h.slice(4, 6), 16);
    } else {
      const rgb = colorStr.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
      if (!rgb) return null;
      r = Number(rgb[1]);
      g = Number(rgb[2]);
      b = Number(rgb[3]);
    }
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance < 0.5 ? 'dark' : 'light';
  }

  function applyTheme() {
    const effectiveChoice = isDrawerMode() ? 'auto' : state.themeChoice;
    const autoResolved = state.hostTheme || (mediaDark.matches ? 'dark' : 'light');
    const resolved = effectiveChoice === 'auto' ? autoResolved : effectiveChoice;
    document.documentElement.dataset.theme = effectiveChoice;
    document.documentElement.dataset.resolvedTheme = resolved;

    document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeChoice === state.themeChoice);
    });

    const modeName = effectiveChoice === 'auto'
      ? (state.hostTheme ? '宿主' : '自动')
      : '手动';
    const toneName = resolved === 'dark' ? '深色' : '浅色';
    els.themeResolvedHint.textContent = `${modeName} · ${toneName}`;
    scheduleDrawSvg();
  }

  mediaDark.addEventListener('change', () => {
    if ((isDrawerMode() || state.themeChoice === 'auto') && !state.hostTheme) applyTheme();
  });

  function isSafeCssVarValue(val) {
    if (typeof val !== 'string') return false;
    const trimmed = val.trim();
    if (!trimmed || /;|url\s*\(|expression\s*\(/i.test(trimmed)) return false;
    return SAFE_CSS_VAR_RE.test(trimmed);
  }

  function applyDrawerHostCssVars(hostCssVars) {
    if (!hostCssVars || typeof hostCssVars !== 'object') return;
    const rootStyle = document.documentElement.style;
    if (isSafeCssVarValue(hostCssVars.sidebar)) {
      rootStyle.setProperty('--drawer-host-sidebar', hostCssVars.sidebar.trim());
    }
    if (isSafeCssVarValue(hostCssVars.panelBg)) {
      rootStyle.setProperty('--drawer-host-panel-bg', hostCssVars.panelBg.trim());
    }
    if (isSafeCssVarValue(hostCssVars.border)) {
      rootStyle.setProperty('--drawer-host-border', hostCssVars.border.trim());
    }
  }

  async function applyDrawerHostSync(payload = {}) {
    if (!isDrawerMode() || !payload || typeof payload !== 'object') return;
    if (payload.hostCssVars) {
      applyDrawerHostCssVars(payload.hostCssVars);
    }
    if (payload.theme === 'dark' || payload.theme === 'light') {
      if (state.hostTheme !== payload.theme) {
        state.hostTheme = payload.theme;
        applyTheme();
      }
    }
    if (typeof payload.visible === 'boolean') {
      const becameVisible = !drawerRuntime.hostVisible && payload.visible;
      drawerRuntime.hostVisible = payload.visible;
      if (!payload.visible) {
        if (drawerRuntime.lineageOpen) setDrawerLineageOpen(false);
        if (drawerRuntime.highlightOpen) setDrawerHighlightOpen(false);
      }
      if (becameVisible) {
        scheduleDrawSvg();
        if (
          state.pendingRestoreScrollTop !== null ||
          (state.pinnedToBottom &&
            state.activeTimeline &&
            state.hasRenderedRows &&
            (state.pendingScrollMode ||
              !isWithinStickyBottom(getTimelineScrollMetrics())))
        ) {
          if (state.pinnedToBottom && !state.pendingScrollMode && state.pendingRestoreScrollTop === null) {
            state.pendingScrollMode = 'instant';
          }
          flushPendingScrollIfVisible({ preferInstant: true });
        } else {
          updateJumpLatestBtn();
        }
        if (state.dataMode === 'live' && state.autoFollow) {
          void pollIncrementalTimeline();
        }
      }
    }
    const nextConvId = String(payload.conversationId || '').trim();
    if (VALID_CONV_ID_RE.test(nextConvId)) {
      drawerRuntime.hasSyncedHostConv = true;
      const hostChanged = nextConvId !== drawerRuntime.lastHostConvId;
      drawerRuntime.lastHostConvId = nextConvId;
      state.hostConvId = nextConvId;
      if (hostChanged) {
        drawerRuntime.syncEpoch++;
        state.userPinnedConv = false;
      }
      renderDrawerTopbar();
      if (
        state.dataMode === 'live' &&
        !state.userPinnedConv &&
        state.activeConvId !== nextConvId
      ) {
        const reqSyncEpoch = ++drawerRuntime.syncEpoch;
        const reqModeEpoch = state.modeEpoch;
        if (!state.conversations.some((c) => c.id === nextConvId)) {
          try {
            const convRes = await apiFetch(conversationsUrl(nextConvId));
            if (
              reqSyncEpoch !== drawerRuntime.syncEpoch ||
              reqModeEpoch !== state.modeEpoch ||
              state.dataMode !== 'live' ||
              state.userPinnedConv ||
              drawerRuntime.lastHostConvId !== nextConvId
            ) {
              return;
            }
            if (convRes.ok) {
              const convData = await convRes.json();
              if (
                reqSyncEpoch !== drawerRuntime.syncEpoch ||
                reqModeEpoch !== state.modeEpoch ||
                state.dataMode !== 'live' ||
                state.userPinnedConv ||
                drawerRuntime.lastHostConvId !== nextConvId
              ) {
                return;
              }
              syncConversationsPayload(convData);
            }
          } catch {
            // Ignore transient list refresh error
          }
        }
        if (
          reqSyncEpoch !== drawerRuntime.syncEpoch ||
          reqModeEpoch !== state.modeEpoch ||
          state.dataMode !== 'live' ||
          state.userPinnedConv ||
          drawerRuntime.lastHostConvId !== nextConvId
        ) {
          return;
        }
        await selectConversation(nextConvId);
      }
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window && event.source !== window.parent) return;
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'agy-timeline:host-sync' && event.source === window.parent && isDrawerMode()) {
      if (isAllowedDrawerHostOrigin(event.origin)) {
        drawerRuntime.hostOrigin = event.origin.trim();
      }
      void applyDrawerHostSync(data.payload || data);
      postDrawerSettingsState();
      return;
    }
    if (data.type === 'agy-timeline:toggle-settings' && event.source === window.parent && isDrawerMode()) {
      const incomingOrigin = typeof event.origin === 'string' ? event.origin.trim() : '';
      const originOk = drawerRuntime.hostOrigin
        ? incomingOrigin === drawerRuntime.hostOrigin
        : isAllowedDrawerHostOrigin(incomingOrigin);
      if (!originOk) return;
      if (!drawerRuntime.hostOrigin && incomingOrigin) {
        drawerRuntime.hostOrigin = incomingOrigin;
      }
      const nextOpen = typeof data.open === 'boolean' ? data.open : !drawerRuntime.settingsOpen;
      setDrawerSettingsOpen(nextOpen);
      return;
    }
    if (data.type === 'agy-timeline:close-popovers' && event.source === window.parent && isDrawerMode()) {
      const incomingOrigin = typeof event.origin === 'string' ? event.origin.trim() : '';
      const originOk = drawerRuntime.hostOrigin
        ? incomingOrigin === drawerRuntime.hostOrigin
        : isAllowedDrawerHostOrigin(incomingOrigin);
      if (!originOk) return;
      if (!drawerRuntime.hostOrigin && incomingOrigin) {
        drawerRuntime.hostOrigin = incomingOrigin;
      }
      setDrawerLineageOpen(false);
      setDrawerHighlightOpen(false);
      setDrawerSettingsOpen(false);
      return;
    }
    if (data.type === 'agy-timeline:open-conv-result' && event.source === window.parent && isDrawerMode()) {
      const incomingOrigin = typeof event.origin === 'string' ? event.origin.trim() : '';
      const originOk = drawerRuntime.hostOrigin
        ? incomingOrigin === drawerRuntime.hostOrigin
        : isAllowedDrawerHostOrigin(incomingOrigin);
      if (!originOk) return;
      if (!drawerRuntime.hostOrigin && incomingOrigin) {
        drawerRuntime.hostOrigin = incomingOrigin;
      }
      const reqId = typeof data.requestId === 'string' ? data.requestId : '';
      const entry = reqId ? pendingOpenConvRequests.get(reqId) : null;
      if (!entry) return;
      if (data.conversationId && String(data.conversationId) !== entry.convId) return;
      clearTimeout(entry.timer);
      pendingOpenConvRequests.delete(reqId);
      if (data.ok) {
        state.userPinnedConv = false;
        setDrawerLineageOpen(false);
        if (entry.triggerBtn?.isConnected) {
          flashButtonLabel(entry.triggerBtn, data.method === 'already-active' ? '✓ 已在此对话' : '✓ 已切换');
        }
        flashStatusHint(
          data.method === 'already-active'
            ? '当前已在该对话'
            : `已切换至：${entry.title || entry.convId.slice(0, 8)}`
        );
        renderDrawerTopbar();
        if (drawerRuntime.lastHostConvId === entry.convId && state.activeConvId !== entry.convId) {
          void selectConversation(entry.convId);
        }
      } else {
        void copyConversationLinkFallback(
          entry.convId,
          entry.title,
          entry.triggerBtn,
          '未能自动切换宿主对话，已复制对话链接（可点预览先看时间线）',
          '未能自动切换宿主对话且剪贴板不可用'
        );
      }
      return;
    }
    if (data.type !== 'theme-change') return;
    const payload = data.payload || {};
    let next = null;
    if (payload.theme === 'dark' || payload.theme === 'light') {
      next = payload.theme;
    } else if (typeof payload.isDark === 'boolean') {
      next = payload.isDark ? 'dark' : 'light';
    } else if (payload.cssVariables && typeof payload.cssVariables === 'object') {
      const bg =
        payload.cssVariables['--background'] ||
        payload.cssVariables['--vscode-editor-background'] ||
        payload.cssVariables['--shell'];
      next = inferThemeFromColor(bg);
    }
    if (next) {
      state.hostTheme = next;
      if (state.themeChoice === 'auto') applyTheme();
    }
  });

  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.themeChoice = btn.dataset.themeChoice;
      writeStorage('agy_timeline_theme', state.themeChoice);
      applyTheme();
    });
  });

  // ═══ §4 模型身份解析与品牌图标渲染 ═══
  function shortClock(ts = '') {
    const m = String(ts).match(/(\d{2}:\d{2})/);
    return m ? m[1] : String(ts);
  }

  function formatCostSummary(summary) {
    if (!summary) return '¥0.00';
    const parts = [];
    if (summary.totalCostCny > 0) parts.push(`¥${summary.totalCostCny.toFixed(2)}`);
    if (summary.totalCostUsd > 0) parts.push(`$${summary.totalCostUsd.toFixed(3)}`);
    return parts.length > 0 ? parts.join(' + ') : '¥0.00';
  }

  function parseModelIdentity(rawName = '', lane = '', modeTag = '') {
    const raw = String(rawName || '');
    const low = raw.toLowerCase();
    const modeLow = String(modeTag || '').toLowerCase();

    if (lane === 'subagent') {
      const isHandoff = isHandoffBranch(modeTag, raw);
      const roundMatch = String(modeTag || '').match(/第\s*\d+\s*轮(?:追问)?/);
      if (isHandoff) {
        return {
          brandKey: 'subagent',
          brandLabel: '跨窗接力',
          subModel: 'handoff',
          tierLevel: 'fast',
          colorVar: 'var(--brand-subagent)',
          actionHint: ''
        };
      }
      if (modeLow.includes('swarm')) {
        const modeParts = String(modeTag || '').split('·').map((s) => s.trim()).filter(Boolean);
        const workerName = modeParts.length > 1 ? modeParts.slice(1).join(' · ') : '';
        const isSwitch = modeLow.includes('切模型');
        const actionHint = isSwitch
          ? (workerName ? `Swarm 切模型 · ${workerName}` : 'Swarm 切模型')
          : (workerName ? `Swarm · ${workerName}` : 'Swarm 内置池');
        if (low.includes('claude') || low.includes('opus') || low.includes('sonnet')) {
          const isOpus = low.includes('opus');
          return {
            brandKey: 'claude',
            brandLabel: 'Claude',
            subModel: raw.replace(/^claude[-\s]*/i, '').trim() || (isOpus ? 'Opus 5.5' : 'Sonnet'),
            tierLevel: isOpus ? 'flagship' : 'balanced',
            colorVar: 'var(--brand-claude)',
            actionHint
          };
        }
        if (low.includes('gpt') || low.includes('astra') || low.includes('sol') || low.includes('openai')) {
          return {
            brandKey: 'openai',
            brandLabel: 'GPT',
            subModel: raw.replace(/^gpt[-\s]?/i, '').trim() || 'GPT',
            tierLevel: low.includes('astra') ? 'flagship' : 'balanced',
            colorVar: 'var(--brand-openai)',
            actionHint
          };
        }
        if (low.includes('gemini') || low.includes('neon') || low.includes('hydrogen') || low.includes('flash') || low.includes('carbon')) {
          let subModel = 'Gemini';
          let tierLevel = 'balanced';
          if (low.includes('neon')) {
            subModel = low.includes('xhigh') ? 'Neon · XHigh' : 'Neon';
            tierLevel = 'flagship';
          } else if (low.includes('hydrogen')) {
            subModel = 'Hydrogen';
            tierLevel = 'balanced';
          } else if (low.includes('flash')) {
            subModel = '3.8 Flash';
            tierLevel = 'fast';
          } else if (low.includes('carbon')) {
            subModel = 'Carbon';
            tierLevel = 'flagship';
          }
          return {
            brandKey: 'gemini',
            brandLabel: 'Gemini',
            subModel,
            tierLevel,
            colorVar: 'var(--brand-gemini)',
            actionHint
          };
        }
        return {
          brandKey: 'subagent',
          brandLabel: 'Swarm',
          subModel: raw.replace(/^swarm\s*·\s*/i, '').trim() || workerName || 'Worker',
          tierLevel: 'balanced',
          colorVar: 'var(--brand-subagent)',
          actionHint: isSwitch ? '切模型' : '内置池'
        };
      }
      const parts = raw.split('·').map((s) => s.trim()).filter(Boolean);
      const roleHint = parts.length > 1 ? parts[0] : (raw && !/invoke_subagent|send_message/i.test(raw) ? raw : '');
      const modelPart = parts.length > 1 ? parts[parts.length - 1] : '';
      if (roleHint && roleHint !== '跨窗接力') {
        return {
          brandKey: 'subagent',
          brandLabel: roleHint,
          subModel: roundMatch ? `子代理 · ${roundMatch[0]}` : (modelPart ? `子代理 · ${modelPart}` : '子代理'),
          tierLevel: 'fast',
          colorVar: 'var(--brand-subagent)',
          actionHint: '',
          isSubagentRolePrimary: true
        };
      }
      return {
        brandKey: 'subagent',
        brandLabel: '子代理',
        subModel: roundMatch ? roundMatch[0] : (modelPart || 'Flash'),
        tierLevel: 'fast',
        colorVar: 'var(--brand-subagent)',
        actionHint: roleHint
      };
    }

    if (modeLow.includes('chem-paper-qa')) {
      if (modeLow.includes('视觉审版') && !modeLow.includes('full')) {
        return {
          brandKey: 'gemini',
          brandLabel: '视觉审版',
          subModel: raw.trim() || 'Gemini Vision',
          tierLevel: 'balanced',
          colorVar: 'var(--brand-gemini)',
          actionHint: '逐页审版'
        };
      }
      const modelMatch = raw.match(/\(([^)]+)\)/);
      return {
        brandKey: 'glm',
        brandLabel: '三关质检',
        subModel: modelMatch ? modelMatch[1] : 'Gemini · DS · GPT',
        tierLevel: 'flagship',
        colorVar: 'var(--brand-glm)',
        actionHint: '多家族盲测'
      };
    }

    if (lane === 'local') {
      const isMulti = modeLow.includes('多模型') || raw.includes('·') || raw.includes('+') || /等\s*\d+\s*模型/.test(raw);
      const engineHint = /ollama/i.test(modeLow) ? 'Ollama' : (/lm studio/i.test(modeLow) ? 'LM Studio' : '本地离线');
      if (isMulti) {
        return {
          brandKey: 'local',
          brandLabel: '本地多模型',
          subModel: raw,
          tierLevel: 'flagship',
          colorVar: 'var(--brand-local)',
          actionHint: '离线算力'
        };
      }
      if (low.includes('qwen')) {
        const ver = raw.replace(/^qwen[-\s]?/i, '').trim() || 'Local';
        return {
          brandKey: 'qwen',
          brandLabel: 'Qwen',
          subModel: ver,
          tierLevel: 'flagship',
          colorVar: 'var(--brand-qwen)',
          actionHint: engineHint
        };
      }
      if (low.includes('gemma')) {
        const ver = raw.replace(/^gemma[-\s]?/i, '').trim() || '4';
        return {
          brandKey: 'gemma',
          brandLabel: 'Gemma',
          subModel: ver,
          tierLevel: 'balanced',
          colorVar: 'var(--brand-gemma)',
          actionHint: engineHint
        };
      }
      if (low.includes('glm')) {
        const ver = raw.replace(/^glm[-\s]?/i, '').trim() || '4.7-Flash';
        return {
          brandKey: 'glm',
          brandLabel: 'GLM',
          subModel: ver,
          tierLevel: 'fast',
          colorVar: 'var(--brand-glm)',
          actionHint: engineHint
        };
      }
      if (low.includes('deepseek')) {
        const ver = raw.replace(/^deepseek[-\s]?/i, '').trim() || 'Local';
        return {
          brandKey: 'deepseek',
          brandLabel: 'DeepSeek',
          subModel: ver,
          tierLevel: 'fast',
          colorVar: 'var(--brand-deepseek)',
          actionHint: engineHint
        };
      }
      return {
        brandKey: 'local',
        brandLabel: '本地模型',
        subModel: raw || 'Local LLM',
        tierLevel: 'balanced',
        colorVar: 'var(--brand-local)',
        actionHint: engineHint
      };
    }

    const rawParts = raw.split(' / ').map((s) => s.trim()).filter(Boolean);
    const isPureLegalDb = rawParts.length > 0 && rawParts.every((p) => /元典|得理|法律库/.test(p));
    if (isPureLegalDb) {
      const hasYuandian = raw.includes('元典');
      const hasDeli = raw.includes('得理');
      const isMeta = /只读查询|探活/.test(modeLow);
      const isMcp = /\bmcp\b/i.test(modeLow) || raw.includes('MCP');
      if (hasYuandian && hasDeli) {
        return {
          brandKey: 'legal_db',
          brandLabel: '法律双库',
          subModel: '元典 + 得理',
          tierLevel: isMeta ? 'fast' : 'specialty',
          colorVar: 'var(--brand-legal)',
          actionHint: isMeta ? '探活/积分' : '法规类案检索'
        };
      }
      if (hasYuandian) {
        return {
          brandKey: 'legal_db',
          brandLabel: '元典法律库',
          subModel: isMeta ? '积分/探活' : (isMcp ? 'MCP 检索' : '法规/类案'),
          tierLevel: isMeta ? 'fast' : 'specialty',
          colorVar: 'var(--brand-legal)',
          actionHint: isMeta ? '只读查询' : '积分池'
        };
      }
      if (hasDeli) {
        return {
          brandKey: 'legal_db',
          brandLabel: '得理法律库',
          subModel: isMeta ? '积分/探活' : (isMcp ? 'MCP 检索' : '法规/类案'),
          tierLevel: isMeta ? 'fast' : 'specialty',
          colorVar: 'var(--brand-legal)',
          actionHint: isMeta ? '只读查询' : '积分池'
        };
      }
      return {
        brandKey: 'legal_db',
        brandLabel: '法律数据库',
        subModel: isMeta ? 'CLI' : '法规/类案',
        tierLevel: isMeta ? 'fast' : 'specialty',
        colorVar: 'var(--brand-legal)',
        actionHint: isMeta ? '状态/积分' : '积分池'
      };
    }

    if (raw.includes(' / ')) {
      const primaryLow = raw.split(' / ')[0].trim().toLowerCase();
      let brandKey = 'gemini';
      let colorVar = 'var(--brand-offload)';
      if (primaryLow.includes('claude') || primaryLow.includes('opus') || primaryLow.includes('sonnet')) {
        brandKey = 'claude';
        colorVar = 'var(--brand-claude)';
      } else if (primaryLow.includes('minimax')) {
        brandKey = 'minimax';
        colorVar = 'var(--brand-minimax)';
      } else if (primaryLow.includes('gpt') || primaryLow.includes('astra') || primaryLow.includes('sol')) {
        brandKey = 'openai';
        colorVar = 'var(--brand-openai)';
      } else if (primaryLow.includes('glm')) {
        brandKey = 'glm';
        colorVar = 'var(--brand-glm)';
      } else if (primaryLow.includes('deepseek')) {
        brandKey = 'deepseek';
        colorVar = 'var(--brand-deepseek)';
      } else if (primaryLow.includes('qwen') || primaryLow.includes('bailian') || primaryLow.includes('farui') || primaryLow.includes('百炼')) {
        brandKey = 'qwen';
        colorVar = 'var(--brand-qwen)';
      } else if (/元典|得理|法律库/.test(primaryLow)) {
        brandKey = 'legal_db';
        colorVar = 'var(--brand-legal)';
      }
      const isMeta = lane === 'offload' && /只读查询/.test(modeLow);
      return {
        brandKey,
        brandLabel: isMeta ? '多通道 CLI' : '多通道 API',
        subModel: raw,
        tierLevel: isMeta ? 'fast' : 'flagship',
        colorVar,
        actionHint: isMeta ? '状态/余额' : 'API 并发'
      };
    }

    const isTriLegal =
      (lane === 'tri' && (low.includes('+') || (low.includes('deepseek') && low.includes('glm')) || low.includes('hy4'))) ||
      (low.includes('deepseek') && low.includes('glm') && (low.includes('hy4') || low.includes('+'))) ||
      (low.includes('hy4') && low.includes('+'));
    if (isTriLegal) {
      return {
        brandKey: 'glm',
        brandLabel: '三方联审',
        subModel: 'DS + Hy4 + GLM',
        tierLevel: 'flagship',
        colorVar: 'var(--brand-glm)',
        actionHint: '并行初评'
      };
    }

    if (low.includes('minimax')) {
      const isDual = low.includes('astra');
      const isMeta = lane === 'offload' && /只读查询/.test(modeLow);
      const isDirect = lane === 'offload' && !isMeta;
      return {
        brandKey: 'minimax',
        brandLabel: 'MiniMax',
        subModel: isMeta ? 'CLI' : (isDual ? 'Astra → M4' : 'M4'),
        tierLevel: isDual ? 'flagship' : 'balanced',
        colorVar: 'var(--brand-minimax)',
        actionHint: isMeta ? '状态/余额' : (isDirect ? 'API 直连' : (/前端/.test(modeLow) ? '前端界面' : '外包开发'))
      };
    }

    if (low.includes('claude') || low.includes('opus') || low.includes('sonnet')) {
      const isOpus = low.includes('opus');
      const isDual = low.includes('astra') && isOpus;
      const isMeta = lane === 'offload' && /只读查询/.test(modeLow);
      const isDirect = lane === 'offload' && !isMeta;
      const subModel = isMeta
        ? 'Relay CLI'
        : (isDual ? 'Astra → Opus 5.5' : (isOpus ? 'Opus 5.5' : 'Sonnet'));
      let actionHint = '';
      if (isMeta) {
        actionHint = /化学教研/.test(modeLow)
          ? '教研预检'
          : (/法律脱敏/.test(modeLow) ? '脱敏预检' : '状态/余额');
      } else if (/化学教研/.test(modeLow)) {
        actionHint = '教研二审';
      } else if (/法律脱敏/.test(modeLow)) {
        actionHint = '脱敏外脑';
      } else if (isDirect) {
        actionHint = 'API 直连';
      } else if (/终审/.test(modeLow)) {
        actionHint = '终审定稿';
      } else if (lane === 'review') {
        const roundM = modeLow.match(/第\s*\d+\s*轮/);
        if (/arch-consult|架构会诊/.test(modeLow)) {
          actionHint = roundM ? `架构会诊 · ${roundM[0]}` : '架构会诊';
        } else {
          actionHint = roundM ? `代码复审 · ${roundM[0]}` : '代码复审';
        }
      } else if (lane === 'relay') {
        if (/diagnose/.test(modeLow)) actionHint = '只读排查';
        else if (/blueprint/.test(modeLow)) actionHint = '只读出图';
        else actionHint = '外包攻坚';
      }
      return {
        brandKey: 'claude',
        brandLabel: 'Claude',
        subModel,
        tierLevel: isMeta ? 'fast' : (isOpus ? 'flagship' : 'balanced'),
        colorVar: 'var(--brand-claude)',
        actionHint
      };
    }

    if (low.includes('hy4')) {
      const isStd = low.includes('std');
      return {
        brandKey: 'hy4',
        brandLabel: '混元',
        subModel: isStd ? 'Hy4 Std' : 'Hy4',
        tierLevel: isStd ? 'flagship' : 'balanced',
        colorVar: 'var(--brand-hy4)',
        actionHint: /并发/.test(modeLow) ? '三方初评' : ''
      };
    }

    if (low.includes('glm')) {
      const isLegal = low.includes('legal') || low.includes('5.3');
      const is47 = low.includes('4.7');
      const isMeta = lane === 'offload' && /只读查询/.test(modeLow);
      const isDirect = lane === 'offload' && !isMeta;
      return {
        brandKey: 'glm',
        brandLabel: 'GLM',
        subModel: isMeta ? 'CLI' : (isLegal ? '5.3-Legal' : (is47 ? '4.7-Flash' : '5.4')),
        tierLevel: isLegal ? 'specialty' : (is47 ? 'fast' : 'flagship'),
        colorVar: 'var(--brand-glm)',
        actionHint: isMeta ? '状态/余额' : (isDirect ? 'API 直连' : (isLegal ? (/consult/.test(modeLow) ? '法条核查' : '三方初评') : '异构复审'))
      };
    }

    if (low.includes('deepseek')) {
      const isV4 = low.includes('4.1');
      const isMeta = lane === 'offload' && /只读查询/.test(modeLow);
      const isDirect = lane === 'offload' && !isMeta;
      return {
        brandKey: 'deepseek',
        brandLabel: 'DeepSeek',
        subModel: isMeta ? 'CLI' : (isV4 ? 'V4.1-Flash' : 'Flash'),
        tierLevel: 'fast',
        colorVar: 'var(--brand-deepseek)',
        actionHint: isMeta ? '状态/余额' : (isDirect ? 'API 直连' : (/并发/.test(modeLow) ? '三方初评' : '异构复审'))
      };
    }

    if (low.includes('gpt') || low.includes('astra') || low.includes('sol')) {
      const hasAstra = low.includes('astra');
      const hasSol = low.includes('sol');
      const verMatch = raw.match(/(6\.\d+)/);
      const verPrefix = verMatch ? `${verMatch[1]}-` : '';
      const isMeta = lane === 'offload' && /只读查询/.test(modeLow);
      const isDirect = lane === 'offload' && !isMeta;
      const subModel = isMeta
        ? 'Relay CLI'
        : (hasAstra && hasSol ? 'Astra → Sol' : hasAstra ? `${verPrefix}Astra` : `${verPrefix}Sol`);
      let actionHint = '';
      if (isMeta) {
        actionHint = /法律脱敏/.test(modeLow) ? '脱敏预检' : '状态/余额';
      } else if (/法律脱敏/.test(modeLow)) {
        actionHint = '脱敏外脑';
      } else if (isDirect) {
        actionHint = 'API 直连';
      } else if (lane === 'review') {
        const roundM = modeLow.match(/第\s*\d+\s*轮/);
        actionHint = roundM ? `代码复审 · ${roundM[0]}` : '代码复审';
      } else if (/diagnose/.test(modeLow)) {
        actionHint = '只读排查';
      } else if (/补丁/.test(modeLow)) {
        actionHint = '快补修';
      }
      return {
        brandKey: 'openai',
        brandLabel: 'GPT',
        subModel,
        tierLevel: hasAstra ? 'flagship' : 'fast',
        colorVar: 'var(--brand-openai)',
        actionHint
      };
    }

    if (low.includes('qwen') || low.includes('bailian') || low.includes('farui') || low.includes('百炼')) {
      const isMeta = lane === 'offload' && /只读查询/.test(modeLow);
      const isDirect = lane === 'offload' && !isMeta;
      return {
        brandKey: 'qwen',
        brandLabel: 'Qwen',
        subModel: isMeta
          ? '百炼 CLI'
          : (low.includes('farui') ? (raw.trim() || 'Farui-Plus') : (raw.replace(/^(?:百炼\s*)?qwen[-\s]?/i, '').trim() || 'Qwen4-Max')),
        tierLevel: isMeta ? 'fast' : 'flagship',
        colorVar: 'var(--brand-qwen)',
        actionHint: isMeta ? '状态/余额' : (isDirect ? '百炼直连' : '')
      };
    }

    if (low.includes('gemma')) {
      return {
        brandKey: 'gemma',
        brandLabel: 'Gemma',
        subModel: raw.replace(/^gemma[-\s]?/i, '').trim() || '4',
        tierLevel: 'balanced',
        colorVar: 'var(--brand-gemma)',
        actionHint: ''
      };
    }

    // Gemini (Planner or Offload)
    let subModel = 'Gemini';
    let tierLevel = 'balanced';
    if (low.includes('neon')) {
      subModel = low.includes('xhigh') ? 'Neon · XHigh' : 'Neon';
      tierLevel = 'flagship';
    } else if (low.includes('hydrogen')) {
      subModel = 'Hydrogen';
      tierLevel = 'balanced';
    } else if (low.includes('flash')) {
      subModel = '3.8 Flash';
      tierLevel = 'fast';
    } else if (low.includes('carbon')) {
      subModel = 'Carbon';
      tierLevel = 'flagship';
    }

    if (lane === 'offload') {
      const isFlex = modeLow.includes('flex');
      const isMeta = /只读查询/.test(modeLow);
      return {
        brandKey: 'gemini',
        brandLabel: 'Gemini',
        subModel: isMeta ? 'Offload CLI' : (isFlex ? `${subModel} · Flex 5折` : subModel),
        tierLevel: isFlex ? 'specialty' : 'fast',
        colorVar: 'var(--brand-offload)',
        actionHint: isMeta ? '余额/估费' : 'API 分流'
      };
    }

    return {
      brandKey: 'gemini',
      brandLabel: 'Gemini',
      subModel,
      tierLevel,
      colorVar: 'var(--brand-gemini)',
      actionHint: ''
    };
  }

  let brandGradSeq = 0;

  function renderBrandIcon(brandKey, colorVar, opts = {}) {
    const pathD = BRAND_SVG_PATHS[brandKey] || BRAND_SVG_PATHS.gemini;
    const isBlocked = Boolean(opts.isBlocked) || colorVar === 'var(--blocked)';
    const fillRule = (brandKey === 'gemma' || brandKey === 'openai' || brandKey === 'glm' || brandKey === 'legal_db')
      ? ' fill-rule="evenodd"'
      : (brandKey === 'claude' || brandKey === 'minimax')
      ? ' fill-rule="nonzero"'
      : '';
    if (isBlocked) {
      return `<svg viewBox="0 0 24 24" width="19" height="19" fill="var(--blocked)" aria-hidden="true"><path d="${pathD}"${fillRule}/></svg>`;
    }
    if (brandKey === 'gemini') {
      const seq = ++brandGradSeq;
      const gId = `gemini-grad-g-${seq}`;
      const rId = `gemini-grad-r-${seq}`;
      const yId = `gemini-grad-y-${seq}`;
      return `<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><defs><linearGradient gradientUnits="userSpaceOnUse" id="${gId}" x1="7" x2="11" y1="15.5" y2="12"><stop stop-color="var(--gemini-grad-4, #08B962)"/><stop offset="1" stop-color="var(--gemini-grad-4, #08B962)" stop-opacity="0"/></linearGradient><linearGradient gradientUnits="userSpaceOnUse" id="${rId}" x1="8" x2="11.5" y1="5.5" y2="11"><stop stop-color="var(--gemini-grad-2, #F94543)"/><stop offset="1" stop-color="var(--gemini-grad-2, #F94543)" stop-opacity="0"/></linearGradient><linearGradient gradientUnits="userSpaceOnUse" id="${yId}" x1="3.5" x2="17.5" y1="13.5" y2="12"><stop stop-color="var(--gemini-grad-3, #FABC12)"/><stop offset=".46" stop-color="var(--gemini-grad-3, #FABC12)" stop-opacity="0"/></linearGradient></defs><path d="${pathD}" fill="var(--gemini-grad-1, #3186FF)"/><path d="${pathD}" fill="url(#${gId})"/><path d="${pathD}" fill="url(#${rId})"/><path d="${pathD}" fill="url(#${yId})"/></svg>`;
    }
    if (brandKey === 'minimax') {
      const gradId = `minimax-grad-${++brandGradSeq}`;
      return `<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><defs><linearGradient id="${gradId}" x1="0%" x2="100.182%" y1="50.057%" y2="50.057%"><stop offset="0%" stop-color="var(--minimax-grad-1, #E2167E)"/><stop offset="100%" stop-color="var(--minimax-grad-2, #FE603C)"/></linearGradient></defs><path d="${pathD}" fill="url(#${gradId})" fill-rule="nonzero"/></svg>`;
    }
    if (brandKey === 'gemma') {
      const gradId = `gemma-grad-${++brandGradSeq}`;
      return `<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><defs><linearGradient id="${gradId}" x1="24.419%" x2="75.194%" y1="75.581%" y2="25.194%"><stop offset="0%" stop-color="#446EFF"/><stop offset="36.661%" stop-color="#2E96FF"/><stop offset="83.221%" stop-color="#B1C5FF"/></linearGradient></defs><path d="${pathD}" fill="url(#${gradId})" fill-rule="evenodd"/></svg>`;
    }
    if (brandKey === 'hy4') {
      return '<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><circle cx="12" cy="12" fill="#0055E9" r="12"/><path d="M12 0c.518 0 1.028.033 1.528.096A6.188 6.188 0 0112.12 12.28l-.12.001c-2.99 0-5.242 2.179-5.554 5.11-.223 2.086.353 4.412 2.242 6.146C3.672 22.1 0 17.479 0 12 0 5.373 5.373 0 12 0z" fill="#A8DFF5"/><path d="M5.286 5a2.438 2.438 0 01.682 3.38c-3.962 5.966-3.215 10.743 2.648 15.136C3.636 22.056 0 17.452 0 12c0-1.787.39-3.482 1.09-5.006.253-.435.525-.872.817-1.311A2.438 2.438 0 015.286 5z" fill="#0055E9"/><path d="M12.98.04c.272.021.543.053.81.093.583.106 1.117.254 1.538.44 6.638 2.927 8.07 10.052 1.748 15.642a4.125 4.125 0 01-5.822-.358c-1.51-1.706-1.3-4.184.357-5.822.858-.848 3.108-1.223 4.045-2.441 1.257-1.634 2.122-6.009-2.523-7.506L12.98.039z" fill="#00BCFF"/><path d="M13.528.096A6.187 6.187 0 0112 12.281a5.75 5.75 0 00-1.71.255c.147-.905.595-1.784 1.321-2.501.858-.848 3.108-1.223 4.045-2.441 1.27-1.651 2.14-6.104-2.676-7.554.184.014.367.033.548.056z" fill="#ECECEE"/></svg>';
    }
    if (brandKey === 'openai') {
      return `<svg viewBox="0 0 24 24" width="19" height="19" fill="var(--openai-avatar-fg, currentColor)" aria-hidden="true"><path d="${pathD}" fill-rule="evenodd"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" width="19" height="19" fill="${colorVar}" aria-hidden="true"><path d="${pathD}"${fillRule}/></svg>`;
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

  function formatDurationShort(sec) {
    if (sec === null || sec === undefined || Number.isNaN(Number(sec))) return '';
    const n = Math.max(0, Number(sec));
    if (n < 10) return `${n.toFixed(1)}s`;
    const total = Math.round(n);
    if (total < 60) return `${total}s`;
    if (total < 3600) {
      const m = Math.floor(total / 60);
      const s = total % 60;
      return `${m}m${s}s`;
    }
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return `${h}h${m}m${s}s`;
  }

  function extractBranchSummary(b, isOpen = false) {
    if (isOpen && b.fullBriefSummary) {
      return String(b.fullBriefSummary).trim();
    }
    if (b.briefSummary) {
      const brief = String(b.briefSummary).trim();
      if (!isOpen || !/(?:…|\.{3})$/.test(brief)) return brief;
      const res = String(b.result || '').trim();
      const useRes = res && !/^\((?:无返回正文|已提交异步任务|执行中或已转入异步|正在后台执行，等待子代理回传…|已发送追问指令，等待子代理回传…)\)$/.test(res);
      const source = useRes ? res : String(b.instruction || '').trim();
      if (source) {
        const cleaned = source
          .replace(/^Created At:[^\r\n]*$/gim, ' ')
          .replace(/^Completed At:[^\r\n]*$/gim, ' ')
          .replace(/^VERDICT:\s*(?:APPROVE|CHANGES_REQUESTED|NEEDS_DISCUSSION)\s*[—\-–:：]?\s*/gim, '')
          .replace(/^#+\s*/gm, '')
          .replace(/[ \t\f\v\r]+/g, ' ')
          .trim();
        const firstFull = cleaned
          .split(/[。！？\n]+/)
          .map((s) => s.trim())
          .find((s) => (s.match(/[\u4e00-\u9fff]/g) || []).length >= 5);
        if (firstFull) return firstFull;
      }
      return brief.replace(/[…]+$/, '').replace(/\.{3}$/, '').trim();
    }
    const res = String(b.result || '').trim();
    const fallback = String(b.instruction || '').trim();
    const useRes = res && !/^\((?:无返回正文|已提交异步任务|执行中或已转入异步)\)$/.test(res);
    const raw = useRes ? res : fallback;
    return raw
      .replace(/^VERDICT:\s*(?:APPROVE|CHANGES_REQUESTED|NEEDS_DISCUSSION)\s*[—\-–:：]?\s*/i, '')
      .replace(/^#+\s*/gm, '')
      .replace(/\s+/g, ' ')
      .trim() || '(无摘要)';
  }

  function renderAvatarHtml(identity, statusOrBlocked = false, opts = {}) {
    const isBlocked = statusOrBlocked === true || statusOrBlocked === 'blocked';
    const isRunning = statusOrBlocked === 'running';
    const tierCls = `tier-${identity.tierLevel || 'balanced'}`;
    const stateCls = isBlocked
      ? 'is-blocked-avatar'
      : isRunning
      ? 'is-running-avatar'
      : (opts.ringRetracting ? 'is-ring-retracting' : '');
    const roleCls = opts.roleCls ? String(opts.roleCls) : '';
    const laneRingCls = opts.hasLaneRing ? 'has-lane-ring' : '';
    return `
      <span class="rail-avatar ${tierCls} ${stateCls} ${roleCls} ${laneRingCls}" data-brand="${esc(identity.brandKey)}" style="--brand-color:${identity.colorVar}">
        ${renderBrandIcon(identity.brandKey, isBlocked ? 'var(--blocked)' : identity.colorVar, { isBlocked })}
      </span>
    `;
  }

  function syncActiveHint(hint) {
    if (hint && hint.id) {
      state.lastActiveHintId = String(hint.id);
      state.lastActiveHintAt = Number(hint.updatedAt) || 0;
    } else {
      state.lastActiveHintId = '';
      state.lastActiveHintAt = 0;
    }
  }

  function mergeRecentPendingOpens(items = []) {
    const now = Date.now();
    const byId = new Map();
    for (const item of [...(state.recentPendingOpens || []), ...(Array.isArray(items) ? items : [])]) {
      const cid = typeof item?.conversationId === 'string' ? item.conversationId.trim() : '';
      if (!VALID_CONV_ID_RE.test(cid)) continue;
      const ts = Number(item.requestedAt) || 0;
      if (ts > 0 && now - ts > 30 * 60 * 1000) continue;
      const prev = byId.get(cid);
      if (!prev || ts >= prev.requestedAt) {
        byId.set(cid, {
          conversationId: cid,
          reason: String(item.reason || ''),
          requestedAt: ts
        });
      }
    }
    state.recentPendingOpens = [...byId.values()]
      .sort((a, b) => b.requestedAt - a.requestedAt)
      .slice(0, 8);
  }

  function renderActiveCollabBar() {
    if (!els.activeCollabBar) return;
    if (isDrawerMode() && !state.drawerShowCollabBar) {
      els.activeCollabBar.classList.add('hidden');
      els.activeCollabBar.innerHTML = '';
      return;
    }
    if (state.dataMode !== 'live') {
      els.activeCollabBar.classList.add('hidden');
      els.activeCollabBar.innerHTML = '';
      return;
    }
    const now = Date.now();
    const pendingMap = new Map();
    for (const item of (state.recentPendingOpens || [])) {
      if (item?.conversationId) {
        pendingMap.set(item.conversationId, Number(item.requestedAt) || 0);
      }
    }
    const hintAge = state.lastActiveHintAt > 0 ? now - state.lastActiveHintAt : -1;
    const freshHintId =
      state.lastActiveHintId &&
      state.lastActiveHintId !== state.activeConvId &&
      hintAge >= 0 &&
      hintAge <= 30 * 60 * 1000
        ? state.lastActiveHintId
        : '';

    const isConvRunning = (c) =>
      Number(c.runningCount) > 0 || Number(c.bgRunningCount) > 0 || Boolean(c.isHostRunning);

    const drawerOnly = isDrawerMode();
    const candidates = (state.conversations || [])
      .filter((c) => {
        if (!c || !c.id || c.id === state.activeConvId) return false;
        if (drawerOnly) return isConvRunning(c);
        if (freshHintId && c.id === freshHintId) return true;
        if (isConvRunning(c)) return true;
        if (pendingMap.has(c.id)) return true;
        const realBranches = Number.isFinite(c.branchCount) ? c.branchCount : (c.lanes?.length || 0);
        const updatedMs = c.updatedAt ? Date.parse(c.updatedAt) : NaN;
        return realBranches > 0 && Number.isFinite(updatedMs) && now - updatedMs <= 15 * 60 * 1000;
      })
      .sort((a, b) => {
        const aHint = freshHintId && a.id === freshHintId ? 1 : 0;
        const bHint = freshHintId && b.id === freshHintId ? 1 : 0;
        const aRun = isConvRunning(a) ? 1 : 0;
        const bRun = isConvRunning(b) ? 1 : 0;
        const aScore = (aHint ? 2 : 0) + (aRun ? 1 : 0) + (aHint && aRun ? 1 : 0);
        const bScore = (bHint ? 2 : 0) + (bRun ? 1 : 0) + (bHint && bRun ? 1 : 0);
        if (aScore !== bScore) return bScore - aScore;
        const aPending = pendingMap.get(a.id) || 0;
        const bPending = pendingMap.get(b.id) || 0;
        if (aPending !== bPending) return bPending - aPending;
        const aMs = a.updatedAt ? Date.parse(a.updatedAt) : 0;
        const bMs = b.updatedAt ? Date.parse(b.updatedAt) : 0;
        return bMs - aMs;
      })
      .slice(0, drawerOnly ? 3 : 4);

    if (candidates.length === 0) {
      els.activeCollabBar.classList.add('hidden');
      els.activeCollabBar.innerHTML = '';
      return;
    }

    const chipsHtml = candidates
      .map((c) => {
        const isCurrentHint = Boolean(freshHintId && c.id === freshHintId);
        const isRunning = isConvRunning(c);
        const realBranches = Number.isFinite(c.branchCount) ? c.branchCount : (c.lanes?.length || 0);
        let metaTxt = '';
        if (isCurrentHint) {
          metaTxt = isRunning ? '当前 · 运行中' : '当前对话';
        } else if (Number(c.runningCount) > 0) {
          metaTxt = `${c.runningCount}路运行中`;
        } else if (Number(c.bgRunningCount) > 0) {
          metaTxt = '后台运行中';
        } else if (c.isHostRunning) {
          metaTxt = '运行中';
        } else {
          metaTxt = realBranches > 0 ? `${realBranches}路` : '近期触发';
        }
        const chipCls = [
          'collab-chip',
          isRunning ? 'is-running' : '',
          isCurrentHint ? 'is-current-hint' : ''
        ]
          .filter(Boolean)
          .join(' ');
        return `
          <button type="button"
                  class="${chipCls}"
                  data-collab-switch="${esc(c.id)}"
                  title="切换查看「${esc(c.title)}」协作时间线（${esc(metaTxt)}）">
            <span class="collab-dot" aria-hidden="true"></span>
            <span class="collab-chip-title">${esc(c.title)}</span>
            <span class="collab-chip-meta mono">${esc(metaTxt)}</span>
          </button>
        `;
      })
      .join('');

    const barLabel = drawerOnly ? '后台运行' : (freshHintId ? '快捷切换' : '活跃协作');
    els.activeCollabBar.innerHTML = `<span class="collab-bar-label">${barLabel}</span>${chipsHtml}`;
    els.activeCollabBar.classList.remove('hidden');
    els.activeCollabBar.querySelectorAll('[data-collab-switch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextId = btn.dataset.collabSwitch;
        if (!nextId || nextId === state.activeConvId) return;
        state.userPinnedConv = true;
        drawerRuntime.syncEpoch++;
        mcpRuntime.openSource = 'user_select';
        void selectConversation(nextId);
      });
    });
  }

  function updateLiveStatusHint() {
    if (state.dataMode !== 'live') return;
    const rawTitle =
      state.activeTimeline?.title ||
      (state.conversations || []).find((c) => c.id === state.activeConvId)?.title ||
      (state.activeConvId ? `对话 ${state.activeConvId.slice(0, 8)}` : '');
    const cleanTitle = String(rawTitle || '').replace(/\s+/g, ' ').trim();
    const shortTitle = cleanTitle.length > 24 ? `${cleanTitle.slice(0, 23)}…` : cleanTitle;
    const isFallback =
      !state.userPinnedConv &&
      (mcpRuntime.openSource === 'active_hint' || mcpRuntime.openSource === 'default');
    if (shortTitle) {
      setBaseStatusHint(
        isFallback
          ? `本机只读实况 · 已锁定当前对话「${shortTitle}」（回退定位，可在上方切换） · 点击节点展开详情`
          : `本机只读实况 · 已锁定当前对话「${shortTitle}」（不跳后台任务） · 点击节点展开详情`
      );
    } else {
      setBaseStatusHint('本机只读实况 · 已锁定当前对话（不跳后台任务） · 点击节点展开详情');
    }
  }

  function getConversationTitleById(convId) {
    const id = String(convId || '').trim();
    if (!id) return '';
    if (state.activeConvId === id && state.activeTimeline?.title) {
      return String(state.activeTimeline.title).replace(/\s+/g, ' ').trim();
    }
    const found = (state.conversations || []).find((c) => c.id === id);
    if (found?.title) {
      return String(found.title).replace(/\s+/g, ' ').trim();
    }
    return `对话 ${id.slice(0, 8)}`;
  }

  function renderDrawerTopbar() {
    if (!els.drawerConvTitle || !els.drawerFollowPill || !els.drawerFollowLabel) return;
    const title = getConversationTitleById(state.activeConvId) || '等待同步当前对话…';
    els.drawerConvTitle.textContent = title;
    els.drawerConvTitle.title = title;

    const hostId = drawerRuntime.lastHostConvId || '';
    const isLocked = Boolean(
      state.userPinnedConv &&
      hostId &&
      state.activeConvId &&
      state.activeConvId !== hostId
    );
    els.drawerFollowPill.classList.toggle('is-locked', isLocked);
    els.drawerFollowPill.classList.toggle('is-following', !isLocked);
    els.drawerFollowLabel.textContent = isLocked ? '锁定中·↩回主窗' : '跟随';
    els.drawerFollowPill.title = isLocked
      ? '当前正在查看其他协作对话，点击立刻切回主窗口对话'
      : '正在跟随主窗口当前对话（点击立即刷新）';

    const showLockedBar = Boolean(isDrawerMode() && isLocked);
    if (els.drawerLockedBar) {
      els.drawerLockedBar.classList.toggle('hidden', !showLockedBar);
    }
    if (showLockedBar && els.drawerLockedText) {
      els.drawerLockedText.textContent = `正在查看「${title}」`;
      els.drawerLockedText.title = title;
    }
  }

  function syncConversationsPayload(data) {
    state.conversations = data?.conversations || [];
    const hint = data?.activeHint || null;
    syncActiveHint(hint);
    if (Array.isArray(data?.recentPendingOpens)) {
      mergeRecentPendingOpens(data.recentPendingOpens);
    }
    renderConvSelect({ skipIfFocused: true });
    renderDrawerTopbar();
    renderActiveCollabBar();
    return hint;
  }

  function renderConvSelect({ skipIfFocused = false } = {}) {
    if (skipIfFocused && document.activeElement === els.convSelect) return;
    if (state.conversations.length === 0) {
      if (state.lastConvListSig === '__empty__') return;
      state.lastConvListSig = '__empty__';
      els.convSelect.innerHTML = '<option value="">未找到可展示的对话</option>';
      return;
    }
    const hintAge = state.lastActiveHintAt > 0 ? Date.now() - state.lastActiveHintAt : -1;
    const hintMarkId =
      state.dataMode === 'live' &&
      state.lastActiveHintId &&
      state.lastActiveHintId !== state.activeConvId &&
      hintAge >= 0 &&
      hintAge <= 30 * 60 * 1000
        ? state.lastActiveHintId
        : '';
    const sig =
      state.conversations
        .map((c) => `${c.id}:${c.title}:${c.branchCount ?? ''}:${c.runningCount ?? 0}:${c.bgRunningCount ?? 0}:${c.isHostRunning ? 1 : 0}:${(c.lanes || []).join(',')}:${c.hasLineage ? 1 : 0}`)
        .join('|') +
      '::' +
      String(state.activeConvId || '') +
      '::' +
      hintMarkId;
    if (sig === state.lastConvListSig) return;
    state.lastConvListSig = sig;
    els.convSelect.innerHTML = state.conversations
      .map((c) => {
        const realBranches = Number.isFinite(c.branchCount) ? c.branchCount : (c.lanes?.length || 0);
        const laneCount = realBranches > 0 ? ` · ${realBranches}路` : '';
        const runningTag = (c.runningCount > 0 || c.bgRunningCount > 0 || c.isHostRunning) ? ' · 运行中' : '';
        const chainTag = c.lineage?.length > 1 || c.hasLineage ? ' ⛓' : '';
        const latestTag = hintMarkId && c.id === hintMarkId ? ' · 最新发话' : '';
        const selected = c.id === state.activeConvId ? 'selected' : '';
        return `<option value="${esc(c.id)}" ${selected}>${esc(c.title)}${esc(laneCount)}${esc(runningTag)}${chainTag}${latestTag}</option>`;
      })
      .join('');
  }

  function findNewestConversation(conversations) {
    let newest = null;
    let newestUpdatedMs = -Infinity;
    for (const c of conversations) {
      const ms = c?.updatedAt ? Date.parse(c.updatedAt) : NaN;
      if (Number.isFinite(ms) && ms > newestUpdatedMs) {
        newestUpdatedMs = ms;
        newest = c;
      }
    }
    if (!newest && conversations.length > 0) newest = conversations[0];
    return { newest, newestUpdatedMs };
  }

  function pickPreferredConversation(conversations, activeHint) {
    if (!Array.isArray(conversations) || conversations.length === 0) return null;
    const now = Date.now();
    if (activeHint && activeHint.id) {
      const hintMs = Number(activeHint.updatedAt);
      const hintAge = now - hintMs;
      if (Number.isFinite(hintMs) && hintAge >= 0 && hintAge <= 30 * 60 * 1000) {
        const matched = conversations.find((c) => c.id === activeHint.id);
        if (matched) return matched;
      }
    }
    const { newest, newestUpdatedMs } = findNewestConversation(conversations);
    const ageMs = now - newestUpdatedMs;
    if (newest && Number.isFinite(newestUpdatedMs) && ageMs >= 0 && ageMs <= 15 * 60 * 1000) {
      return newest;
    }
    return conversations.find((c) => c.lanes && c.lanes.length > 0) || newest;
  }

  function pickInitialConversation(conversations, activeHint) {
    if (!Array.isArray(conversations) || conversations.length === 0) return null;
    if (state.hostConvId) {
      const hostMatch = conversations.find((c) => c.id === state.hostConvId);
      if (hostMatch) return hostMatch;
    }
    return pickPreferredConversation(conversations, activeHint);
  }

  function postDrawerLineageState() {
    if (!isDrawerMode() || !window.parent || window.parent === window) return;
    try {
      window.parent.postMessage(
        {
          type: 'agy-timeline:lineage-state',
          open: Boolean(drawerRuntime.lineageOpen || drawerRuntime.highlightOpen)
        },
        getDrawerTargetOrigin()
      );
    } catch {
      // Ignore postMessage failure in restricted frames
    }
  }

  function isAllHighlightActive() {
    const hf = state.highlightFocus || {};
    return HIGHLIGHT_KEYS.every((k) => Boolean(hf[k]));
  }

  function getHighlightSummaryText() {
    if (isAllHighlightActive()) return '高亮 · 全部';
    const activeLabels = HIGHLIGHT_KEYS
      .filter((k) => Boolean(state.highlightFocus?.[k]))
      .map((k) => HIGHLIGHT_LABELS[k]);
    return activeLabels.length > 0 ? `聚焦 · ${activeLabels.join(' + ')}` : '高亮 · 全部';
  }

  function applyHighlightFocusToDom() {
    if (!els.timelineStage) return;
    const hf = state.highlightFocus || createDefaultHighlightFocus();
    els.timelineStage.classList.toggle('is-hl-dim-discussion', !hf.discussion);
    els.timelineStage.classList.toggle('is-hl-dim-planner', !hf.planner);
    els.timelineStage.classList.toggle('is-hl-dim-external', !hf.external);
  }

  function syncHighlightUi() {
    const allActive = isAllHighlightActive();
    const hf = state.highlightFocus || createDefaultHighlightFocus();
    applyHighlightFocusToDom();

    if (els.dhpList) {
      els.dhpList.querySelectorAll?.('[data-hl-key]')?.forEach((btn) => {
        const key = btn.dataset?.hlKey || '';
        const checked = Boolean(hf[key]);
        btn.classList.toggle('is-checked', checked);
        btn.setAttribute('aria-checked', String(checked));
      });
    }
    if (els.dhpResetBtn) {
      els.dhpResetBtn.disabled = allActive;
    }

    if (els.toggleHighlightBtn) {
      els.toggleHighlightBtn.classList.toggle('is-highlight-filtered', !allActive);
      els.toggleHighlightBtn.classList.toggle('is-active', drawerRuntime.highlightOpen);
      els.toggleHighlightBtn.setAttribute('aria-expanded', String(drawerRuntime.highlightOpen));
    }
    if (els.toggleHighlightLabel) {
      if (allActive) {
        els.toggleHighlightLabel.textContent = '高亮';
      } else {
        const activeCount = HIGHLIGHT_KEYS.filter((k) => Boolean(hf[k])).length;
        els.toggleHighlightLabel.textContent = `高亮 ${activeCount}/3`;
      }
    }
    if (els.standaloneHighlightDot) {
      els.standaloneHighlightDot.classList.toggle('hidden', allActive);
    }

    const triggerBtn = els.lineageBar?.querySelector?.('[data-highlight-trigger]');
    if (triggerBtn) {
      triggerBtn.classList.toggle('is-open', drawerRuntime.highlightOpen);
      triggerBtn.classList.toggle('is-filtered', !allActive);
      triggerBtn.setAttribute('aria-expanded', String(drawerRuntime.highlightOpen));
    }
    const triggerDot = els.lineageBar?.querySelector?.('[data-highlight-dot]');
    if (triggerDot) {
      triggerDot.classList.toggle('hidden', allActive);
    }
    const summaryEl = els.lineageBar?.querySelector?.('[data-highlight-summary]');
    if (summaryEl) {
      summaryEl.textContent = getHighlightSummaryText();
    }
    const summaryBtn = els.lineageBar?.querySelector?.('[data-highlight-summary-btn]');
    if (summaryBtn) {
      summaryBtn.classList.toggle('is-open', drawerRuntime.highlightOpen);
      summaryBtn.setAttribute('aria-expanded', String(drawerRuntime.highlightOpen));
    }
  }

  // ═══ §5 筛选、高亮、人设文案与轨道布局参数 ═══
  function toggleHighlightKey(key) {
    if (!HIGHLIGHT_KEYS.includes(key)) return;
    const hf = state.highlightFocus || createDefaultHighlightFocus();
    const currentlyChecked = Boolean(hf[key]);
    if (currentlyChecked) {
      const remainingCount = HIGHLIGHT_KEYS.filter((k) => Boolean(hf[k]) && k !== key).length;
      if (remainingCount === 0) {
        flashStatusHint('至少保留 1 项高亮');
        return;
      }
    }
    state.highlightFocus = { ...hf, [key]: !currentlyChecked };
    writeStorage(HIGHLIGHT_STORAGE_KEY, JSON.stringify(state.highlightFocus));
    syncHighlightUi();
  }

  function resetHighlightFocus() {
    state.highlightFocus = createDefaultHighlightFocus();
    writeStorage(HIGHLIGHT_STORAGE_KEY, JSON.stringify(state.highlightFocus));
    syncHighlightUi();
  }

  function setDrawerHighlightOpen(open) {
    const nextOpen = Boolean(open);
    if (nextOpen && drawerRuntime.lineageOpen) {
      setDrawerLineageOpen(false);
    }
    if (nextOpen && drawerRuntime.settingsOpen) {
      setDrawerSettingsOpen(false);
    }
    drawerRuntime.highlightOpen = nextOpen;
    if (els.drawerHighlightPopover) {
      if (nextOpen) {
        if (isDrawerMode()) {
          els.drawerHighlightPopover.style.left = '';
          els.drawerHighlightPopover.style.right = '';
          if (typeof els.lineageBar?.getBoundingClientRect === 'function') {
            const rect = els.lineageBar.getBoundingClientRect();
            if (rect && Number.isFinite(rect.bottom) && rect.bottom > 0) {
              els.drawerHighlightPopover.style.top = `${Math.round(rect.bottom + 4)}px`;
            } else {
              els.drawerHighlightPopover.style.top = '';
            }
          }
        } else if (typeof els.toggleHighlightBtn?.getBoundingClientRect === 'function') {
          const rect = els.toggleHighlightBtn.getBoundingClientRect();
          if (rect && Number.isFinite(rect.bottom) && rect.bottom > 0) {
            els.drawerHighlightPopover.style.top = `${Math.round(rect.bottom + 6)}px`;
            const rightDist = Math.max(8, Math.round((window.innerWidth || 0) - rect.right));
            els.drawerHighlightPopover.style.right = `${rightDist}px`;
            els.drawerHighlightPopover.style.left = 'auto';
          } else {
            els.drawerHighlightPopover.style.top = '';
            els.drawerHighlightPopover.style.right = '';
            els.drawerHighlightPopover.style.left = '';
          }
        }
      } else {
        els.drawerHighlightPopover.style.top = '';
        els.drawerHighlightPopover.style.right = '';
        els.drawerHighlightPopover.style.left = '';
      }
      els.drawerHighlightPopover.classList.toggle('hidden', !nextOpen);
    }
    syncHighlightUi();
    if (isDrawerMode()) {
      postDrawerLineageState();
    }
  }

  function setDrawerLineageOpen(open) {
    const chain = state.activeTimeline?.lineage || [];
    const nextOpen = Boolean(open) && isDrawerMode() && chain.length > 1;
    if (nextOpen && drawerRuntime.settingsOpen) {
      setDrawerSettingsOpen(false);
    }
    if (nextOpen && drawerRuntime.highlightOpen) {
      setDrawerHighlightOpen(false);
    }
    drawerRuntime.lineageOpen = nextOpen;
    if (els.drawerLineagePopover) {
      if (nextOpen && typeof els.lineageBar?.getBoundingClientRect === 'function') {
        const rect = els.lineageBar.getBoundingClientRect();
        if (rect && Number.isFinite(rect.bottom) && rect.bottom > 0) {
          els.drawerLineagePopover.style.top = `${Math.round(rect.bottom + 4)}px`;
        } else {
          els.drawerLineagePopover.style.top = '';
        }
      }
      els.drawerLineagePopover.classList.toggle('hidden', !nextOpen);
    }
    const triggerBtn = els.lineageBar?.querySelector?.('#drawerLineageTrigger');
    if (triggerBtn) {
      triggerBtn.classList.toggle('is-open', nextOpen);
      triggerBtn.setAttribute('aria-expanded', String(nextOpen));
    }
    const listEl = els.drawerLineagePopover?.querySelector?.('#drawerLineageList');
    if (nextOpen) {
      try {
        const curRow =
          els.drawerLineagePopover?.querySelector?.('.dlp-row.is-current') ||
          listEl?.querySelector?.('.dlp-row.is-current');
        curRow?.scrollIntoView?.({ block: 'center' });
      } catch {
        // Ignore scrollIntoView errors in non-DOM test sandboxes
      }
    } else if (listEl) {
      clearScrollRevealTimer(listEl);
    }
    postDrawerLineageState();
  }

  function renderLineage() {
    const chain = state.activeTimeline?.lineage || [];

    if (isDrawerMode()) {
      const isAllHl = isAllHighlightActive();
      const hlBtnHtml = `
        <span class="lineage-slot-divider" aria-hidden="true"></span>
        <button type="button"
                class="highlight-trigger ${drawerRuntime.highlightOpen ? 'is-open' : ''} ${!isAllHl ? 'is-filtered' : ''}"
                data-highlight-trigger="1"
                aria-haspopup="true"
                aria-expanded="${drawerRuntime.highlightOpen ? 'true' : 'false'}"
                title="高亮聚焦：多选要突出显示的协作阶段（其余平滑压暗）">
          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
            <polyline points="2 12 12 17 22 12"></polyline>
            <polyline points="2 17 12 22 22 17"></polyline>
          </svg>
          <span class="highlight-trigger-label">高亮</span>
          <span class="highlight-trigger-dot ${isAllHl ? 'hidden' : ''}" data-highlight-dot="1"></span>
        </button>
      `;

      if (chain.length <= 1) {
        if (els.drawerLineagePopover) {
          els.drawerLineagePopover.innerHTML = '';
        }
        if (drawerRuntime.lineageOpen) {
          setDrawerLineageOpen(false);
        } else {
          els.drawerLineagePopover?.classList.add('hidden');
        }
        els.lineageBar.innerHTML = `
          <button type="button"
                  class="lineage-single-hint ${drawerRuntime.highlightOpen ? 'is-open' : ''}"
                  data-highlight-summary-btn="1"
                  aria-haspopup="true"
                  aria-expanded="${drawerRuntime.highlightOpen ? 'true' : 'false'}"
                  title="点击选择高亮聚焦范围">
            <span class="lineage-single-text" data-highlight-summary="1">${esc(getHighlightSummaryText())}</span>
          </button>
          ${hlBtnHtml}
        `;
        const bindHlOpen = (el) => {
          if (!el) return;
          el.addEventListener('click', (e) => {
            e.stopPropagation();
            setDrawerHighlightOpen(!drawerRuntime.highlightOpen);
          });
        };
        bindHlOpen(els.lineageBar.querySelector('[data-highlight-trigger]'));
        bindHlOpen(els.lineageBar.querySelector('[data-highlight-summary-btn]'));
        syncHighlightUi();
        return;
      }

      const upstreamCount = chain.filter((c) => c.relation === 'upstream').length;
      const downstreamCount = chain.filter((c) => c.relation === 'downstream').length;
      const currentIdx = chain.findIndex((c) => c.relation === 'current');
      const sideParts = [];
      if (upstreamCount > 0) sideParts.push(`上游 ${upstreamCount}`);
      if (downstreamCount > 0) sideParts.push(`下游 ${downstreamCount}`);
      const summaryText = sideParts.length > 0
        ? `共 ${chain.length} 窗 · ${sideParts.join(' / ')}`
        : `共 ${chain.length} 窗`;

      els.lineageBar.innerHTML = `
        <button type="button"
                id="drawerLineageTrigger"
                class="lineage-trigger ${drawerRuntime.lineageOpen ? 'is-open' : ''}"
                aria-haspopup="true"
                aria-expanded="${drawerRuntime.lineageOpen ? 'true' : 'false'}"
                title="点击展开完整跨窗接力脉络并切换对话">
          <span class="lineage-trigger-left">
            <svg class="lineage-trigger-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
            </svg>
            <span class="lineage-trigger-label">跨窗接力</span>
            <span class="lineage-trigger-meta">${esc(summaryText)}</span>
          </span>
          <svg class="lineage-trigger-chevron" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="6 9 12 15 18 9"></polyline>
          </svg>
        </button>
        ${hlBtnHtml}
      `;

      if (els.drawerLineagePopover) {
        const rowsHtml = chain
          .map((item, idx) => {
            const isCurrent = item.relation === 'current';
            const isValidId = VALID_CONV_ID_RE.test(String(item.id || ''));
            let relTag = '关联';
            if (isCurrent) relTag = '当前';
            else if (item.relation === 'upstream') relTag = (currentIdx !== -1 && idx === currentIdx - 1) ? '上一窗' : '更早';
            else if (item.relation === 'downstream') relTag = (currentIdx !== -1 && idx === currentIdx + 1) ? '下一窗' : '后续';
            const metaText = item.handoffFile ? `${relTag} · ${item.handoffFile}` : relTag;
            const fullHint = item.handoffFile
              ? `${item.title}（${relTag} · 交接单：${item.handoffFile}）`
              : `${item.title}（${relTag}）`;
            const dotCls = isCurrent ? 'is-current' : (item.relation === 'upstream' ? 'is-upstream' : 'is-downstream');
            const previewBtnHtml = !isCurrent && isValidId
              ? `
                <button type="button"
                        class="dlp-preview-btn"
                        data-lineage-preview="${esc(item.id)}"
                        data-lineage-title="${esc(item.title)}"
                        title="仅在时间线面板内预览，不切走主窗口"
                        aria-label="仅预览 ${esc(item.title)}">
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                    <circle cx="12" cy="12" r="3"></circle>
                  </svg>
                </button>
              `
              : '';
            return `
              <div class="dlp-row ${dotCls}" data-lineage-row-id="${esc(item.id)}" data-lineage-title="${esc(item.title)}">
                <span class="dlp-rail" aria-hidden="true"><span class="dlp-dot ${dotCls}"></span></span>
                <button type="button"
                        class="dlp-main-btn"
                        data-lineage-switch="${esc(item.id)}"
                        data-lineage-title="${esc(item.title)}"
                        title="${esc(fullHint)}">
                  <span class="dlp-item-title">${esc(item.title)}</span>
                  <span class="dlp-item-meta mono">${esc(metaText)}</span>
                </button>
                ${previewBtnHtml}
              </div>
            `;
          })
          .join('');

        els.drawerLineagePopover.innerHTML = `
          <div class="dlp-header">
            <span class="dlp-title">跨窗接力 · 共 ${chain.length} 窗</span>
            <span class="dlp-hint">点整行切主窗</span>
          </div>
          <div class="dlp-list" id="drawerLineageList">
            ${rowsHtml}
          </div>
        `;

        const listEl = els.drawerLineagePopover.querySelector('#drawerLineageList');
        if (listEl) {
          listEl.addEventListener('scroll', () => {
            revealScrollbarBriefly(listEl);
          }, { passive: true });
          listEl.addEventListener('click', (e) => {
            const previewBtn = e.target?.closest?.('[data-lineage-preview]');
            if (previewBtn) {
              e.stopPropagation();
              const targetId = String(previewBtn.dataset.lineagePreview || '').trim();
              const targetTitle = previewBtn.dataset.lineageTitle || '';
              if (!VALID_CONV_ID_RE.test(targetId)) return;
              setDrawerLineageOpen(false);
              if (state.dataMode === 'live') {
                state.userPinnedConv = true;
                drawerRuntime.syncEpoch++;
              }
              switchToTargetTimeline(targetId, targetTitle);
              return;
            }
            const rowEl = e.target?.closest?.('.dlp-row[data-lineage-row-id]');
            if (!rowEl) return;
            const targetId = String(rowEl.dataset.lineageRowId || '').trim();
            const targetTitle = rowEl.dataset.lineageTitle || '';
            if (!VALID_CONV_ID_RE.test(targetId)) return;
            const hostNow = drawerRuntime.lastHostConvId || '';
            if (hostNow && targetId === hostNow) {
              setDrawerLineageOpen(false);
              flashStatusHint('当前已在该对话');
              return;
            }
            setDrawerLineageOpen(false);
            const mainBtn = rowEl.querySelector?.('.dlp-main-btn') || rowEl;
            void openTargetConversation(targetId, targetTitle, mainBtn);
          });
        }
      }

      const triggerBtn = els.lineageBar.querySelector('#drawerLineageTrigger');
      if (triggerBtn) {
        triggerBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          setDrawerLineageOpen(!drawerRuntime.lineageOpen);
        });
      }
      const hlTriggerBtn = els.lineageBar.querySelector('[data-highlight-trigger]');
      if (hlTriggerBtn) {
        hlTriggerBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          setDrawerHighlightOpen(!drawerRuntime.highlightOpen);
        });
      }
      syncHighlightUi();
      return;
    }

    if (els.drawerLineagePopover) {
      els.drawerLineagePopover.innerHTML = '';
      els.drawerLineagePopover.classList.add('hidden');
    }
    if (chain.length <= 1) {
      els.lineageBar.innerHTML = '';
      if (drawerRuntime.lineageOpen) {
        setDrawerLineageOpen(false);
      }
      syncHighlightUi();
      return;
    }
    const hostJumpReady = state.dataMode === 'live' && canHostOpenConversation();
    const itemsHtml = chain
      .map((item, idx) => {
        const isCurrent = item.relation === 'current';
        const arrow = idx < chain.length - 1 ? '<span class="lineage-arrow">→</span>' : '';
        const titleHint = item.handoffFile
          ? `点击在面板内看时间线 · 交接单：${item.handoffFile}`
          : `${item.title}（点击在面板内看时间线）`;
        const openHint = state.dataMode === 'mock'
          ? '示例模式：切换查看该示例对话时间线'
          : (hostJumpReady ? `打开真实对话：${item.title}` : `复制对话链接：${item.title}`);
        const openBtnHtml = !isCurrent && VALID_CONV_ID_RE.test(String(item.id || ''))
          ? `<button type="button" class="lineage-open-btn" data-open-conv="${esc(item.id)}" data-open-title="${esc(item.title)}" title="${esc(openHint)}" aria-label="打开对话 ${esc(item.title)}">↗</button>`
          : '';
        return `
          <span class="lineage-item">
            <button type="button" class="lineage-node ${isCurrent ? 'is-current' : ''}" data-lineage-id="${esc(item.id)}" data-lineage-title="${esc(item.title)}" title="${esc(titleHint)}">
              <span>${esc(item.title)}</span>
            </button>${openBtnHtml}
          </span>
          ${arrow}
        `;
      })
      .join('');

    els.lineageBar.innerHTML = `<span class="lineage-label">跨窗接力</span>${itemsHtml}`;
    els.lineageBar.querySelectorAll('[data-lineage-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.lineageId;
        if (targetId && targetId !== state.activeConvId) {
          if (state.dataMode === 'live') {
            state.userPinnedConv = true;
            drawerRuntime.syncEpoch++;
          }
          switchToTargetTimeline(targetId, btn.dataset.lineageTitle || '');
        }
      });
    });
    els.lineageBar.querySelectorAll('[data-open-conv]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openTargetConversation(btn.dataset.openConv, btn.dataset.openTitle || '', btn);
      });
    });
    syncHighlightUi();
  }

  function renderHud() {
    const s = state.activeTimeline?.summary || {
      rounds: 0,
      branches: 0,
      totalCostCny: 0,
      totalCostUsd: 0,
      cacheRate: 0
    };
    const text = `${s.rounds} 轮 · ${s.branches} 路协作 · ${formatCostSummary(s)} · 缓存 ${s.cacheRate}%`;
    els.hudInline.textContent = text;
    if (els.dspHudInline) {
      els.dspHudInline.textContent = text;
    }
  }

  function syncDrawerSettingsUi() {
    if (els.dspAiCondenseBtn && els.dspAiCondenseState) {
      els.dspAiCondenseBtn.classList.toggle('is-active', state.aiCondense);
      els.dspAiCondenseBtn.setAttribute('aria-pressed', String(state.aiCondense));
      els.dspAiCondenseState.textContent = state.aiCondense ? '开' : '关';
    }
    if (els.dspInteractionBtn && els.dspInteractionState) {
      els.dspInteractionBtn.classList.toggle('is-active', state.interactionTone);
      els.dspInteractionBtn.setAttribute('aria-pressed', String(state.interactionTone));
      els.dspInteractionState.textContent = state.interactionTone ? '开' : '关';
    }
    if (els.dspFoldAllBtn && els.dspFoldAllState) {
      els.dspFoldAllBtn.classList.toggle('is-active', !state.defaultFoldConcurrent);
      els.dspFoldAllBtn.setAttribute('aria-pressed', String(!state.defaultFoldConcurrent));
      els.dspFoldAllState.textContent = state.defaultFoldConcurrent ? '+N 折叠' : '全展开';
    }
    if (els.dspNoiseBtn && els.dspNoiseState) {
      els.dspNoiseBtn.classList.toggle('is-active', state.showNoise);
      els.dspNoiseBtn.setAttribute('aria-pressed', String(state.showNoise));
      els.dspNoiseState.textContent = state.showNoise ? '开' : '关';
    }
    if (els.dspCollabBarBtn && els.dspCollabBarState) {
      els.dspCollabBarBtn.classList.toggle('is-active', state.drawerShowCollabBar);
      els.dspCollabBarBtn.setAttribute('aria-pressed', String(state.drawerShowCollabBar));
      els.dspCollabBarState.textContent = state.drawerShowCollabBar ? '开' : '关';
    }
    if (els.dspLaneFilters) {
      els.dspLaneFilters.querySelectorAll('[data-lane]').forEach((b) => {
        b.classList.toggle('active', b.dataset.lane === state.laneFilter);
      });
    }
    if (els.dspSearchInput && document.activeElement !== els.dspSearchInput && els.dspSearchInput.value !== state.searchRaw) {
      els.dspSearchInput.value = state.searchRaw;
    }
  }

  function postDrawerSettingsState() {
    if (!isDrawerMode() || !window.parent || window.parent === window) return;
    const filterActive = state.laneFilter !== 'all' || Boolean(state.searchQuery) || state.showNoise;
    try {
      window.parent.postMessage(
        {
          type: 'agy-timeline:settings-state',
          open: Boolean(drawerRuntime.settingsOpen),
          filterActive
        },
        getDrawerTargetOrigin()
      );
    } catch {
      // Ignore postMessage failure in restricted frames
    }
  }

  function setDrawerSettingsOpen(open) {
    const nextOpen = Boolean(open);
    if (nextOpen && drawerRuntime.lineageOpen) {
      setDrawerLineageOpen(false);
    }
    if (nextOpen && drawerRuntime.highlightOpen) {
      setDrawerHighlightOpen(false);
    }
    drawerRuntime.settingsOpen = nextOpen;
    if (els.drawerSettingsPopover) {
      els.drawerSettingsPopover.classList.toggle('hidden', !drawerRuntime.settingsOpen);
    }
    if (els.drawerSettingsBtn) {
      els.drawerSettingsBtn.classList.toggle('is-active', drawerRuntime.settingsOpen);
      els.drawerSettingsBtn.setAttribute('aria-expanded', String(drawerRuntime.settingsOpen));
    }
    if (drawerRuntime.settingsOpen) {
      syncDrawerSettingsUi();
    } else if (els.drawerSettingsPopover) {
      clearScrollRevealTimer(els.drawerSettingsPopover);
    }
    postDrawerSettingsState();
  }

  function updateFilterDot() {
    const active = state.laneFilter !== 'all' || Boolean(state.searchQuery) || state.showNoise;
    els.filterDot.classList.toggle('hidden', !active);
    if (els.drawerSettingsDot) {
      els.drawerSettingsDot.classList.toggle('hidden', !active);
    }
    syncDrawerSettingsUi();
    postDrawerSettingsState();
  }

  function branchMatches(b, resolvedInteraction = null) {
    const nested = Array.isArray(b.nestedExternal) ? b.nestedExternal : [];
    if (state.laneFilter !== 'all' && b.lane !== state.laneFilter) {
      if (!nested.some((ne) => ne.lane === state.laneFilter)) return false;
    }
    if (!state.searchQuery) return true;
    const q = state.searchQuery.toLowerCase();
    return [
      b.providerLabel,
      b.modeTag,
      b.statusLabel,
      b.intentSummary,
      b.briefSummary,
      b.followUpSummary,
      resolvedInteraction?.dispatch || '',
      resolvedInteraction?.ack || '',
      resolvedInteraction?.deliver || '',
      resolvedInteraction?.praise || '',
      b.instruction,
      b.result,
      b.artifactPath,
      b.targetTitle,
      b.targetConvId,
      ...nested.flatMap((ne) => [ne.providerLabel, ne.modeTag, ne.statusLabel, ne.costText])
    ]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  }

  function resolveParentBranchInteractions(node) {
    const map = new Map();
    const branches = node?.branches || [];
    if (branches.length === 0) return map;
    const sets = {
      usedDispatchSet: new Set(),
      usedAckSet: new Set(),
      usedDeliverSet: new Set(),
      usedPraiseSet: new Set()
    };
    for (const b of branches) {
      map.set(b, pickBranchInteraction(b, sets));
    }
    return map;
  }

  function nodeMatches(n, branchInteractionMap = null) {
    if (n.kind === 'noise_group') {
      return state.showNoise && state.laneFilter === 'all' && !state.searchQuery;
    }
    if (n.kind === 'user') {
      if (state.laneFilter !== 'all') return false;
      if (!state.searchQuery) return true;
      return String(n.content || '').toLowerCase().includes(state.searchQuery.toLowerCase());
    }
    if (n.kind === 'dialogue_group') {
      if (state.laneFilter !== 'all') return false;
      if (!state.searchQuery) return true;
      const q = state.searchQuery.toLowerCase();
      return [
        n.localTopic,
        ...(n.localBullets || []),
        n.decisionTag,
        n.aiSummary?.topic,
        n.aiSummary?.flow,
        n.aiSummary?.decision,
        ...(n.exchanges || []).map((ex) => ex.content)
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    }
    const matchingBranches = (n.branches || []).filter((b) => branchMatches(b, branchInteractionMap?.get(b) || null));
    if (state.laneFilter !== 'all') return matchingBranches.length > 0;
    if (!state.searchQuery) return true;
    const q = state.searchQuery.toLowerCase();
    const textHit = [n.title, n.briefSummary, n.conclusion, n.model]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
    return textHit || matchingBranches.length > 0;
  }

  const VERDICT_LABEL_MAP = {
    APPROVE: '复审通过',
    CHANGES_REQUESTED: '建议修改',
    NEEDS_DISCUSSION: '待商榷'
  };

  function localizeStatusLabel(rawLabel) {
    const s = String(rawLabel || '').trim();
    return VERDICT_LABEL_MAP[s.toUpperCase()] || s;
  }

  function statusPhraseHtml(b, opts = {}) {
    if (opts.compactDrawer) {
      const durPart = opts.durStr ? `<span class="meta-sep">·</span><span class="duration-inline">${esc(opts.durStr)}</span>` : '';
      if (b.status === 'running') {
        return `<span class="status-phrase is-running"><span class="running-pulse-dot" aria-hidden="true"></span>${esc(b.statusLabel || '执行中')}</span>${durPart}`;
      }
      const cls = b.status === 'ok' ? 'is-ok' : b.status === 'warn' ? 'is-warn' : 'is-blocked';
      const icon = b.status === 'ok' ? '✓' : b.status === 'warn' ? '!' : '✕';
      const showCost = b.costText && !/零外部费用|本地零费用|站内额度|未匹配账本/.test(b.costText);
      const costPart = showCost ? `<span class="meta-sep">·</span><span class="cost-inline">${esc(b.costText)}</span>` : '';
      return `<span class="status-phrase ${cls}">${icon} ${esc(localizeStatusLabel(b.statusLabel))}</span>${durPart}${costPart}`;
    }
    if (b.status === 'running') {
      return `<span class="status-phrase is-running"><span class="running-pulse-dot" aria-hidden="true"></span>⏳ ${esc(b.statusLabel || '后台执行中')}</span>`;
    }
    const cls = b.status === 'ok' ? 'is-ok' : b.status === 'warn' ? 'is-warn' : 'is-blocked';
    const icon = b.status === 'ok' ? '✓' : b.status === 'warn' ? '!' : '✕';
    const showCost = b.costText && !/零外部费用|本地零费用|站内额度|未匹配账本/.test(b.costText);
    return `
      <span class="status-phrase ${cls}">${icon} ${esc(localizeStatusLabel(b.statusLabel))}</span>
      ${showCost ? `<span class="cost-inline">${esc(b.costText)}</span>` : ''}
    `;
  }

  const SYMMETRIC_S_K = 0.56;

  const PERSONA_VOICE_POOL = {
    openai: {
      ack: [
        '交给我，马上把关',
        '小场面，这就开改',
        '收到，先核核心逻辑',
        '明白，按清单理改动'
      ],
      ackRunning: [
        '后台逐行核对中～',
        '正在打磨细节边界',
        '深度推演结构中～'
      ],
      deliver: {
        ok: [
          '没硬伤，放心合吧',
          '边界干净，直接放行',
          '落妥啦，自检全绿',
          '核完啦，随时可验收'
        ],
        warn: [
          '揪出硬伤，修完再合',
          '留了几个口子等你定',
          '边界有隐患，看详情'
        ],
        timeout: [
          '对端超时，现场留好',
          '外线卡住，先交进度'
        ]
      }
    },
    deepseek: {
      ack: [
        '行，啃完再去干饭',
        '来啦，这就查边界',
        '接单，先理通逻辑',
        '明白，上脑过一遍'
      ],
      ackRunning: [
        '埋头啃逻辑中～',
        '飞速推演，别催饭',
        '顺着调用链摸底中'
      ],
      deliver: {
        ok: [
          '没硬伤，讨碗白饭不',
          '齐活啦，我歇会儿去',
          '没毛病，安心收工啦',
          '逻辑捋直，直接用'
        ],
        warn: [
          '盯出毛病，改完再收',
          '拿不准的标底下啦',
          '揪出暗坑，快补齐'
        ],
        timeout: [
          '通道堵了，先交进度',
          '超时断线，记下位置'
        ]
      }
    },
    claude: {
      ack: [
        '好的，细核逻辑边界',
        '明白，逐条看措辞',
        '收到，先通读上下文',
        '好的，盯紧每处细节'
      ],
      ackRunning: [
        '细致梳理上下文中',
        '后台认真核边界中',
        '反复斟酌细节中～'
      ],
      deliver: {
        ok: [
          '审妥啦，很稳妥',
          '复核完毕，很清爽',
          '逻辑理顺，请过目',
          '边界周全，可推进'
        ],
        warn: [
          '有两处边界请斟酌',
          '标出几处合规细节',
          '有小疑点待您确认'
        ],
        timeout: [
          '接口受阻，已存进度',
          '连接中断，已记完成'
        ]
      }
    },
    glm: {
      ack: [
        '竖起耳朵核依据啦',
        '收到，按规范对齐',
        '明白，分条查线索',
        '接单，记进小本本'
      ],
      ackRunning: [
        '竖耳比对依据中～',
        '按条文逐项核验中',
        '梳理证据链口径中'
      ],
      deliver: {
        ok: [
          '条文对严实，请核卷',
          '依据链理清，在下方',
          '逐条核过，可推进',
          '细节严密，已交卷'
        ],
        warn: [
          '核出分歧，已标依据',
          '条文口径待更新～',
          '标出疑点，请核卷'
        ],
        timeout: [
          '通道卡顿，先交部分',
          '超时中断，已记条目'
        ]
      }
    },
    minimax: {
      ack: [
        'Action！这就开搭',
        '灵感接住，开机落盘',
        '收到！调镜头顺交互',
        '明白，就位开拍啦'
      ],
      ackRunning: [
        '片场赶工搭建中～',
        '紧锣密鼓落盘中～',
        '打磨交互手感中～'
      ],
      deliver: {
        ok: [
          '杀青交卷，快看看～',
          '一遍过，效果落盘啦',
          '交互顺滑，请检阅～',
          '初版出炉，看下面'
        ],
        warn: [
          '先喊卡，两处等你定',
          '主干好了，细节待定',
          '样片交上，微调标好'
        ],
        timeout: [
          '片场断电，现场留好',
          '超时停机，已拍都在'
        ]
      }
    },
    hy4: {
      ack: [
        '成，这摊账我来盘',
        '收到，盯紧风险口',
        '行，先筛底线漏洞',
        '明白，理清关键口'
      ],
      ackRunning: [
        '后台逐笔盘账中～',
        '盯紧风险边际中～',
        '稳步核查，随时报'
      ],
      deliver: {
        ok: [
          '账盘清了，没踩雷',
          '初评齐活，兜得住',
          '风险排过，安稳过',
          '全盘扎实，可推进'
        ],
        warn: [
          '风险口已标红啦',
          '这两处风控得留神',
          '账面有疑点，看详情'
        ],
        timeout: [
          '路堵了，交回半摊',
          '超时收账，已核全留'
        ]
      }
    },
    tri: {
      ack: [
        '三家亮灯，分头切卷',
        '三路并排开审啦',
        '三方进场，同步比对'
      ],
      ackRunning: [
        '三路后台同步审卷',
        '三方交叉核验中～',
        '埋头细查，很快碰头'
      ],
      deliver: {
        ok: [
          '三路到齐，对严实了',
          '交叉核过，齐活交回',
          '意见齐了，请核卷'
        ],
        warn: [
          '核出分歧，等你定焦',
          '标出疑点，待您裁决',
          '发现瑕疵，请核阅'
        ],
        timeout: [
          '有路卡顿，先交部分',
          '部分超时，已汇总好'
        ]
      }
    },
    gemini_offload: {
      ack: [
        '收到，这就理清爽',
        '明白，脱敏拆解去',
        '接住，提纯正文去',
        '交给我，先扫噪点'
      ],
      ackRunning: [
        '哗啦啦理图文中～',
        '飞速识别归整中～',
        '压缩提纯笔记中～'
      ],
      deliver: {
        ok: [
          '理清爽啦，已落盘',
          '要点摘齐，又好读',
          '大块头驯服交卷！',
          '去噪提纯全搞定～'
        ],
        warn: [
          '模糊处标红等你核',
          '存疑片段看详情～',
          '几处小地方请你核'
        ],
        timeout: [
          '分流堵车，先交部分',
          '超时了，未完已记下'
        ]
      }
    },
    handoff: {
      ack: [
        '接棒，带资料去新窗',
        '收到，这就拉新窗',
        '交给我，开下一棒'
      ],
      ackRunning: [
        '打包交接拉新窗中',
        '稳稳递上下文中～'
      ],
      deliver: {
        ok: [
          '新窗拉好，交接到位',
          '棒交出去，随时续聊',
          '齐整交接，旧窗收口'
        ],
        warn: [
          '新窗好了，备注留意',
          '交接完成，看详情'
        ],
        timeout: [
          '拉窗超时，先交现场',
          '未回执，草稿留好了'
        ]
      }
    },
    subagent: {
      ack: [
        '收到，马上开工',
        '明白，去翻线索啦',
        '接单，我去摸底',
        '收到，马上排查'
      ],
      ackRunning: [
        '独立沙箱摸底中～',
        '后台翻线索呢～',
        '核对线索中，很快'
      ],
      deliver: {
        ok: [
          '跑完回传啦！',
          '搞定，线索齐了',
          '摸透啦，证据在这',
          '支线齐活咯～'
        ],
        warn: [
          '摸到岔路，等你定',
          '大头齐了，几处待核',
          '带回线索，等你拍板'
        ],
        timeout: [
          '超时先交阶段进度',
          '跑超时了，现场在这'
        ]
      }
    },
    qwen: {
      ack: [
        '显卡热身，离线开算',
        '收到，全程本地跑',
        '明白，拉本地权重'
      ],
      ackRunning: [
        '本地满载推理中～',
        '本机逐条核对中～',
        '显存接力开算中～'
      ],
      deliver: {
        ok: [
          '本地跑通，落盘交卷',
          '零外发稳稳收工啦',
          '本机算完，明细好了'
        ],
        warn: [
          '本地有异常，请核对',
          '个别长尾项待复查'
        ],
        timeout: [
          '跑太久收线，成果留',
          '算力超时，已留轮次'
        ]
      }
    },
    gemma: {
      ack: [
        '异构就位，离线挑漏',
        '收到，断网独立复核',
        '明白，换底座查盲区'
      ],
      ackRunning: [
        '本地交叉扫漏中～',
        '离线盲审推进中～'
      ],
      deliver: {
        ok: [
          '离线扫完，报告落盘',
          '独立复核收工啦！'
        ],
        warn: [
          '扫出差异，看详情',
          '个别边界值得再盯'
        ],
        timeout: [
          '超时先停，已落盘',
          '部分超时，记录留好'
        ]
      }
    },
    local: {
      ack: [
        '本地模型已拉起～',
        '收到，离线安全开算',
        '显卡就位，按轮开跑'
      ],
      ackRunning: [
        '本地轮流推理中～',
        '离线跑批盯显存中',
        '本机接力运算中～'
      ],
      deliver: {
        ok: [
          '跑完已释放端口！',
          '离线跑通，报告落盘',
          '本地圆满收工啦～'
        ],
        warn: [
          '部分轮次触发提醒',
          '已结束，有异常待看'
        ],
        timeout: [
          '超时止损，成果保留',
          '部分超时，日志存好'
        ]
      }
    }
  };

  const PLANNER_INTERACTION_POOL = {
    review: {
      dispatch: [
        '帮忙过一眼有没有坑',
        '这批改动你把把关',
        '只读过一轮改动吧',
        '帮忙仔细审下兜底'
      ],
      praise: {
        ok: [
          '核得真干净，放心合',
          '一路绿灯，真踏实！',
          '复审全过，继续推进',
          '兜底确认，心里有底'
        ],
        warn: [
          '揪得真准，我这就补',
          '刚好合并前填暗坑！',
          '盯出漏洞，省大麻烦'
        ],
        timeout: [
          '卡住不慌，情报留着',
          '断线了，我本地复核'
        ]
      }
    },
    relay: {
      dispatch: [
        '这块按蓝图落地吧',
        '帮忙补齐并自检下',
        '麻烦顺一下这部分',
        '按方案写，有疑标出'
      ],
      praise: {
        ok: [
          '干净利落，一遍过！',
          '严丝合缝，直接验收',
          '省了我好大力气！',
          '清爽稳妥，往下走啦'
        ],
        warn: [
          '架子很稳，余下我补',
          '干得不错，细节我收'
        ],
        timeout: [
          '断线不慌，我接着写',
          '超时了，我本地兜住'
        ]
      }
    },
    offload: {
      dispatch: [
        '先帮我理清爽这堆',
        '批量素材先提纯下',
        '先转成干净文本吧',
        '长内容交你分流下'
      ],
      praise: {
        ok: [
          '理得齐整，真省心！',
          '省了好多额度功夫',
          '提纯效率太顶啦！',
          '很细致，直接深加工'
        ],
        warn: [
          '大头清楚，我核余下',
          '主体够用，我补存疑'
        ],
        timeout: [
          '堵车不慌，先用部分',
          '超时了，我本地续跑'
        ]
      }
    },
    tri: {
      dispatch: [
        '{n} 路并排过材料～',
        '分头初评，分歧标出',
        '三路同步核查依据'
      ],
      praise: {
        ok: [
          '三路全对上，定焦！',
          '互验严密，太省心啦',
          '角度很准，进终审咯'
        ],
        warn: [
          '比出分歧，这就裁决',
          '瑕疵关键，合并定夺'
        ],
        timeout: [
          '按已回传意见推进～',
          '其余情报够撑核卷'
        ]
      }
    },
    handoff: {
      dispatch: [
        '带交接单去新窗啦',
        '把脉络递去新对话'
      ],
      praise: {
        ok: [
          '无缝接上，真省心！',
          '这棒交得真丝滑！'
        ],
        warn: [
          '新窗已起，备注记下',
          '接力到位，后续跟进'
        ],
        timeout: [
          '草稿在手，不耽误事',
          '超时了，我补链接吧'
        ]
      }
    },
    subagent: {
      dispatch: [
        '独立上下文摸个底～',
        '这段支线交给你跑',
        '去探一下带回线索',
        '独立跑通挑重点回'
      ],
      praise: {
        ok: [
          '底细摸透，太顶啦！',
          '又快又全，真省心！',
          '证据扎实，合并推进',
          '摸底精准，往下走咯'
        ],
        warn: [
          '岔路探出，我来拍板',
          '线索及时，这就定夺'
        ],
        timeout: [
          '阶段情报也很有用～',
          '先收线，我主线翻下'
        ]
      }
    },
    local: {
      dispatch: [
        '本机离线跑，不出门',
        '拉本地显卡算一轮',
        '走本地跑，稳又划算'
      ],
      praise: {
        ok: [
          '又稳又省，零外发！',
          '本地顶住全卷推理',
          '零费用，极其省心～'
        ],
        warn: [
          '跑出差异，对照调优',
          '长尾早发现，省心'
        ],
        timeout: [
          '已有轮次接着用～',
          '先收口，结合调参数'
        ]
      }
    }
  };

  const MULTI_INTERACTION_POOL = {
    dispatch: [
      '{n} 路并行出发！',
      '拆成 {n} 路齐步走',
      '{n} 路分头进场啦'
    ],
    praiseOk: [
      '全员齐活，漂亮！',
      '{done} 路稳稳交卷～',
      '{n} 路配合太丝滑'
    ],
    praiseWarn: [
      '{done} 路到齐，这就修',
      '疑点收齐，马上补'
    ],
    praisePartial: [
      '先收 {done}/{n} 路推进',
      '{done} 路先合，余下我兜'
    ]
  };

  function hashString32(str = '') {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function pickFromPoolDedup(list, seedStr, usedSet) {
    if (!Array.isArray(list) || list.length === 0) return '';
    const startIdx = hashString32(seedStr) % list.length;
    for (let offset = 0; offset < list.length; offset++) {
      const candidate = list[(startIdx + offset) % list.length];
      const dedupKey = formatSpeechBubbleText(candidate, true);
      if (!usedSet || !usedSet.has(dedupKey)) {
        usedSet?.add(dedupKey);
        return candidate;
      }
    }
    return '';
  }

  function calmLaneAction(b) {
    const lane = String(b?.lane || '');
    const mode = String(b?.modeTag || '');
    const provider = String(b?.providerLabel || '');
    if (lane === 'review') {
      return /arch-consult/i.test(mode) ? '架构会诊' : '代码复审';
    }
    if (lane === 'relay') {
      if (/diagnose/i.test(mode)) return '只读排查';
      if (/blueprint/i.test(mode)) return '只读出图';
      if (/opus/i.test(mode) || /claude/i.test(provider)) return '外包攻坚';
      if (/minimax/i.test(mode)) return '前端开发';
      return '外包开发';
    }
    if (lane === 'offload') {
      if (/化学教研/.test(mode)) return /只读查询/.test(mode) ? '教研预检' : '教研二审';
      if (/法律脱敏/.test(mode)) return /只读查询/.test(mode) ? '脱敏预检' : '脱敏外脑';
      const offloadParts = provider.split(' / ').map((s) => s.trim()).filter(Boolean);
      if (offloadParts.length > 0 && offloadParts.every((p) => /元典|得理|法律库/.test(p))) {
        return /只读查询/.test(mode) ? '法律库探活' : '法律库检索';
      }
      if (provider.includes(' / ')) return /只读查询/.test(mode) ? '多通道查询' : '多通道并发';
      if (/只读查询/.test(mode)) return '状态查询';
      if (/audio/i.test(mode)) return '音频转写';
      if (/ocr|pdf/i.test(mode)) return '图文识别';
      return 'API 分流';
    }
    if (lane === 'tri') {
      return /consult/i.test(mode) ? '法条核查' : '三方初评';
    }
    if (lane === 'local') return '本地推理';
    if (isHandoffBranch(mode, provider)) return '跨窗接力';
    if (/send_message/i.test(mode)) return '追问子代理';
    if (/swarm/i.test(mode)) return /切模型/.test(mode) ? 'Swarm 切模型' : 'Swarm 内置池';
    return '子代理协作';
  }

  function formatSpeechBubbleText(text, isWarm) {
    const s = String(text || '').trim();
    if (!s) return '';
    if (isWarm) {
      if (s.startsWith('「') && s.endsWith('」')) return s;
      if (s.startsWith('「')) return `${s}」`;
      if (s.endsWith('」')) return `「${s}`;
      return `「${s}」`;
    }
    return s;
  }

  function formatFloatBubbleText(text) {
    return String(text || '').trim().replace(/^「+|」+$/g, '').trim();
  }

  function resolveVoiceKey(b, bIdent) {
    if (b?.lane === 'tri' && bIdent?.brandLabel === '三方联审') return 'tri';
    if (bIdent?.brandLabel === '跨窗接力') return 'handoff';
    if (bIdent?.brandKey === 'gemini') return 'gemini_offload';
    if (bIdent?.brandKey && PERSONA_VOICE_POOL[bIdent.brandKey]) return bIdent.brandKey;
    return 'subagent';
  }

  function pickBranchInteraction(b, sets) {
    if (!b) {
      return { dispatch: '', ack: '', deliver: '', praise: '' };
    }
    const action = calmLaneAction(b);
    const bIdent = parseModelIdentity(b.providerLabel, b.lane, b.modeTag);
    const voiceKey = resolveVoiceKey(b, bIdent);
    const voicePool = PERSONA_VOICE_POOL[voiceKey] || PERSONA_VOICE_POOL.subagent;
    const plannerKey = voiceKey === 'handoff'
      ? 'handoff'
      : (PLANNER_INTERACTION_POOL[b.lane] ? b.lane : 'subagent');
    const plannerPool = PLANNER_INTERACTION_POOL[plannerKey];

    if (!state.interactionTone) {
      const dispatch = `派发 · ${action}`;
      if (b.status === 'blocked') {
        return { dispatch, ack: '', deliver: '', praise: '' };
      }
      if (b.status === 'running') {
        return { dispatch, ack: '接单 · 后台执行中', deliver: '', praise: '' };
      }
      return {
        dispatch,
        ack: `接单 · ${action}`,
        deliver: `交卷 · ${localizeStatusLabel(b.statusLabel || '完成')}`,
        praise: `收卷 · 已接回${action}结果`
      };
    }

    if (b.status === 'blocked') {
      const dispatch = pickFromPoolDedup(plannerPool.dispatch, `${b.id || b.providerLabel}|d`, sets?.usedDispatchSet);
      return { dispatch, ack: '', deliver: '', praise: '' };
    }

    if (b.status === 'running') {
      const dispatch = pickFromPoolDedup(plannerPool.dispatch, `${b.id || b.providerLabel}|d`, sets?.usedDispatchSet);
      const ack = pickFromPoolDedup(voicePool.ackRunning, `${b.id || b.providerLabel}|ar`, sets?.usedAckSet);
      return { dispatch, ack, deliver: '', praise: '' };
    }

    const outcomeKey = b.status === 'warn'
      ? (/超时|timeout|exit\s*2|跳过|回退/i.test(String(b.statusLabel || '')) ? 'timeout' : 'warn')
      : 'ok';

    const ai = state.aiCondense && b.aiInteraction && typeof b.aiInteraction === 'object'
      ? b.aiInteraction
      : null;

    const choose = (aiField, list, seedSuffix, usedSet) => {
      const aiText = typeof ai?.[aiField] === 'string' ? ai[aiField].trim() : '';
      const aiKey = formatSpeechBubbleText(aiText, true);
      if (aiText && (!usedSet || !usedSet.has(aiKey))) {
        usedSet?.add(aiKey);
        return aiText;
      }
      return pickFromPoolDedup(list, `${b.id || b.providerLabel}|${seedSuffix}`, usedSet);
    };

    return {
      dispatch: choose('dispatch', plannerPool.dispatch, 'd', sets?.usedDispatchSet),
      ack: choose('ack', voicePool.ack, 'a', sets?.usedAckSet),
      deliver: choose('deliver', voicePool.deliver[outcomeKey] || voicePool.deliver.ok, 'dl', sets?.usedDeliverSet),
      praise: choose('praise', plannerPool.praise[outcomeKey] || plannerPool.praise.ok, 'p', sets?.usedPraiseSet)
    };
  }

  function pickGroupInteraction(node, visibleBranches, completedVisible, bInteractMap) {
    let dispatchText = '';
    if (visibleBranches.length === 1) {
      dispatchText = bInteractMap?.get(visibleBranches[0])?.dispatch || '';
    } else if (visibleBranches.length >= 2) {
      if (!state.interactionTone) {
        dispatchText = `并行派发 · ${visibleBranches.length} 路外援`;
      } else {
        const list = MULTI_INTERACTION_POOL.dispatch;
        const tpl = list[hashString32(`${node.id || ''}|md`) % list.length];
        dispatchText = tpl.replace(/\{n\}/g, String(visibleBranches.length));
      }
    }

    let praiseText = '';
    if (completedVisible.length === 1) {
      praiseText = bInteractMap?.get(completedVisible[0])?.praise || '';
    } else if (completedVisible.length >= 2) {
      if (!state.interactionTone) {
        praiseText = `收卷 · 已回收 ${completedVisible.length}/${visibleBranches.length} 路`;
      } else {
        const hasPartial = completedVisible.length < visibleBranches.length;
        const hasWarn = completedVisible.some((b) => b.status === 'warn');
        const list = hasPartial
          ? MULTI_INTERACTION_POOL.praisePartial
          : hasWarn
          ? MULTI_INTERACTION_POOL.praiseWarn
          : MULTI_INTERACTION_POOL.praiseOk;
        const tpl = list[hashString32(`${node.id || ''}|mp`) % list.length];
        praiseText = tpl
          .replace(/\{done\}/g, String(completedVisible.length))
          .replace(/\{n\}/g, String(visibleBranches.length));
      }
    }

    return { dispatchText, praiseText };
  }

  function normalizeCompareText(str) {
    return String(str || '')
      .trim()
      .replace(/(?:…|\.{3})+$/g, '')
      .replace(/[\s\u3000.,;:!?，。；：！？、·\-—_()（）[\]【】「」"'`]+/g, '')
      .toLowerCase();
  }

  function isDuplicateOrContainedText(a, b) {
    const na = normalizeCompareText(a);
    const nb = normalizeCompareText(b);
    if (!na || !nb) return true;
    if (na === nb) return true;
    const shorter = na.length <= nb.length ? na : nb;
    const longer = na.length <= nb.length ? nb : na;
    return shorter.length >= 6 && longer.includes(shorter);
  }

  function isTextCoveredBy(subText, containerText) {
    const na = normalizeCompareText(subText);
    const nb = normalizeCompareText(containerText);
    if (!na || !nb) return true;
    if (na === nb) return true;
    return na.length >= 6 && nb.includes(na);
  }

  function buildDedupedSubtitle(bIdent) {
    const brandNorm = normalizeCompareText(bIdent?.brandLabel || '');
    const parts = [];
    for (const raw of [bIdent?.subModel, bIdent?.actionHint]) {
      const text = String(raw || '').trim();
      if (!text) continue;
      const norm = normalizeCompareText(text);
      if (!norm || (brandNorm && norm === brandNorm)) continue;
      if (parts.some((p) => isDuplicateOrContainedText(p, text))) continue;
      parts.push(text);
    }
    return parts.join(' · ');
  }

  const DRAWER_LANE_X = [30, 47, 64, 80, 96];
  const DRAWER_GUTTER_BY_MAX_LANE = [34, 52, 68, 86, 102, 118];
  const WIDE_RAIL_WIDTHS = [80, 104, 128, 152, 176];
  const NARROW_RAIL_WIDTHS = [64, 78, 92, 106, 120];

  function getDrawerGutterWidth(maxLane) {
    const idx = Math.max(0, Math.min(DRAWER_GUTTER_BY_MAX_LANE.length - 1, Number(maxLane) + 1));
    return DRAWER_GUTTER_BY_MAX_LANE[idx];
  }

  function getNarrowGutterWidth(maxLane) {
    if (!Number.isFinite(Number(maxLane)) || Number(maxLane) < 0) return 64;
    return NARROW_RAIL_WIDTHS[Math.max(0, Math.min(NARROW_RAIL_WIDTHS.length - 1, Number(maxLane)))];
  }

  function sortCompletedEntriesDeterministically(entries, getMeta) {
    const list = Array.isArray(entries) ? entries.slice() : [];
    if (list.length <= 1) return list;
    const keyed = list.map((item, i) => {
      const m = getMeta(item, i) || {};
      return {
        item,
        key: [
          m.liveSeq > 0 ? m.liveSeq : 0,
          m.step ?? Infinity,
          m.ms ?? Infinity,
          m.dur ?? Infinity,
          m.isLast ? 1 : 0,
          Number.isFinite(m.origIdx) ? m.origIdx : i
        ]
      };
    });
    keyed.sort((a, b) => {
      for (let i = 0; i < a.key.length; i++) {
        if (a.key[i] !== b.key[i]) return a.key[i] < b.key[i] ? -1 : 1;
      }
      return 0;
    });
    return keyed.map((k) => k.item);
  }

  function buildWaveReturnGroups(wave, entriesForSlot, { priorDoneCount = 0 } = {}) {
    const eligible = (Array.isArray(entriesForSlot) ? entriesForSlot : []).filter(
      (e) => (e?.b?.status === 'ok' || e?.b?.status === 'warn') && !e?.hasNextSameLane
    );
    if (eligible.length === 0) return [];

    const sorted = sortCompletedEntriesDeterministically(eligible, (e, i) => ({
      step: Number.isSafeInteger(e.completedStep) ? e.completedStep : null,
      ms: Number.isFinite(e.completedMs) ? e.completedMs : null,
      dur: (e.b?.durationSec !== null && e.b?.durationSec !== undefined && Number.isFinite(Number(e.b.durationSec)))
        ? Number(e.b.durationSec)
        : null,
      liveSeq: e.b?.id ? (state.branchLiveReturnSeqMap?.get(e.b.id)?.batchSeq ?? 0) : 0,
      isLast: e.isLastCompleted ? 1 : 0,
      origIdx: Number.isSafeInteger(e.origIdx) ? e.origIdx : i
    }));

    const canMergeAdjacent = (anchor, prev, cur) => {
      const anchorSeqInfo = anchor.b?.id ? state.branchLiveReturnSeqMap?.get(anchor.b.id) : null;
      const prevSeq = prev.b?.id ? (state.branchLiveReturnSeqMap?.get(prev.b.id)?.batchSeq ?? 0) : 0;
      const curSeqInfo = cur.b?.id ? state.branchLiveReturnSeqMap?.get(cur.b.id) : null;
      const anchorSeq = anchorSeqInfo?.batchSeq ?? 0;
      const curSeq = curSeqInfo?.batchSeq ?? 0;
      if (prevSeq > 0 && curSeq > 0 && prevSeq !== curSeq) return false;

      const prevNote = prev.b?.checkinNote;
      const curNote = cur.b?.checkinNote;
      if (prevNote && Number.isSafeInteger(prevNote.stepIndex)) {
        if (Number.isSafeInteger(cur.completedStep) && prevNote.stepIndex < cur.completedStep) return false;
        if (!curNote || curNote.stepIndex !== prevNote.stepIndex) return false;
      }

      const anchorStep = Number.isSafeInteger(anchor.completedStep) ? anchor.completedStep : null;
      const curStep = Number.isSafeInteger(cur.completedStep) ? cur.completedStep : null;
      const anchorMs = Number.isFinite(anchor.completedMs) ? anchor.completedMs : null;
      const curMs = Number.isFinite(cur.completedMs) ? cur.completedMs : null;
      const anchorDur = (anchor.b?.durationSec !== null && anchor.b?.durationSec !== undefined && Number.isFinite(Number(anchor.b.durationSec)))
        ? Number(anchor.b.durationSec)
        : null;
      const curDur = (cur.b?.durationSec !== null && cur.b?.durationSec !== undefined && Number.isFinite(Number(cur.b.durationSec)))
        ? Number(cur.b.durationSec)
        : null;

      if (anchorStep !== null && curStep !== null) {
        if (anchorStep === curStep) return true;
        if (anchorMs !== null && curMs !== null) {
          return Math.abs(curMs - anchorMs) <= RETURN_COALESCE_WINDOW_MS;
        }
        if (anchorDur !== null && curDur !== null) {
          return Math.abs(curDur - anchorDur) <= RETURN_COALESCE_WINDOW_MS / 1000;
        }
        if (anchorSeq > 0 && curSeq > 0 && anchorSeq === curSeq && anchorSeqInfo?.coalesced && curSeqInfo?.coalesced) {
          return true;
        }
        return false;
      }
      if (anchorMs !== null && curMs !== null) {
        return Math.abs(curMs - anchorMs) <= RETURN_COALESCE_WINDOW_MS;
      }
      if (anchorDur !== null && curDur !== null) {
        return Math.abs(curDur - anchorDur) <= RETURN_COALESCE_WINDOW_MS / 1000;
      }
      return anchorStep === null && curStep === null && anchorMs === null && curMs === null && anchorDur === null && curDur === null && prevSeq === curSeq;
    };

    const rawGroups = [];
    for (const entry of sorted) {
      const lastGroup = rawGroups[rawGroups.length - 1];
      if (lastGroup && canMergeAdjacent(lastGroup[0], lastGroup[lastGroup.length - 1], entry)) {
        lastGroup.push(entry);
      } else {
        rawGroups.push([entry]);
      }
    }

    const totalEligible = (wave?.allBranches || []).filter((b) => b?.status !== 'blocked').length;
    const totalCount = Math.max(totalEligible, (wave?.completedDisplayed || []).length, priorDoneCount + eligible.length);
    let runningDone = priorDoneCount;
    return rawGroups.map((groupEntries) => {
      const stableEntries = [...groupEntries].sort((a, b) => (a.origIdx ?? 0) - (b.origIdx ?? 0));
      const branchIds = stableEntries.map((e) => e.b.id);
      runningDone = Math.min(totalCount, runningDone + stableEntries.length);
      let checkinNote = null;
      for (let i = groupEntries.length - 1; i >= 0; i--) {
        if (groupEntries[i]?.b?.checkinNote?.brief) {
          checkinNote = groupEntries[i].b.checkinNote;
          break;
        }
      }
      return {
        id: `cp:${wave.parentNode.id}:${branchIds.join('+')}`,
        entries: stableEntries,
        branchIds,
        doneSoFar: runningDone,
        totalCount,
        remainingCount: Math.max(0, totalCount - runningDone),
        checkinNote
      };
    });
  }

  function buildTrueTimelinePlan(visibleNodes, nodeInteractions, liveActivity = null) {
    const M = Array.isArray(visibleNodes) ? visibleNodes.length : 0;
    if (M === 0) return [];

    const turnEndSlot = (pIdx) => {
      for (let j = pIdx + 1; j < M; j++) {
        const k = visibleNodes[j]?.kind;
        if (k === 'user' || k === 'dialogue_group') return j;
      }
      return M;
    };

    const getBranchEffectiveMs = (b) => {
      if (Number.isFinite(b?.completedMs)) return b.completedMs;
      if (Number.isFinite(b?.startMs) && b?.durationSec !== null && b?.durationSec !== undefined && Number.isFinite(Number(b.durationSec))) {
        return b.startMs + Number(b.durationSec) * 1000;
      }
      return null;
    };

    // Round-isolation invariant: keep all branches of a wave within [pIdx + 1, turnEnd] before the next user/dialogue_group turn.
    const resolveTargetSlot = (b, pIdx, turnEnd) => {
      const hasMidPlanner = visibleNodes.slice(pIdx + 1, turnEnd).some((vn) => vn?.kind === 'planner');
      if (b?.status === 'running') {
        return hasMidPlanner ? turnEnd : (pIdx + 1);
      }
      const baseSlot = pIdx + 1;
      if (!hasMidPlanner) return baseSlot;
      if (Number.isSafeInteger(b?.completedStepIndex)) {
        let slot = baseSlot;
        for (let j = pIdx + 1; j < turnEnd; j++) {
          const vn = visibleNodes[j];
          if (vn?.kind !== 'planner') continue;
          if (Number.isSafeInteger(vn?.stepIndex)) {
            if (b.completedStepIndex >= vn.stepIndex) {
              slot = j + 1;
            } else {
              break;
            }
          } else {
            const effMs = getBranchEffectiveMs(b);
            if (effMs !== null && Number.isFinite(vn?.timestampMs) && effMs >= vn.timestampMs) {
              slot = j + 1;
            } else {
              break;
            }
          }
        }
        return slot;
      }
      const effMs = getBranchEffectiveMs(b);
      if (effMs !== null) {
        let slot = baseSlot;
        for (let j = pIdx + 1; j < turnEnd; j++) {
          const vn = visibleNodes[j];
          if (vn?.kind !== 'planner') continue;
          if (Number.isFinite(vn?.timestampMs) && effMs >= vn.timestampMs) {
            slot = j + 1;
          } else {
            break;
          }
        }
        return slot;
      }
      return baseSlot;
    };

    const waveBySlot = new Map();
    const wavesEndingAtSlot = new Map();
    const gapBuckets = Array.from({ length: M + 1 }, () => []);
    let lastRunningWaveParentId = '';

    for (let i = 0; i < M; i++) {
      const n = visibleNodes[i];
      if (n?.kind !== 'planner') continue;
      const bInteractMap = nodeInteractions.get(n.id) || null;
      const branches = (n.branches || []).filter((b) => branchMatches(b, bInteractMap?.get(b) || null));
      if (branches.length === 0) continue;

      const tEnd = turnEndSlot(i);
      const collapsedVisibleCount = (state.defaultFoldConcurrent && branches.length >= 2)
        ? 1
        : (branches.length > 4 ? 4 : branches.length);
      const canFold = collapsedVisibleCount < branches.length;
      const isBundleExpanded = state.expandedBundles.has(n.id);
      const hiddenCount = canFold && !isBundleExpanded ? branches.length - collapsedVisibleCount : 0;

      const allEntries = branches.map((b, origIdx) => ({
        b,
        origIdx,
        isRunning: b?.status === 'running' ? 1 : 0,
        completedStep: Number.isSafeInteger(b?.completedStepIndex) ? b.completedStepIndex : null,
        completedMs: getBranchEffectiveMs(b),
        targetSlot: resolveTargetSlot(b, i, tEnd),
        laneIdx: 0,
        hasNextSameLane: false,
        laneReleased: false,
        isLastCompleted: false
      }));

      const compareWaveRenderOrder = (a, c) => {
        const slotA = Math.max(i + 1, Math.min(M, a.targetSlot));
        const slotC = Math.max(i + 1, Math.min(M, c.targetSlot));
        if (slotA !== slotC) return slotA - slotC;
        return a.origIdx - c.origIdx;
      };

      let displayedEntries;
      if (canFold && !isBundleExpanded) {
        const picked = [...allEntries].sort(compareWaveRenderOrder).slice(0, collapsedVisibleCount);
        picked.sort((a, c) => a.origIdx - c.origIdx);
        displayedEntries = picked;
      } else {
        displayedEntries = allEntries;
      }

      const completedDisplayed = displayedEntries.filter((e) => e.b.status === 'ok' || e.b.status === 'warn');
      const hasCompletedReturn = completedDisplayed.length > 0;
      const hasRunningInWave = allEntries.some((e) => e.b.status === 'running');
      if (hasRunningInWave) lastRunningWaveParentId = n.id;
      const nonHandoffSubagents = displayedEntries.filter((e) => {
        if (e.b.lane !== 'subagent') return false;
        if (isHandoffBranch(e.b.modeTag, e.b.providerLabel)) {
          return false;
        }
        return parseModelIdentity(e.b.providerLabel, e.b.lane, e.b.modeTag).brandKey === 'subagent';
      });
      const waveSubagentAccent = nonHandoffSubagents.length >= 2;
      const hasRealText = n.hasRealText !== undefined
        ? Boolean(n.hasRealText)
        : Boolean(String(n.conclusion || '').trim() && !/^调度了\s*\d+\s*路并发协作$/.test(String(n.conclusion || '').trim()));

      const sortedForWave = [...displayedEntries].sort(compareWaveRenderOrder);
      const lastDisplayedEntry = sortedForWave[sortedForWave.length - 1] || null;
      const completedSorted = sortedForWave.filter((e) => e.b.status === 'ok' || e.b.status === 'warn');
      const lastCompletedEntry = completedSorted[completedSorted.length - 1] || null;
      if (lastCompletedEntry) lastCompletedEntry.isLastCompleted = true;

      const wave = {
        parentNode: n,
        parentSlotIdx: i,
        turnEnd: tEnd,
        bInteractMap,
        allBranches: branches,
        displayedEntries,
        completedDisplayed,
        hasCompletedReturn,
        hasRunningInWave,
        hasRealText,
        canFold,
        isBundleExpanded,
        hiddenCount,
        bundleLaneIdx: 3,
        bundleLaneReleased: false,
        waveSubagentAccent,
        lastDisplayedEntry,
        lastCompletedEntry,
        priorDoneCount: 0,
        bundleEmitted: false,
        mergeEmitted: false,
        turnLanesReleased: false
      };

      waveBySlot.set(i, wave);
      if (!wavesEndingAtSlot.has(tEnd)) wavesEndingAtSlot.set(tEnd, []);
      wavesEndingAtSlot.get(tEnd).push(wave);
      for (const entry of displayedEntries) {
        entry.wave = wave;
        const slot = Math.max(i + 1, Math.min(M, entry.targetSlot));
        gapBuckets[slot].push(entry);
      }
    }

    // 4 solid color lanes (0..3) + 1 dedicated outer dashed bundle lane (4)
    const laneRefCount = [0, 0, 0, 0, 0];
    const allocLane = () => {
      for (let l = 0; l < 4; l++) {
        if (laneRefCount[l] === 0) {
          laneRefCount[l]++;
          return l;
        }
      }
      laneRefCount[3]++;
      return 3;
    };
    const allocBundleLane = () => {
      for (let l = 0; l < 5; l++) {
        if (laneRefCount[l] === 0) {
          laneRefCount[l]++;
          return l;
        }
      }
      laneRefCount[4]++;
      return 4;
    };
    const releaseLane = (l) => {
      if (l >= 0 && l < 5 && laneRefCount[l] > 0) {
        laneRefCount[l]--;
      }
    };
    const releaseEntryLane = (entry) => {
      if (!entry || entry.laneReleased) return;
      entry.laneReleased = true;
      releaseLane(entry.laneIdx);
    };
    const getMaxOccupiedLane = (extraLanes = []) => {
      let maxL = -1;
      for (let l = 0; l < 5; l++) {
        if (laneRefCount[l] > 0 && l > maxL) maxL = l;
      }
      for (const el of extraLanes) {
        if (Number.isFinite(el) && el > maxL) maxL = Math.min(4, Math.max(-1, el));
      }
      return maxL;
    };

    const compareGapEvents = (a, c) => {
      if (a.wave.parentSlotIdx !== c.wave.parentSlotIdx) {
        return a.wave.parentSlotIdx - c.wave.parentSlotIdx;
      }
      return a.origIdx - c.origIdx;
    };

    let suppressPartialThinking = false;
    const isLivePartialThinkingActive = Boolean(
      state.dataMode === 'live' &&
      liveActivity?.active === true &&
      liveActivity?.phase === 'integrating_partial' &&
      !state.searchQuery &&
      state.laneFilter === 'all'
    );

    const plan = [];
    for (let i = 0; i < M; i++) {
      const n = visibleNodes[i];
      const wave = waveBySlot.get(i);
      if (!wave) {
        plan.push({
          type: 'main',
          node: n,
          isPrework: false,
          maxLane: getMaxOccupiedLane()
        });
      } else {
        if (wave.hasRealText) {
          plan.push({
            type: 'main',
            node: n,
            isPrework: true,
            maxLane: getMaxOccupiedLane()
          });
        }
        // Assign fixed lanes strictly in dispatch order (origIdx)
        for (const entry of wave.displayedEntries) {
          entry.laneIdx = allocLane();
        }
        const laneSeen = new Map();
        for (let dIdx = 0; dIdx < wave.displayedEntries.length; dIdx++) {
          const curEntry = wave.displayedEntries[dIdx];
          if (laneSeen.has(curEntry.laneIdx)) {
            laneSeen.get(curEntry.laneIdx).hasNextSameLane = true;
          }
          laneSeen.set(curEntry.laneIdx, curEntry);
        }
        if (wave.hiddenCount > 0) {
          wave.bundleLaneIdx = allocBundleLane();
        } else {
          wave.bundleLaneIdx = Math.min(3, Math.max(0, wave.displayedEntries.length - 1));
        }
        plan.push({
          type: 'fork',
          node: n,
          wave,
          maxLane: getMaxOccupiedLane()
        });
      }

      const slotIdx = i + 1;
      const events = gapBuckets[slotIdx];
      if (events && events.length > 0) {
        events.sort(compareGapEvents);
        const byWave = new Map();
        for (const entry of events) {
          const w = entry.wave;
          if (!byWave.has(w)) byWave.set(w, []);
          byWave.get(w).push(entry);
        }

        for (const [w, waveEvents] of byWave.entries()) {
          let emittedBundleThisSlot = false;
          let waveContainsLastDisplayed = false;
          for (const entry of waveEvents) {
            const isLastCompletedInWave = Boolean(w.lastCompletedEntry && entry === w.lastCompletedEntry);
            const isLastDisplayedInWave = Boolean(w.lastDisplayedEntry && entry === w.lastDisplayedEntry);
            if (isLastDisplayedInWave) waveContainsLastDisplayed = true;
            const rowMaxLane = getMaxOccupiedLane([entry.laneIdx]);
            plan.push({
              type: 'branch',
              branch: entry.b,
              parentNode: w.parentNode,
              wave: w,
              laneIdx: entry.laneIdx,
              maxLane: rowMaxLane,
              isLastCompletedInWave
            });
            if (entry.b.status === 'blocked' || entry.hasNextSameLane) {
              releaseEntryLane(entry);
              if (entry.hasNextSameLane && (entry.b.status === 'ok' || entry.b.status === 'warn')) {
                w.priorDoneCount++;
              }
            }

            if (w.canFold && !w.bundleEmitted && isLastDisplayedInWave) {
              w.bundleEmitted = true;
              emittedBundleThisSlot = true;
              const bMaxLane = getMaxOccupiedLane([w.bundleLaneIdx]);
              plan.push({
                type: 'bundle',
                parentNode: w.parentNode,
                wave: w,
                laneIdx: w.bundleLaneIdx,
                hiddenCount: w.hiddenCount,
                isBundleExpanded: w.isBundleExpanded,
                maxLane: bMaxLane
              });
            }
          }

          const nextNodeAtSlot = slotIdx < M ? visibleNodes[slotIdx] : null;
          const followedByMidPlanner = Boolean(slotIdx < w.turnEnd && nextNodeAtSlot?.kind === 'planner');
          const groups = buildWaveReturnGroups(w, waveEvents, { priorDoneCount: w.priorDoneCount });
          const releaseGroupLanes = (group) => {
            for (const ge of group.entries) {
              releaseEntryLane(ge);
            }
          };
          const releaseBundleLaneIfNeeded = () => {
            if (w.hiddenCount > 0 && !w.bundleLaneReleased && w.bundleEmitted) {
              releaseLane(w.bundleLaneIdx);
              w.bundleLaneReleased = true;
            }
          };

          if (!w.hasRunningInWave && w.hasCompletedReturn && waveContainsLastDisplayed && !w.mergeEmitted) {
            for (let gIdx = 0; gIdx < groups.length; gIdx++) {
              const g = groups[gIdx];
              const gLanes = g.entries.map((e) => e.laneIdx);
              if (gIdx < groups.length - 1) {
                const cpMaxLane = getMaxOccupiedLane(gLanes);
                plan.push({
                  type: 'wave_checkpoint',
                  id: g.id,
                  parentNode: w.parentNode,
                  wave: w,
                  group: g,
                  isWaiting: false,
                  label: `已收回 ${g.doneSoFar}/${g.totalCount} 路`,
                  checkinBrief: g.checkinNote?.brief || '',
                  mergeBandExtraPx: 0,
                  maxLane: cpMaxLane
                });
                releaseGroupLanes(g);
              } else {
                w.mergeEmitted = true;
                const mergeExtras = [...gLanes];
                if (emittedBundleThisSlot && w.hiddenCount > 0) {
                  mergeExtras.push(w.bundleLaneIdx);
                }
                plan.push({
                  type: 'merge',
                  parentNode: w.parentNode,
                  wave: w,
                  maxLane: getMaxOccupiedLane(mergeExtras),
                  mergeCount: g.entries.length,
                  mergeBandExtraPx: 0,
                  finalBranchIds: g.branchIds,
                  hideFollowUp: false
                });
                releaseGroupLanes(g);
                releaseBundleLaneIfNeeded();
              }
            }
            if (!w.mergeEmitted) {
              w.mergeEmitted = true;
              const mergeExtras = emittedBundleThisSlot && w.hiddenCount > 0 ? [w.bundleLaneIdx] : [];
              plan.push({
                type: 'merge',
                parentNode: w.parentNode,
                wave: w,
                maxLane: getMaxOccupiedLane(mergeExtras),
                mergeCount: 0,
                mergeBandExtraPx: 0,
                finalBranchIds: [],
                hideFollowUp: false
              });
              releaseBundleLaneIfNeeded();
            }
          } else if (followedByMidPlanner) {
            for (let gIdx = 0; gIdx < groups.length; gIdx++) {
              const g = groups[gIdx];
              const gLanes = g.entries.map((e) => e.laneIdx);
              if (gIdx < groups.length - 1) {
                const cpMaxLane = getMaxOccupiedLane(gLanes);
                plan.push({
                  type: 'wave_checkpoint',
                  id: g.id,
                  parentNode: w.parentNode,
                  wave: w,
                  group: g,
                  isWaiting: false,
                  label: `已收回 ${g.doneSoFar}/${g.totalCount} 路`,
                  checkinBrief: g.checkinNote?.brief || '',
                  mergeBandExtraPx: 0,
                  maxLane: cpMaxLane
                });
              }
              releaseGroupLanes(g);
            }
            if (emittedBundleThisSlot && w.hasRunningInWave) {
              releaseBundleLaneIfNeeded();
            }
          } else {
            const isActiveWave = Boolean(w.hasRunningInWave && w.parentNode.id === lastRunningWaveParentId);
            for (let gIdx = 0; gIdx < groups.length; gIdx++) {
              const g = groups[gIdx];
              const gLanes = g.entries.map((e) => e.laneIdx);
              const isWaiting = Boolean(
                isLivePartialThinkingActive &&
                isActiveWave &&
                gIdx === groups.length - 1
              );
              if (isWaiting) {
                suppressPartialThinking = true;
              }
              const rawWaitingLabel = String(liveActivity?.label || '').replace(/(?:…|\.{2,})+\s*$/, '').trim();
              const label = isWaiting
                ? (rawWaitingLabel || `已收回 ${g.doneSoFar}/${g.totalCount} 路，正在等待其余 ${g.remainingCount} 路`)
                : `已收回 ${g.doneSoFar}/${g.totalCount} 路`;
              const cpMaxLane = getMaxOccupiedLane(gLanes);
              plan.push({
                type: 'wave_checkpoint',
                id: g.id,
                parentNode: w.parentNode,
                wave: w,
                group: g,
                isWaiting,
                label,
                checkinBrief: g.checkinNote?.brief || '',
                mergeBandExtraPx: 0,
                maxLane: cpMaxLane
              });
              releaseGroupLanes(g);
            }
            if (emittedBundleThisSlot) {
              releaseBundleLaneIfNeeded();
            }
          }

          let doneInThisSlot = 0;
          for (const ge of groups) doneInThisSlot += ge.entries.length;
          w.priorDoneCount += doneInThisSlot;
        }
      }

      const endingWaves = wavesEndingAtSlot.get(slotIdx);
      if (endingWaves && endingWaves.length > 0) {
        for (const ew of endingWaves) {
          if (ew.turnLanesReleased) continue;
          ew.turnLanesReleased = true;
          for (const entry of ew.displayedEntries) {
            releaseEntryLane(entry);
          }
          if (ew.hiddenCount > 0 && !ew.bundleLaneReleased) {
            releaseLane(ew.bundleLaneIdx);
            ew.bundleLaneReleased = true;
          }
        }
      }
    }

    // Deduplicate followUp label when the next non-merge/non-noise row is already a planner response
    for (let i = 0; i < plan.length; i++) {
      if (plan[i].type !== 'merge') continue;
      let nextNonMerge = null;
      for (let j = i + 1; j < plan.length; j++) {
        if (plan[j].type === 'merge') continue;
        if (plan[j].type === 'main' && plan[j].node?.kind === 'noise_group') continue;
        nextNonMerge = plan[j];
        break;
      }
      if (nextNonMerge && nextNonMerge.type === 'main' && nextNonMerge.node?.kind === 'planner') {
        plan[i].hideFollowUp = true;
      }
    }

    if (
      state.dataMode === 'live' &&
      liveActivity?.active === true &&
      !suppressPartialThinking &&
      !state.searchQuery &&
      state.laneFilter === 'all'
    ) {
      let fallbackThinkAnchor = 'start';
      for (let ti = M - 1; ti >= 0; ti--) {
        if (visibleNodes[ti]?.kind !== 'noise_group' && visibleNodes[ti]?.id) {
          fallbackThinkAnchor = visibleNodes[ti].id;
          break;
        }
      }
      const thinkTurnKey = String(liveActivity?.turnKey || fallbackThinkAnchor);
      plan.push({
        type: 'thinking',
        id: '__live_thinking__',
        turnKey: thinkTurnKey,
        liveActivity,
        maxLane: getMaxOccupiedLane()
      });
    }

    return plan;
  }

  // ═══ §6 卡片模板、折叠组与悬浮气泡引擎 ═══
  function inspectTimelineCheckpoints(timeline) {
    const allNodes = Array.isArray(timeline?.nodes) ? timeline.nodes : [];
    if (allNodes.length === 0) {
      return { checkpoints: [], waitingCheckpointId: '', suppressPartialThinking: false };
    }
    const plan = buildTrueTimelinePlan(allNodes, new Map(), timeline?.liveActivity || null);
    const checkpoints = [];
    let waitingCheckpointId = '';
    let hasBottomThinking = false;
    for (const item of plan) {
      if (item.type === 'wave_checkpoint') {
        checkpoints.push({
          id: item.id,
          parentId: item.parentNode?.id || '',
          branchIds: item.group?.branchIds || [],
          isWaiting: Boolean(item.isWaiting),
          group: item.group
        });
        if (item.isWaiting) waitingCheckpointId = item.id;
      } else if (item.type === 'thinking') {
        hasBottomThinking = true;
      }
    }
    const suppressPartialThinking = Boolean(
      state.dataMode === 'live' &&
      timeline?.liveActivity?.active === true &&
      timeline?.liveActivity?.phase === 'integrating_partial' &&
      !state.searchQuery &&
      state.laneFilter === 'all' &&
      !hasBottomThinking &&
      Boolean(waitingCheckpointId)
    );
    return { checkpoints, waitingCheckpointId, suppressPartialThinking };
  }

  function isPlannerDispatchWaitingOnly(plan, itemIdx, timeline) {
    if (state.dataMode !== 'live') return false;
    const liveAct = timeline?.liveActivity;
    if (liveAct?.active) return false;
    if (liveAct && liveAct.isHostRunning === false) return false;
    const item = plan[itemIdx];
    const n = item?.type === 'main' ? item.node : (item?.type === 'fork' ? item.node : null);
    if (!n || n.kind !== 'planner') return false;
    const branches = Array.isArray(n.branches) ? n.branches : [];
    if (!branches.some((b) => b?.status === 'running')) return false;
    if (branches.some((b) => b?.status === 'ok' || b?.status === 'warn')) return false;
    for (let j = itemIdx + 1; j < plan.length; j++) {
      const after = plan[j];
      if (!after) continue;
      if (after.type === 'branch' || after.type === 'bundle') continue;
      if (after.type === 'fork' && after.node === n) continue;
      return false;
    }
    return true;
  }

  function pickWaveTailFollowUp(wave, completedBranches, praiseText = '') {
    const list = Array.isArray(completedBranches) ? completedBranches : [];
    if (list.length === 0) return '';
    const frontier = [];
    let maxStep = -Infinity;
    for (const b of list) {
      if (Number.isSafeInteger(b?.completedStepIndex) && b.completedStepIndex > maxStep) {
        maxStep = b.completedStepIndex;
      }
    }
    if (Number.isFinite(maxStep)) {
      for (const b of list) {
        if (b?.completedStepIndex === maxStep) frontier.push(b);
      }
    } else {
      let maxMs = -Infinity;
      for (const b of list) {
        if (Number.isFinite(b?.completedMs) && b.completedMs > maxMs) {
          maxMs = b.completedMs;
        }
      }
      if (Number.isFinite(maxMs)) {
        for (const b of list) {
          if (Number.isFinite(b?.completedMs) && maxMs - b.completedMs <= 2000) {
            frontier.push(b);
          }
        }
      }
    }
    if (frontier.length === 0 && wave?.lastCompletedEntry?.b) {
      frontier.push(wave.lastCompletedEntry.b);
    }
    const candidates = frontier.length > 0 ? frontier : list.slice(-1);
    const isAllSettled = !wave?.hasRunningInWave;
    for (const b of candidates) {
      const text = String(b?.followUpSummary || '').trim();
      if (!text) continue;
      if (praiseText && isDuplicateOrContainedText(text, praiseText)) continue;
      if (isAllSettled) {
        const ratioM = text.match(/(\d+)\s*\/\s*(\d+)/);
        const hasPartialRatio = Boolean(
          ratioM &&
          Number(ratioM[1]) > 0 &&
          Number(ratioM[1]) < Number(ratioM[2]) &&
          /(?:归队|返回|回传|完成|回收)/.test(text)
        );
        if (hasPartialRatio || /等待(?:其余|剩余|最后)|还在(?:执行|运行)/.test(text)) {
          continue;
        }
      }
      return text;
    }
    return '';
  }

  function renderBranchItemHtml(b, parentNode, interaction = { dispatch: '', ack: '', deliver: '', praise: '' }, layoutMeta = {}) {
    const bIdent = parseModelIdentity(b.providerLabel, b.lane, b.modeTag);
    const laneIdx = Number.isFinite(Number(layoutMeta.laneIdx)) ? Math.max(0, Math.min(3, Number(layoutMeta.laneIdx))) : 0;
    const maxLane = Number.isFinite(Number(layoutMeta.maxLane)) ? Number(layoutMeta.maxLane) : laneIdx;
    const isCompactDrawer = layoutMeta.isCompactDrawer !== undefined ? Boolean(layoutMeta.isCompactDrawer) : isDrawerMode();
    const isSubagentAccent = Boolean(
      layoutMeta.waveSubagentAccent &&
      b.lane === 'subagent' &&
      bIdent.brandKey === 'subagent' &&
      bIdent.brandLabel !== '跨窗接力'
    );
    if (isSubagentAccent) {
      bIdent.colorVar = `var(--subagent-lane-${laneIdx % 4})`;
    }
    const bOpen = state.expandedRows.has(b.id);
    const isNewBranch = state.pendingNewBranchIds.has(b.id);
    const renderClockMs = Number.isFinite(Number(layoutMeta.renderNow)) ? Number(layoutMeta.renderNow) : nowMs();
    const reducedMotion = prefersReducedMotion();
    const activeAnim = reducedMotion ? null : getActiveBranchAnim(b.id, renderClockMs);
    const isImmediateMergeReveal = Boolean(activeAnim && activeAnim.type === 'merge-return');
    const hasFrozenSnap = Boolean(
      !isImmediateMergeReveal &&
      activeAnim &&
      activeAnim.prevBranchSnap &&
      Number.isFinite(activeAnim.revealAtOffsetMs) &&
      activeAnim.elapsed < activeAnim.revealAtOffsetMs
    );
    const shouldRevealMergeResult = Boolean(
      isImmediateMergeReveal ||
      (activeAnim &&
        activeAnim.prevBranchSnap &&
        Number.isFinite(activeAnim.revealAtOffsetMs) &&
        activeAnim.elapsed >= activeAnim.revealAtOffsetMs)
    );
    const displayBranch = hasFrozenSnap ? { ...b, ...activeAnim.prevBranchSnap } : b;
    const isBlocked = displayBranch.status === 'blocked';
    const isCardRunning = displayBranch.status === 'running';
    const isPendingMergeReturn = Boolean(
      !reducedMotion &&
      !isBlocked &&
      activeAnim?.type === 'merge-return' &&
      activeAnim.elapsed < 0
    );
    const isAvatarRunning = b.status === 'running' || isPendingMergeReturn;
    const mergeRetractStartAt = activeAnim?.type === 'merge-return'
      ? getChoreoStartAt(activeAnim)
      : NaN;
    const rawRetractElapsedMs = Number.isFinite(mergeRetractStartAt)
      ? Math.round(renderClockMs - mergeRetractStartAt)
      : -1;
    const isRingRetracting = Boolean(
      !reducedMotion &&
      !isBlocked &&
      !isAvatarRunning &&
      activeAnim?.type === 'merge-return' &&
      rawRetractElapsedMs >= 0 &&
      rawRetractElapsedMs < CHOREO_TIMING.ringRetractDurMs
    );
    const retractElapsedMs = isRingRetracting ? rawRetractElapsedMs : 0;
    const shouldAnimateHtmlEntry = Boolean(
      activeAnim &&
      (activeAnim.type === 'dispatch-run' ||
        activeAnim.type === 'fast-roundtrip' ||
        (activeAnim.type === 'dispatch-blocked' && activeAnim.prevStatus === 'absent'))
    );
    const entryAnimCls = shouldAnimateHtmlEntry
      ? `is-flow-${activeAnim.type}`
      : (shouldRevealMergeResult
        ? 'is-merge-result-reveal'
        : (isNewBranch && !activeAnim ? 'is-newly-added' : ''));
    const choreoBatchAttr = (activeAnim && (shouldAnimateHtmlEntry || hasFrozenSnap || shouldRevealMergeResult || isRingRetracting) && activeAnim.batchId)
      ? ` data-choreo-batch="${esc(activeAnim.batchId)}" data-choreo-type="branch" data-choreo-id="${esc(b.id)}"`
      : '';
    const revealOffsetStyle = isImmediateMergeReveal
      ? `--reveal-offset:0ms;--reveal-elapsed:${Math.max(0, Math.round(renderClockMs - activeAnim.startedAt))}ms;`
      : (shouldRevealMergeResult
        ? `--reveal-offset:${Math.round(activeAnim.revealAtOffsetMs)}ms;--reveal-elapsed:${Math.round(activeAnim.elapsed)}ms;`
        : '');
    const lockedTimingStyle = activeAnim
      ? [
          Number.isFinite(activeAnim.avatarOffsetMs) ? `--avatar-offset:${Math.round(activeAnim.avatarOffsetMs)}ms;` : '',
          Number.isFinite(activeAnim.deliverAvatarOffsetMs) ? `--deliver-avatar-offset:${Math.round(activeAnim.deliverAvatarOffsetMs)}ms;` : '',
          Number.isFinite(activeAnim.cardOffsetMs) ? `--card-offset:${Math.round(activeAnim.cardOffsetMs)}ms;` : ''
        ].join('')
      : '';
    const retractStyle = isRingRetracting
      ? `--retract-elapsed:${retractElapsedMs}ms;`
      : '';
    const flowElapsedStyle = (shouldAnimateHtmlEntry || shouldRevealMergeResult || isRingRetracting)
      ? `${revealOffsetStyle}${lockedTimingStyle}${retractStyle}--flow-elapsed:${Math.round(activeAnim.elapsed)}ms;`
      : '';
    let ringDelayStyle = '';
    if (isAvatarRunning && !isBlocked && !reducedMotion) {
      const delayStr = computePhaseDelayStr(state.branchPulseAnchors.get(b.id), CHOREO_TIMING.ringSpinDurMs, 0, renderClockMs, b.id);
      ringDelayStyle = `--ag-ring-delay:${delayStr};`;
    }
    const summaryText = extractBranchSummary(displayBranch, bOpen);
    const rawIntent = String(displayBranch.intentSummary || '').trim();
    const isSummaryPlaceholder =
      !summaryText ||
      summaryText === '(无摘要)' ||
      /^\((?:正在后台执行|已发送追问|已提交异步)/.test(summaryText);
    const effectiveSummary = (isSummaryPlaceholder && rawIntent) ? rawIntent : summaryText;
    const showIntent = Boolean(rawIntent) && !isTextCoveredBy(rawIntent, effectiveSummary);
    const tierTagCls = bIdent.tierLevel === 'flagship'
      ? 'is-flagship'
      : bIdent.tierLevel === 'specialty'
      ? 'is-specialty'
      : '';
    const subTagCls = [tierTagCls, bIdent.isSubagentRolePrimary ? 'is-subagent-meta' : ''].filter(Boolean).join(' ');
    const durStr = formatDurationShort(displayBranch.durationSec);
    const startClock = shortClock(displayBranch.startTimestamp || parentNode.timestamp);
    const endClock = displayBranch.completedTimestamp ? shortClock(displayBranch.completedTimestamp) : '';
    const clockRange = endClock && endClock !== startClock
      ? `${startClock}→${endClock}`
      : (isCardRunning && startClock ? `${startClock}→…` : startClock);
    const singleClock = endClock || startClock;
    const stateCls = isBlocked ? 'is-blocked' : isCardRunning ? 'is-running' : '';
    const toneCls = state.interactionTone ? 'is-warm' : 'is-calm';
    const dispatchHtml = showIntent
      ? `<div class="branch-intent"><span class="branch-kv-tag">交办</span><span>${esc(rawIntent)}</span></div>`
      : '';
    const targetConvId = (displayBranch.targetConvId && VALID_CONV_ID_RE.test(String(displayBranch.targetConvId)))
      ? String(displayBranch.targetConvId)
      : '';
    const targetTitle = String(displayBranch.targetTitle || '').trim();
    const isLiveFallbackLink = state.dataMode === 'live' && !canHostOpenConversation();
    const openBtnLabel = isLiveFallbackLink ? '🔗 复制对话链接' : '↗ 打开对话';
    const openBtnTitle = state.dataMode === 'mock'
      ? '示例模式：在时间线内切换至该下游示例对话'
      : (isLiveFallbackLink
        ? '当前宿主未开放侧栏直跳，点击复制 conversation:// 链接'
        : `直接切去打开对话${targetTitle ? `「${targetTitle}」` : ''}`);
    const jumpBarHtml = targetConvId ? `
      <div class="branch-jump-bar">
        <button type="button" class="jump-pill is-primary" data-open-conv="${esc(targetConvId)}" data-open-title="${esc(targetTitle)}" title="${esc(openBtnTitle)}">
          ${openBtnLabel}
        </button>
        <button type="button" class="jump-pill" data-switch-timeline="${esc(targetConvId)}" data-open-title="${esc(targetTitle)}" title="在当前时间线面板内切换查看该对话过程">
          ⏱ 看时间线
        </button>
        ${targetTitle ? `<span class="jump-target-name" title="${esc(targetTitle)}">${esc(targetTitle)}</span>` : ''}
      </div>
    ` : '';

    const nestedList = Array.isArray(displayBranch.nestedExternal) ? displayBranch.nestedExternal : [];
    let nestedBarHtml = '';
    if (nestedList.length > 0) {
      const chipItems = [];
      if (nestedList.length <= 3) {
        for (const ne of nestedList) {
          const hasCost = ne.costText && !/零外部费用|未匹配账本/.test(ne.costText);
          chipItems.push(`${ne.providerLabel || ne.laneLabel}${hasCost ? ` · ${ne.costText}` : ''}`);
        }
      } else {
        const grouped = new Map();
        for (const ne of nestedList) {
          const key = ne.providerLabel || ne.laneLabel || '外调';
          grouped.set(key, (grouped.get(key) || 0) + 1);
        }
        for (const [label, cnt] of grouped.entries()) {
          chipItems.push(`${label} ×${cnt}`);
        }
      }
      nestedBarHtml = `
        <div class="branch-nested-bar">
          <span class="branch-kv-tag is-nested">内部外调</span>
          ${chipItems.map((txt) => `<span class="nested-chip mono">${esc(txt)}</span>`).join('')}
        </div>
      `;
    }

    const drawerHtml = bOpen ? `
      <div class="inline-drawer" data-drawer="true">
        <div class="drawer-section">
          <span class="drawer-label">交办意图与完整派发指令</span>
          <div class="drawer-content">${esc(displayBranch.instruction || '(无指令记录)')}</div>
        </div>
        <div class="drawer-section">
          <span class="drawer-label">真实返回结论 / 裁决 / 状态</span>
          <div class="drawer-content">${esc(displayBranch.result || '(无返回正文)')}</div>
        </div>
        ${displayBranch.checkinNote && (displayBranch.checkinNote.text || displayBranch.checkinNote.brief) ? `
          <div class="drawer-section">
            <span class="drawer-label">主控静默确认${displayBranch.checkinNote.timestamp ? ` · <span class="mono">${esc(shortClock(displayBranch.checkinNote.timestamp))}</span>` : ''}</span>
            <div class="drawer-content">${esc(displayBranch.checkinNote.text || displayBranch.checkinNote.brief || '')}</div>
          </div>
        ` : ''}
        ${displayBranch.followUpSummary ? `
          <div class="drawer-section">
            <span class="drawer-label">主控后续处置</span>
            <div class="drawer-content">${esc(displayBranch.followUpDetail || displayBranch.followUpSummary)}</div>
          </div>
        ` : ''}
        ${nestedList.length > 0 ? `
          <div class="drawer-section">
            <span class="drawer-label">子代理内部外调明细（${nestedList.length} 次）</span>
            <div class="drawer-content">${esc(nestedList.map((ne, idx) => `${idx + 1}. ${ne.providerLabel} [${ne.modeTag}] · ${ne.statusLabel}${ne.durationSec !== null && ne.durationSec !== undefined ? ` · ${formatDurationShort(ne.durationSec)}` : ''}${ne.costText ? ` · ${ne.costText}` : ''}${ne.tokensText ? ` (${ne.tokensText})` : ''}`).join('\n'))}</div>
          </div>
        ` : ''}
        <div class="drawer-meta-row">
          <span class="mono">${esc([displayBranch.modeTag, displayBranch.tokensText, durStr, displayBranch.costText].filter(Boolean).join(' · '))}</span>
          ${displayBranch.artifactPath ? `
            <button type="button" class="artifact-chip mono" data-copy-path="${esc(displayBranch.artifactPath)}" title="点击复制路径">
              📄 ${esc(displayBranch.artifactPath)}
            </button>
          ` : ''}
        </div>
      </div>
    ` : '';

    const branchX = DRAWER_LANE_X[laneIdx];
    const drawerGutter = getDrawerGutterWidth(maxLane);
    const wideRailW = WIDE_RAIL_WIDTHS[Math.max(0, Math.min(WIDE_RAIL_WIDTHS.length - 1, maxLane))];
    const narrowRailW = NARROW_RAIL_WIDTHS[Math.max(0, Math.min(NARROW_RAIL_WIDTHS.length - 1, maxLane))];
    const narrowGutterW = getNarrowGutterWidth(maxLane);

    if (isCompactDrawer) {
      const dedupedSub = buildDedupedSubtitle(bIdent);
      const avatarTrackHtml = isBlocked
        ? '<div class="branch-rail-track"><span class="branch-blocked-anchor" aria-hidden="true"></span></div>'
        : `<div class="branch-rail-track">${renderAvatarHtml(bIdent, isAvatarRunning ? 'running' : (b.status || 'ok'), { roleCls: 'branch-node-avatar', hasLaneRing: isSubagentAccent, ringRetracting: isRingRetracting })}</div>`;
      return `
        <div class="tl-row tl-branch-row branch-item ${stateCls} ${bOpen ? 'is-open' : ''} ${entryAnimCls}"
             data-row-type="branch"
             data-hl-group="external"
             data-parent-id="${esc(parentNode.id)}"
             data-branch-id="${esc(b.id)}"
             data-status="${esc(b.status)}"
             data-color="${esc(bIdent.colorVar)}"
             data-lane="${esc(b.lane)}"
             data-lane-index="${laneIdx}"
             data-max-lane="${maxLane}"
             data-last-completed="${layoutMeta.isLastCompletedInWave ? '1' : '0'}"${choreoBatchAttr}
             style="--lane-index:${laneIdx};--branch-x:${branchX}px;--row-gutter-w:${drawerGutter}px;--narrow-gutter-w:${narrowGutterW}px;${flowElapsedStyle}${ringDelayStyle}">
          <div class="tl-branch-head">
            <div class="branch-subrow branch-work-row">
              <div class="branch-avatar-col tl-gutter">
                ${avatarTrackHtml}
              </div>
              <div class="wing-card branch-card tl-content ${stateCls} ${bOpen ? 'is-open' : ''}"
                   data-action="toggle-row"
                   data-row-id="${esc(b.id)}">
                <div class="card-head">
                  <div class="card-head-left">
                    <span class="brand-strong">${esc(bIdent.brandLabel)}</span>
                    ${dedupedSub ? `<span class="submodel-tag ${subTagCls}" style="--brand-color:${bIdent.colorVar}">${esc(dedupedSub)}</span>` : ''}
                  </div>
                  <div class="card-head-right">
                    <span class="row-time mono">${esc(singleClock)}</span>
                  </div>
                </div>
                <div class="card-summary">${esc(effectiveSummary)}</div>
                ${jumpBarHtml}
                ${nestedBarHtml}
                <div class="card-foot">
                  <div class="row-foot-left">
                    ${statusPhraseHtml(displayBranch, { compactDrawer: true, durStr })}
                  </div>
                  <span class="detail-trigger">${bOpen ? '▲ 收起' : '↳ 详情'}</span>
                </div>
                ${drawerHtml}
              </div>
            </div>
          </div>
        </div>
      `;
    }

    const ackRowHtml = !isBlocked ? `
      <div class="branch-subrow branch-ack-row">
        <div class="branch-avatar-col">
          <div class="branch-rail-track">
            ${renderAvatarHtml(bIdent, isAvatarRunning ? 'running' : 'ok', { roleCls: 'branch-ack-avatar', hasLaneRing: isSubagentAccent, ringRetracting: isRingRetracting })}
          </div>
        </div>
        <div class="branch-speech-right">
          ${interaction.ack ? `
            <div class="speech-bubble is-ack ${toneCls} ${isCardRunning ? 'is-running' : ''}" data-brand="${esc(bIdent.brandKey)}" style="--bubble-brand:${bIdent.colorVar}">
              <span class="speech-connector" aria-hidden="true"></span>
              <span class="speech-text">${esc(formatSpeechBubbleText(interaction.ack, state.interactionTone))}</span>
            </div>
          ` : ''}
        </div>
      </div>
    ` : '';

    const workCardHtml = `
      <div class="branch-subrow branch-work-row">
        <div class="branch-avatar-col branch-work-spacer">
          ${isBlocked ? '<div class="branch-rail-track"><span class="branch-blocked-anchor" aria-hidden="true"></span></div>' : ''}
        </div>
        <div class="wing-card branch-card ${stateCls} ${bOpen ? 'is-open' : ''}"
             data-action="toggle-row"
             data-row-id="${esc(b.id)}">
          <div class="card-head">
            <div class="card-head-left">
              <span class="brand-strong">${esc(bIdent.brandLabel)}</span>
              <span class="submodel-tag ${subTagCls}" style="--brand-color:${bIdent.colorVar}">${esc(bIdent.subModel)}</span>
              ${bIdent.actionHint ? `<span class="action-hint">· ${esc(bIdent.actionHint)}</span>` : ''}
            </div>
            <div class="card-head-right">
              ${durStr ? `<span class="duration-chip mono">${esc(durStr)}</span>` : ''}
              <span class="row-time mono">${esc(clockRange)}</span>
            </div>
          </div>
          ${dispatchHtml}
          <div class="card-summary">${esc(effectiveSummary)}</div>
          ${jumpBarHtml}
          ${nestedBarHtml}
          <div class="card-foot">
            <div class="row-foot-left">
              ${statusPhraseHtml(displayBranch)}
            </div>
            <span class="detail-trigger">${bOpen ? '▲ 收起' : '↳ 展开详情'}</span>
          </div>
          ${drawerHtml}
        </div>
      </div>
    `;

    let bottomRowHtml = '';
    if (!isBlocked && !isCardRunning) {
      const outcomeCls = displayBranch.status === 'warn' ? 'is-warn' : 'is-ok';
      bottomRowHtml = `
        <div class="branch-subrow branch-deliver-row">
          <div class="branch-avatar-col">
            <div class="branch-rail-track">
              ${renderAvatarHtml(bIdent, displayBranch.status || 'ok', { roleCls: `branch-deliver-avatar ${outcomeCls}`, hasLaneRing: isSubagentAccent })}
            </div>
          </div>
          <div class="branch-speech-right">
            ${interaction.deliver ? `
              <div class="speech-bubble is-deliver ${toneCls} ${outcomeCls}" data-brand="${esc(bIdent.brandKey)}" style="--bubble-brand:${bIdent.colorVar}">
                <span class="speech-connector" aria-hidden="true"></span>
                <span class="speech-text">${esc(formatSpeechBubbleText(interaction.deliver, state.interactionTone))}</span>
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }

    return `
      <div class="tl-row tl-branch-row branch-item ${stateCls} ${bOpen ? 'is-open' : ''} ${entryAnimCls}"
           data-row-type="branch"
           data-hl-group="external"
           data-parent-id="${esc(parentNode.id)}"
           data-branch-id="${esc(b.id)}"
           data-status="${esc(b.status)}"
           data-color="${esc(bIdent.colorVar)}"
           data-lane="${esc(b.lane)}"
           data-lane-index="${laneIdx}"
           data-max-lane="${maxLane}"
           data-last-completed="${layoutMeta.isLastCompletedInWave ? '1' : '0'}"${choreoBatchAttr}
           style="--lane-index:${laneIdx};--wide-rail-w:${wideRailW}px;--narrow-rail-w:${narrowRailW}px;--narrow-gutter-w:${narrowGutterW}px;${flowElapsedStyle}${ringDelayStyle}">
        <div class="tl-branch-head">
          <div class="tl-head-left-empty" aria-hidden="true"></div>
          <div class="tl-head-axis-pass" aria-hidden="true"></div>
          <div class="tl-head-right">
            <div class="branch-item-body">
              ${ackRowHtml}
              ${workCardHtml}
              ${bottomRowHtml}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderBundleItemHtml(parentNode, branches, hiddenCount, isBundleExpanded, laneIdx = 0, layoutMeta = {}) {
    const collapsedVisCount = Math.max(1, branches.length - hiddenCount);
    const bundleText = isBundleExpanded
      ? `收起其余 ${branches.length - (state.defaultFoldConcurrent ? 1 : Math.min(4, branches.length))} 路并发分支`
      : `还有 ${hiddenCount} 路并发（点击展开全部 ${branches.length} 路）`;
    const clampedLane = Math.max(0, Math.min(DRAWER_LANE_X.length - 1, Number(laneIdx) || 0));
    const maxLane = Number.isFinite(Number(layoutMeta.maxLane)) ? Number(layoutMeta.maxLane) : clampedLane;
    const branchX = DRAWER_LANE_X[clampedLane];
    const drawerGutter = getDrawerGutterWidth(maxLane);
    const wideRailW = WIDE_RAIL_WIDTHS[Math.max(0, Math.min(WIDE_RAIL_WIDTHS.length - 1, maxLane))];
    const narrowRailW = NARROW_RAIL_WIDTHS[Math.max(0, Math.min(NARROW_RAIL_WIDTHS.length - 1, maxLane))];
    const narrowGutterW = getNarrowGutterWidth(maxLane);
    return `
      <div class="tl-row tl-bundle-row"
           data-row-type="bundle"
           data-hl-group="external"
           data-parent-id="${esc(parentNode.id)}"
           data-lane-index="${clampedLane}"
           data-max-lane="${maxLane}"
           style="--lane-index:${clampedLane};--branch-x:${branchX}px;--row-gutter-w:${drawerGutter}px;--wide-rail-w:${wideRailW}px;--narrow-rail-w:${narrowRailW}px;--narrow-gutter-w:${narrowGutterW}px;">
        <div class="branch-bundle-item" data-bundle-row="true" data-lane-index="${clampedLane}" data-hidden-count="${hiddenCount}" data-visible-count="${collapsedVisCount}" style="--lane-index:${clampedLane};--branch-x:${branchX}px;">
          <div class="branch-avatar-col tl-gutter">
            <div class="branch-rail-track">
              <span class="bundle-badge mono">${isBundleExpanded ? '−' : `+${hiddenCount}`}</span>
            </div>
          </div>
          <button type="button" class="wing-card bundle-card tl-content" data-action="toggle-bundle" data-bundle-id="${esc(parentNode.id)}">
            <span>${esc(bundleText)}</span>
          </button>
        </div>
      </div>
    `;
  }

  function getTimelineRowKey(rowEl) {
    if (!rowEl?.dataset) return '';
    const rt = rowEl.dataset.rowType || '';
    if (rt === 'branch' && rowEl.dataset.branchId) return `br:${rowEl.dataset.branchId}`;
    if (rt === 'main' && rowEl.dataset.rowId) {
      return `main:${rowEl.dataset.rowId}${rowEl.dataset.rowRole === 'prework' ? ':prework' : ''}`;
    }
    if (rt === 'fork' && rowEl.dataset.parentId) return `fork:${rowEl.dataset.parentId}`;
    if (rt === 'merge' && rowEl.dataset.parentId) return `merge:${rowEl.dataset.parentId}`;
    if (rt === 'bundle' && rowEl.dataset.parentId) return `bundle:${rowEl.dataset.parentId}`;
    if (rt === 'wave_checkpoint' && (rowEl.dataset.checkpointId || rowEl.dataset.rowId)) {
      return `cp:${rowEl.dataset.checkpointId || rowEl.dataset.rowId}`;
    }
    if (rt === 'thinking') {
      const tk = rowEl.dataset.turnKey || '';
      return `thinking:${rowEl.dataset.rowId || '__live_thinking__'}${tk ? `:${tk}` : ''}`;
    }
    return '';
  }

  function ensureBubbleOverlay() {
    if (bubbleOverlayEl && bubbleOverlayEl.isConnected !== false) return bubbleOverlayEl;
    const stage = els.timelineStage;
    if (!stage || typeof document.createElement !== 'function' || typeof stage.appendChild !== 'function') {
      return null;
    }
    const existing = stage.querySelector?.('#bubbleOverlay') || null;
    if (existing) {
      bubbleOverlayEl = existing;
      return bubbleOverlayEl;
    }
    const el = document.createElement('div');
    el.id = 'bubbleOverlay';
    el.className = 'bubble-overlay';
    if (typeof el.setAttribute === 'function') {
      el.setAttribute('aria-hidden', 'true');
    }
    stage.appendChild(el);
    bubbleOverlayEl = el;
    return bubbleOverlayEl;
  }

  function clearBubbleEntryTimers(entry) {
    if (!entry) return;
    if (entry.showTimer) { clearTimeout(entry.showTimer); entry.showTimer = 0; }
    if (entry.fadeTimer) { clearTimeout(entry.fadeTimer); entry.fadeTimer = 0; }
    if (entry.removeTimer) { clearTimeout(entry.removeTimer); entry.removeTimer = 0; }
    if (entry.swapTimer) { clearTimeout(entry.swapTimer); entry.swapTimer = 0; }
    if (entry.nextTimer) { clearTimeout(entry.nextTimer); entry.nextTimer = 0; }
  }

  function removeBubbleEntry(key) {
    const entry = bubbleRuntime.entries.get(key);
    if (!entry) return;
    clearBubbleEntryTimers(entry);
    if (entry.el) {
      if (typeof entry.el.remove === 'function') {
        entry.el.remove();
      } else if (bubbleOverlayEl?.children && Array.isArray(bubbleOverlayEl.children)) {
        const idx = bubbleOverlayEl.children.indexOf(entry.el);
        if (idx >= 0) bubbleOverlayEl.children.splice(idx, 1);
      }
    }
    bubbleRuntime.entries.delete(key);
  }

  function clearBubbleOverlay() {
    bubbleRuntime.epoch++;
    bubbleRuntime.hoveredRowEl = null;
    for (const entry of bubbleRuntime.entries.values()) {
      clearBubbleEntryTimers(entry);
    }
    bubbleRuntime.entries.clear();
    if (bubbleOverlayEl) {
      bubbleOverlayEl.innerHTML = '';
      if (Array.isArray(bubbleOverlayEl.children)) {
        bubbleOverlayEl.children.length = 0;
      }
    }
  }

  function isBubbleContextActive() {
    return Boolean(isDrawerMode() && state.interactionTone && state.activeTimeline);
  }

  function isBranchLiveRunning(branchId) {
    if (!branchId) return false;
    if (state.branchStatusMap.get(branchId) === 'running') return true;
    const nodes = state.activeTimeline?.nodes || [];
    for (const nd of nodes) {
      for (const b of (nd?.branches || [])) {
        if (b?.id === branchId) return b.status === 'running';
      }
    }
    return false;
  }

  function computeBubbleAnchorLayout(anchorBox, cardBox, stageW) {
    const safeStageW = Number.isFinite(stageW) && stageW > 0 ? stageW : 320;
    const anchorRight = Number.isFinite(anchorBox?.right) ? anchorBox.right : ((anchorBox?.cx || 20) + 10);
    const anchorTop = Number.isFinite(anchorBox?.top) ? anchorBox.top : ((anchorBox?.cy || 24) - 10);
    const hasCard = Boolean(cardBox && Number.isFinite(cardBox.left));
    const cardLeft = hasCard ? cardBox.left : (anchorRight + 6);
    const cardTop = (cardBox && Number.isFinite(cardBox.top)) ? cardBox.top : anchorTop;
    const left = Math.round(Math.min(Math.max(anchorRight + 4, cardLeft + 2), Math.max(8, safeStageW - 140)));
    const availRight = Math.max(130, safeStageW - left - 8);
    const cardWidth = (hasCard && Number.isFinite(cardBox.right) && cardBox.right > cardBox.left)
      ? (cardBox.right - cardBox.left)
      : Math.max(150, safeStageW - cardLeft - 8);
    const maxWidth = Math.round(Math.min(availRight, Math.max(168, cardWidth * 0.92)));
    const minWidth = 0;
    const top = Math.round(Math.max(54, Math.min(anchorTop, cardTop) - 6));
    return { left, top, maxWidth, minWidth };
  }

  function measureBubbleSize(entry, fallbackMaxW = 240) {
    const el = entry?.el;
    let w = Number(el?.offsetWidth);
    let h = Number(el?.offsetHeight);
    if (!(w > 0) || !(h > 0)) {
      const r = el?.getBoundingClientRect?.();
      if (r) {
        if (!(w > 0) && r.width > 0) w = r.width;
        if (!(h > 0) && r.height > 0) h = r.height;
      }
    }
    const textLen = String(entry?.text || '').length;
    const estTextW = Math.max(64, textLen * 13 + 38);
    const safeMaxW = Math.max(120, Number(fallbackMaxW) || 240);
    const width = w > 0 ? Math.min(safeMaxW, Math.round(w)) : Math.min(safeMaxW, estTextW);
    const estLines = estTextW > safeMaxW ? 2 : 1;
    const height = h > 0 ? Math.round(h) : (estLines >= 2 ? 52 : 34);
    return { width, height };
  }

  function computeDesiredBubbleShowAtMs(sc, now = nowMs()) {
    if (!sc) return NaN;
    if (sc.type === 'fork') {
      const na = getActiveNodeAnim(sc.id, now);
      if (!na) return NaN;
      const effStart = getChoreoStartAt(na);
      const cardDoneOff = na.hasRealText
        ? Math.max(
            (Number.isFinite(na.cardOffsetMs) ? na.cardOffsetMs : CHOREO_TIMING.nodeCardOffsetMs) + CHOREO_TIMING.nodeCardDurMs,
            Number.isFinite(na.forkRevealOffsetMs) ? na.forkRevealOffsetMs : CHOREO_TIMING.preworkForkLeadMs
          )
        : (Number.isFinite(na.forkRevealOffsetMs) ? na.forkRevealOffsetMs : CHOREO_TIMING.forkSpineDurMs);
      const scrollRemainMs = getRemainingAutoScrollMs();
      const scrollReadyAt = scrollRemainMs > 0 ? (now + scrollRemainMs) : 0;
      return Math.max(effStart + cardDoneOff, scrollReadyAt) + BUBBLE_QUIET_DISPATCH_MS;
    }
    if (sc.type === 'branch-ack') {
      const ba = getActiveBranchAnim(sc.id, now);
      if (!ba) return NaN;
      const effStart = getChoreoStartAt(ba);
      const staggerMs = Math.max(0, Number(sc.staggerIdx) || 0) * BUBBLE_ACK_STAGGER_MS;
      if (ba.type === 'fast-roundtrip') {
        const avOff = Number.isFinite(ba.avatarOffsetMs) ? ba.avatarOffsetMs : CHOREO_TIMING.fastAvatarOffsetMs;
        return effStart + avOff + CHOREO_TIMING.fastAvatarDurMs + 120 + staggerMs;
      }
      const cardOff = Number.isFinite(ba.cardOffsetMs) ? ba.cardOffsetMs : CHOREO_TIMING.dispatchCardOffsetMs;
      return effStart + cardOff + CHOREO_TIMING.dispatchCardDurMs + BUBBLE_QUIET_ACK_MS + staggerMs;
    }
    if (sc.type === 'branch-deliver') {
      const ba = getActiveBranchAnim(sc.id, now);
      if (!ba) return NaN;
      const effStart = getChoreoStartAt(ba);
      const impOff = Number.isFinite(ba.impactOffsetMs)
        ? ba.impactOffsetMs
        : (ba.type === 'fast-roundtrip' ? CHOREO_TIMING.fastImpactOffsetMs : CHOREO_TIMING.mergeImpactOffsetMs);
      return effStart + impOff + BUBBLE_QUIET_DELIVER_MS;
    }
    if (sc.type === 'merge') {
      const ma = getActiveMergeAnim(sc.id, now);
      if (!ma) return NaN;
      return getChoreoStartAt(ma) + CHOREO_TIMING.mergeBandDurMs + BUBBLE_QUIET_PRAISE_MS;
    }
    return NaN;
  }

  function setBubbleElText(entry, text) {
    if (!entry?.el) return;
    if (entry.textEl) {
      entry.textEl.textContent = text;
    } else {
      entry.el.textContent = text;
    }
    if (entry.el.dataset) {
      entry.el.dataset.bubbleText = text;
    }
    entry.el.title = `${text}（点击关闭）`;
  }

  function dismissFloatingBubble(entry, immediate = false) {
    if (!entry || entry.isFadingOut) return;
    entry.isFadingOut = true;
    entry.isHovered = false;
    entry.queuedDeliver = null;
    entry.pendingUpdate = null;
    clearBubbleEntryTimers(entry);
    if (immediate || !entry.el) {
      removeBubbleEntry(entry.key);
      return;
    }
    const targetEpoch = bubbleRuntime.epoch;
    const fadeOutMs = prefersReducedMotion() ? 20 : BUBBLE_FADE_OUT_MS;
    entry.el.classList?.remove?.('is-visible', 'is-swapping', 'is-hover-yield', 'is-bubble-hovered');
    entry.el.classList?.add?.('is-fading-out');
    entry.removeTimer = setTimeout(() => {
      entry.removeTimer = 0;
      if (bubbleRuntime.epoch !== targetEpoch) return;
      if (bubbleRuntime.entries.get(entry.key) === entry) {
        removeBubbleEntry(entry.key);
      }
    }, fadeOutMs);
  }

  function scheduleBubbleDismissTimers(entry, opts = {}) {
    if (!entry) return;
    const { resetHold = true, now = Date.now() } = opts;
    if (entry.fadeTimer) { clearTimeout(entry.fadeTimer); entry.fadeTimer = 0; }
    if (entry.removeTimer) { clearTimeout(entry.removeTimer); entry.removeTimer = 0; }
    if (resetHold) {
      entry.holdRemainingMs = BUBBLE_HOLD_MS;
      entry.isFadingOut = false;
    }
    if (entry.isHovered || entry.pendingUpdate) {
      entry.holdStartedAtMs = 0;
      return;
    }
    const delayMs = Math.max(80, Math.round(Number.isFinite(entry.holdRemainingMs) ? entry.holdRemainingMs : BUBBLE_HOLD_MS));
    entry.holdStartedAtMs = now;
    const targetEpoch = bubbleRuntime.epoch;
    const targetConvEpoch = state.convEpoch;
    const targetModeEpoch = state.modeEpoch;
    entry.fadeTimer = setTimeout(() => {
      entry.fadeTimer = 0;
      if (
        bubbleRuntime.epoch !== targetEpoch ||
        state.convEpoch !== targetConvEpoch ||
        state.modeEpoch !== targetModeEpoch ||
        !isBubbleContextActive()
      ) {
        return;
      }
      const cur = bubbleRuntime.entries.get(entry.key);
      if (cur !== entry || !cur.el || cur.isHovered || cur.pendingUpdate) return;
      dismissFloatingBubble(cur, false);
    }, delayMs);
  }

  function positionSingleBubbleFromDom(entry) {
    if (!entry?.el || !els.timelineStage) return;
    const stageRect = els.timelineStage.getBoundingClientRect?.();
    if (!stageRect) return;
    let rowEl = null;
    let cardEl = null;
    if (entry.anchorType === 'branch') {
      rowEl = els.timelineCanvas?.querySelector?.(`.tl-branch-row[data-branch-id="${entry.targetId}"]`) || null;
      cardEl = rowEl?.querySelector?.('.branch-card') || null;
    } else if (entry.anchorType === 'fork') {
      rowEl = els.timelineCanvas?.querySelector?.(`.tl-fork-row[data-parent-id="${entry.targetId}"]`) ||
        els.timelineCanvas?.querySelector?.(`.tl-main-row[data-row-id="${entry.targetId}"]`) || null;
      const preworkCardEl = els.timelineCanvas?.querySelector?.(`.tl-main-row[data-row-role="prework"][data-parent-id="${entry.targetId}"] .main-card`) || null;
      if (preworkCardEl) {
        cardEl = preworkCardEl;
      } else if (rowEl?.dataset?.rowRole === 'prework') {
        cardEl = rowEl.querySelector?.('.main-card') || null;
      }
    } else if (entry.anchorType === 'merge') {
      rowEl = els.timelineCanvas?.querySelector?.(`.tl-merge-band[data-parent-id="${entry.targetId}"]`) || null;
    }
    if (!rowEl) return;
    const rowRect = rowEl.getBoundingClientRect?.();
    if (!rowRect) return;
    const anchorEl = entry.anchorType === 'branch'
      ? rowEl.querySelector?.('.branch-node-avatar, .branch-ack-avatar, .branch-blocked-anchor')
      : rowEl.querySelector?.('.wing-axis .rail-avatar, .wing-axis-dispatch .drawer-fork-anchor, .wing-axis-receive .drawer-merge-anchor');
    const aRect = anchorEl?.getBoundingClientRect?.() || rowRect;
    const cRect = cardEl?.getBoundingClientRect?.() || null;
    const anchorBox = {
      right: aRect.right - stageRect.left,
      top: aRect.top - stageRect.top
    };
    const cardBox = cRect
      ? {
          left: cRect.left - stageRect.left,
          right: cRect.right - stageRect.left,
          top: cRect.top - stageRect.top
        }
      : null;
    const layout = computeBubbleAnchorLayout(anchorBox, cardBox, stageRect.width || 320);
    entry.el.style.maxWidth = `${layout.maxWidth}px`;
    entry.el.style.minWidth = '';
    const size = measureBubbleSize(entry, layout.maxWidth);
    const top = Math.max(size.height + 6, layout.top);
    entry.el.style.left = `${layout.left}px`;
    entry.el.style.top = `${top}px`;
    entry.hasPositioned = true;
    entry.rect = { left: layout.left, top: top - size.height, right: layout.left + size.width, bottom: top };
  }

  function showFloatingBubbleEntry(entry, now = Date.now(), opts = {}) {
    if (!entry || !isBubbleContextActive()) return;
    if (!opts.skipRunningGuard && entry.kind === 'deliver' && entry.anchorType === 'branch' && isBranchLiveRunning(entry.targetId)) {
      removeBubbleEntry(entry.key);
      return;
    }
    const overlay = ensureBubbleOverlay();
    if (!overlay) return;
    const cur = bubbleRuntime.entries.get(entry.key);
    if (cur !== entry) return;

    if (!entry.el) {
      const el = document.createElement('div');
      el.className = 'float-bubble';
      el.dataset.bubbleKey = entry.key;
      el.dataset.bubbleKind = entry.kind;
      el.dataset.targetId = entry.targetId;
      el.dataset.anchorType = entry.anchorType;
      if (entry.brandColor && el.style?.setProperty) {
        el.style.setProperty('--bubble-brand', entry.brandColor);
      }
      if (entry.isWarn) {
        el.classList?.add?.('is-outcome-warn');
      }
      const dotEl = document.createElement('span');
      dotEl.className = 'float-bubble-dot';
      dotEl.setAttribute?.('aria-hidden', 'true');
      const textEl = document.createElement('span');
      textEl.className = 'float-bubble-text';
      const closeEl = document.createElement('span');
      closeEl.className = 'float-bubble-close';
      closeEl.textContent = '×';
      closeEl.setAttribute?.('aria-hidden', 'true');
      el.appendChild(dotEl);
      el.appendChild(textEl);
      el.appendChild(closeEl);
      entry.el = el;
      entry.dotEl = dotEl;
      entry.textEl = textEl;
      entry.closeEl = closeEl;
      setBubbleElText(entry, entry.text);
      el.addEventListener?.('click', (e) => {
        e?.stopPropagation?.();
        dismissFloatingBubble(entry, false);
      });
      el.addEventListener?.('mouseenter', () => {
        if (entry.isFadingOut || bubbleRuntime.entries.get(entry.key) !== entry) return;
        entry.isHovered = true;
        if (entry.fadeTimer) {
          clearTimeout(entry.fadeTimer);
          entry.fadeTimer = 0;
          const elapsed = entry.holdStartedAtMs > 0 ? Math.max(0, Date.now() - entry.holdStartedAtMs) : 0;
          entry.holdRemainingMs = Math.max(120, (Number.isFinite(entry.holdRemainingMs) ? entry.holdRemainingMs : BUBBLE_HOLD_MS) - elapsed);
          entry.holdStartedAtMs = 0;
        }
        entry.el?.classList?.add?.('is-bubble-hovered');
        entry.el?.classList?.remove?.('is-hover-yield');
      });
      el.addEventListener?.('mouseleave', () => {
        if (entry.isFadingOut || bubbleRuntime.entries.get(entry.key) !== entry) return;
        entry.isHovered = false;
        entry.el?.classList?.remove?.('is-bubble-hovered');
        scheduleBubbleDismissTimers(entry, { resetHold: false, now: Date.now() });
        if (bubbleRuntime.hoveredRowEl) {
          applyBubbleHoverYield(bubbleRuntime.hoveredRowEl);
        }
      });
      overlay.appendChild(el);
    } else {
      entry.el.dataset.bubbleKind = entry.kind;
      if (entry.brandColor && entry.el.style?.setProperty) {
        entry.el.style.setProperty('--bubble-brand', entry.brandColor);
      }
      entry.el.classList?.toggle?.('is-outcome-warn', Boolean(entry.isWarn));
      entry.el.classList?.remove?.('is-fading-out');
      setBubbleElText(entry, entry.text);
    }

    entry.isFadingOut = false;
    entry.shown = true;
    entry.shownAtMs = now;
    if (!entry.hasPositioned) {
      positionSingleBubbleFromDom(entry);
    }
    entry.el.classList?.add?.('is-visible');
    if (bubbleRuntime.hoveredRowEl) {
      applyBubbleHoverYield(bubbleRuntime.hoveredRowEl);
    }
    scheduleBubbleDismissTimers(entry, { resetHold: true, now });

    if (entry.queuedDeliver) {
      scheduleQueuedBubbleNext(entry, entry.queuedDeliver, 'queuedDeliver', now);
    }
  }

  function scheduleQueuedBubbleNext(entry, payload, fieldName, now = Date.now()) {
    if (!entry || !payload) return;
    const targetEpoch = bubbleRuntime.epoch;
    const targetConvEpoch = state.convEpoch;
    const targetModeEpoch = state.modeEpoch;
    const deliverAtMs = Number.isFinite(payload.showAtMs) ? payload.showAtMs : (now + 700);
    const waitMs = Math.max(fieldName === 'queuedDeliver' ? 260 : 20, Math.round(deliverAtMs - now));
    if (entry.nextTimer) clearTimeout(entry.nextTimer);
    entry.nextTimer = setTimeout(() => {
      entry.nextTimer = 0;
      if (
        bubbleRuntime.epoch !== targetEpoch ||
        state.convEpoch !== targetConvEpoch ||
        state.modeEpoch !== targetModeEpoch ||
        !isBubbleContextActive()
      ) {
        entry[fieldName] = null;
        if (bubbleRuntime.entries.get(entry.key) === entry && !entry.isFadingOut) {
          if (isBubbleContextActive()) {
            if (!entry.isHovered) {
              scheduleBubbleDismissTimers(entry, { resetHold: false, now: Date.now() });
            }
          } else {
            removeBubbleEntry(entry.key);
          }
        }
        return;
      }
      const cur = bubbleRuntime.entries.get(entry.key);
      if (cur !== entry || entry.isFadingOut) return;
      const queued = entry[fieldName];
      entry[fieldName] = null;
      if (!queued) {
        if (!entry.fadeTimer && !entry.isHovered && !entry.pendingUpdate) {
          scheduleBubbleDismissTimers(entry, { resetHold: false, now: Date.now() });
        }
        return;
      }
      if (queued.kind === 'deliver' && entry.anchorType === 'branch' && isBranchLiveRunning(entry.targetId)) {
        if (!entry.isHovered) {
          scheduleBubbleDismissTimers(entry, { resetHold: false, now: Date.now() });
        }
        return;
      }
      enqueueFloatingBubble({
        ...queued,
        key: entry.key,
        showAtMs: Date.now()
      });
    }, waitMs);
  }

  function armBubbleShowTimer(entry, now = Date.now()) {
    if (!entry) return;
    if (entry.showTimer) { clearTimeout(entry.showTimer); entry.showTimer = 0; }
    const waitMs = Math.round((entry.showAtMs || now) - now);
    if (waitMs <= 16 || prefersReducedMotion()) {
      showFloatingBubbleEntry(entry, now, { skipRunningGuard: Boolean(entry.skipRunningGuard) });
      return;
    }
    const targetEpoch = bubbleRuntime.epoch;
    const targetConvEpoch = state.convEpoch;
    const targetModeEpoch = state.modeEpoch;
    entry.showTimer = setTimeout(() => {
      entry.showTimer = 0;
      if (
        bubbleRuntime.epoch !== targetEpoch ||
        state.convEpoch !== targetConvEpoch ||
        state.modeEpoch !== targetModeEpoch ||
        !isBubbleContextActive()
      ) {
        return;
      }
      showFloatingBubbleEntry(entry, Date.now());
    }, waitMs);
  }

  function enqueueFloatingBubble(spec) {
    if (!spec || !spec.key || !spec.text || !isBubbleContextActive()) return null;
    const now = Date.now();
    const text = String(spec.text || '').trim();
    if (!text) return null;
    const existing = bubbleRuntime.entries.get(spec.key) || null;
    if (existing && existing.shown && existing.el && !existing.isFadingOut) {
      if (!prefersReducedMotion() && Number.isFinite(spec.showAtMs) && spec.showAtMs > now + 16) {
        existing.queuedDeliver = null;
        existing.pendingUpdate = { ...spec, text };
        if (existing.fadeTimer) { clearTimeout(existing.fadeTimer); existing.fadeTimer = 0; }
        if (existing.removeTimer) { clearTimeout(existing.removeTimer); existing.removeTimer = 0; }
        if (existing.showTimer) { clearTimeout(existing.showTimer); existing.showTimer = 0; }
        scheduleQueuedBubbleNext(existing, existing.pendingUpdate, 'pendingUpdate', now);
        return existing;
      }
      clearBubbleEntryTimers(existing);
      existing.kind = spec.kind || existing.kind;
      existing.anchorType = spec.anchorType || existing.anchorType;
      existing.targetId = spec.targetId || existing.targetId;
      existing.brandColor = spec.brandColor || existing.brandColor;
      existing.isWarn = Boolean(spec.isWarn);
      existing.skipRunningGuard = Boolean(spec.skipRunningGuard);
      existing.text = text;
      existing.syncChoreo = spec.syncChoreo || null;
      existing.queuedDeliver = spec.queuedDeliver || null;
      existing.pendingUpdate = null;
      existing.el.dataset.bubbleKind = existing.kind;
      existing.el.classList?.remove?.('is-fading-out');
      existing.el.classList?.toggle?.('is-outcome-warn', existing.isWarn);
      if (existing.brandColor && existing.el.style?.setProperty) {
        existing.el.style.setProperty('--bubble-brand', existing.brandColor);
      }
      setBubbleElText(existing, text);
      existing.shownAtMs = now;
      existing.el.classList?.add?.('is-visible', 'is-swapping');
      const targetEpoch = bubbleRuntime.epoch;
      existing.swapTimer = setTimeout(() => {
        existing.swapTimer = 0;
        if (bubbleRuntime.epoch !== targetEpoch) return;
        existing.el?.classList?.remove?.('is-swapping');
      }, 140);
      if (bubbleRuntime.hoveredRowEl) {
        applyBubbleHoverYield(bubbleRuntime.hoveredRowEl);
      }
      scheduleBubbleDismissTimers(existing, { resetHold: true, now });
      if (existing.queuedDeliver) {
        scheduleQueuedBubbleNext(existing, existing.queuedDeliver, 'queuedDeliver', now);
      }
      return existing;
    }

    if (existing) {
      clearBubbleEntryTimers(existing);
      existing.kind = spec.kind || existing.kind;
      existing.anchorType = spec.anchorType || existing.anchorType;
      existing.targetId = spec.targetId || existing.targetId;
      existing.brandColor = spec.brandColor || existing.brandColor;
      existing.isWarn = Boolean(spec.isWarn);
      existing.skipRunningGuard = Boolean(spec.skipRunningGuard);
      existing.text = text;
      existing.showAtMs = Number.isFinite(spec.showAtMs) ? spec.showAtMs : now;
      existing.syncChoreo = spec.syncChoreo || null;
      existing.queuedDeliver = spec.queuedDeliver || null;
      existing.pendingUpdate = null;
      existing.isFadingOut = false;
      existing.isHovered = false;
      existing.holdRemainingMs = BUBBLE_HOLD_MS;
      existing.holdStartedAtMs = 0;
      if (existing.shown && existing.el) {
        showFloatingBubbleEntry(existing, now, { skipRunningGuard: existing.skipRunningGuard });
      } else {
        armBubbleShowTimer(existing, now);
      }
      return existing;
    }

    const entry = {
      key: spec.key,
      kind: spec.kind || 'ack',
      anchorType: spec.anchorType || 'branch',
      targetId: spec.targetId || '',
      brandColor: spec.brandColor || '',
      isWarn: Boolean(spec.isWarn),
      skipRunningGuard: Boolean(spec.skipRunningGuard),
      text,
      showAtMs: Number.isFinite(spec.showAtMs) ? spec.showAtMs : now,
      syncChoreo: spec.syncChoreo || null,
      queuedDeliver: spec.queuedDeliver || null,
      pendingUpdate: null,
      shown: false,
      shownAtMs: 0,
      hasPositioned: false,
      isHovered: false,
      isFadingOut: false,
      holdRemainingMs: BUBBLE_HOLD_MS,
      holdStartedAtMs: 0,
      rect: null,
      el: null,
      dotEl: null,
      textEl: null,
      closeEl: null,
      showTimer: 0,
      fadeTimer: 0,
      removeTimer: 0,
      swapTimer: 0,
      nextTimer: 0
    };
    bubbleRuntime.entries.set(spec.key, entry);
    armBubbleShowTimer(entry, now);
    return entry;
  }

  function clearBubbleHoverYield() {
    bubbleRuntime.hoveredRowEl = null;
    for (const entry of bubbleRuntime.entries.values()) {
      entry.el?.classList?.remove?.('is-hover-yield');
    }
  }

  function applyBubbleHoverYield(rowEl) {
    bubbleRuntime.hoveredRowEl = rowEl || null;
    if (!rowEl || !isBubbleContextActive()) {
      clearBubbleHoverYield();
      return;
    }
    const rowType = rowEl.dataset?.rowType || '';
    const rowBranchId = rowEl.dataset?.branchId || '';
    const rowParentId = rowEl.dataset?.parentId || rowEl.dataset?.rowId || '';
    const stageRect = els.timelineStage?.getBoundingClientRect?.() || null;
    const cardEl = rowEl.querySelector?.('.wing-card, .branch-card, .main-card') || rowEl;
    const cardRectRaw = cardEl?.getBoundingClientRect?.() || null;
    const cardBox = (stageRect && cardRectRaw && cardRectRaw.width > 0 && cardRectRaw.height > 0)
      ? {
          left: cardRectRaw.left - stageRect.left - 4,
          top: cardRectRaw.top - stageRect.top - 4,
          right: cardRectRaw.right - stageRect.left + 4,
          bottom: cardRectRaw.bottom - stageRect.top + 4
        }
      : null;
    for (const entry of bubbleRuntime.entries.values()) {
      if (!entry.shown || !entry.el) continue;
      if (entry.isHovered) {
        entry.el.classList?.remove?.('is-hover-yield');
        continue;
      }
      const sameOwner = Boolean(
        (entry.anchorType === 'branch' && rowBranchId && entry.targetId === rowBranchId) ||
        (entry.anchorType === 'fork' && rowType === 'fork' && rowParentId && entry.targetId === rowParentId) ||
        (entry.anchorType === 'merge' && rowType === 'merge' && rowParentId && entry.targetId === rowParentId)
      );
      const overlapsCard = Boolean(
        cardBox &&
        entry.rect &&
        !(entry.rect.right < cardBox.left ||
          entry.rect.left > cardBox.right ||
          entry.rect.bottom < cardBox.top ||
          entry.rect.top > cardBox.bottom)
      );
      entry.el.classList?.toggle?.('is-hover-yield', sameOwner || overlapsCard);
    }
  }

  // ═══ §7 时间线主渲染入口 ═══
  function renderTimeline(opts = {}) {
    clearRingRetractTimers();
    const {
      scrollMode = 'keep',
      restoreScrollTop = null,
      choreoBatchId = 0,
      maxScrollDurMs = 0,
      allowShiftChoreo = false,
      isRevealScroll = false
    } = opts || {};
    const timeline = state.activeTimeline;
    if (!timeline) {
      clearChoreoRevealTimer();
      clearBubbleOverlay();
      cancelShiftAnim({ resetDom: false });
      state.hasRenderedRows = false;
      state.hasUnseenUpdates = false;
      state.pendingScrollMode = null;
      state.pendingRestoreScrollTop = null;
      state.spineReachedY = 0;
      els.timelineCanvas.innerHTML = '<div class="empty-state">暂无时间线数据</div>';
      els.graphSvg.innerHTML = '';
      cleanupDetachedScrollTimers(false);
      updateJumpLatestBtn();
      return;
    }

    const renderNow = nowMs();
    const reducedMotion = prefersReducedMotion();
    const allNodes = timeline.nodes || [];

    const nodeInteractions = new Map();
    for (const n of allNodes) {
      if (n.kind === 'planner' && Array.isArray(n.branches) && n.branches.length > 0) {
        nodeInteractions.set(n.id, resolveParentBranchInteractions(n));
      }
    }
    const visibleNodes = allNodes.filter((n) => nodeMatches(n, nodeInteractions.get(n.id) || null));
    if (visibleNodes.length === 0) {
      clearChoreoRevealTimer();
      clearBubbleOverlay();
      cancelShiftAnim({ resetDom: false });
      state.hasRenderedRows = false;
      state.hasUnseenUpdates = false;
      state.pendingScrollMode = null;
      state.pendingRestoreScrollTop = null;
      state.spineReachedY = 0;
      els.timelineCanvas.innerHTML = '<div class="empty-state">当前过滤条件下没有匹配的协作节点</div>';
      els.graphSvg.innerHTML = '';
      cleanupDetachedScrollTimers(false);
      state.pendingNewNodeIds.clear();
      state.pendingNewBranchIds.clear();
      state.pendingSvgLineDraw = false;
      updateJumpLatestBtn();
      return;
    }

    const prevTop = getTimelineScrollMetrics().scrollTop;
    const canShiftDetect = Boolean(
      allowShiftChoreo &&
      state.hasRenderedRows &&
      !reducedMotion &&
      isTimelineVisibleForScroll() &&
      state.seenConvId === state.activeConvId &&
      els.timelineStage &&
      typeof els.timelineStage.getBoundingClientRect === 'function'
    );
    const preRowPosMap = new Map();
    if (canShiftDetect) {
      cancelShiftAnim({ resetDom: true });
      const preStageRect = els.timelineStage.getBoundingClientRect();
      const prevRows = els.timelineCanvas.querySelectorAll?.('.tl-row') || [];
      for (const rEl of prevRows) {
        const k = getTimelineRowKey(rEl);
        if (!k || preRowPosMap.has(k)) continue;
        const rr = rEl.getBoundingClientRect?.();
        if (!rr) continue;
        preRowPosMap.set(k, {
          top: rr.top - preStageRect.top,
          rowType: rEl.dataset?.rowType || '',
          status: rEl.dataset?.status || ''
        });
      }
    } else {
      cancelShiftAnim({ resetDom: false });
    }
    const plan = buildTrueTimelinePlan(visibleNodes, nodeInteractions, timeline.liveActivity || null);
    const isDrawer = isDrawerMode();
    if (!isDrawer || !state.interactionTone) {
      clearBubbleOverlay();
    }
    const htmlRows = [];
    let renderedWaitingCheckpointId = '';

    for (let planIdx = 0; planIdx < plan.length; planIdx++) {
      const item = plan[planIdx];
      const drawerGutter = getDrawerGutterWidth(item.maxLane);
      const narrowGutter = getNarrowGutterWidth(item.maxLane);
      const rowGutterStyle = `--row-gutter-w:${drawerGutter}px;--narrow-gutter-w:${narrowGutter}px;`;

      if (item.type === 'main') {
        const n = item.node;
        const isNewNode = state.pendingNewNodeIds.has(n.id);
        const preworkLateAnim = (!reducedMotion && item.isPrework) ? getActivePreworkLateAnim(n.id, renderNow) : null;
        const nodeAnimRaw = reducedMotion ? null : getActiveNodeAnim(n.id, renderNow);
        const nodeEntryAvatarOff = Number.isFinite(nodeAnimRaw?.avatarOffsetMs) ? nodeAnimRaw.avatarOffsetMs : CHOREO_TIMING.nodeAvatarOffsetMs;
        const nodeEntryCardOff = Number.isFinite(nodeAnimRaw?.cardOffsetMs) ? nodeAnimRaw.cardOffsetMs : CHOREO_TIMING.nodeCardOffsetMs;
        const nodeEntryEndMs = Math.max(
          nodeEntryAvatarOff + CHOREO_TIMING.nodeAvatarDurMs,
          nodeEntryCardOff + CHOREO_TIMING.nodeCardDurMs
        );
        const nodeAnimFiltered = (item.isPrework && nodeAnimRaw && !nodeAnimRaw.hasRealText) ? null : nodeAnimRaw;
        const nodeAnim = (
          nodeAnimFiltered &&
          !nodeAnimFiltered.handoffFromThinking &&
          nodeAnimFiltered.elapsed >= nodeEntryEndMs
        )
          ? null
          : nodeAnimFiltered;
        const activeMainAnim = preworkLateAnim || nodeAnim;
        const isHandoffFromThinking = Boolean(!preworkLateAnim && nodeAnim?.handoffFromThinking);
        const nodeChoreoCls = preworkLateAnim
          ? 'is-prework-late-reveal'
          : (isHandoffFromThinking
            ? 'is-thinking-handoff'
            : (nodeAnim ? 'is-node-choreo' : (isNewNode ? 'is-newly-added' : '')));
        const nodeChoreoAttrs = (activeMainAnim && activeMainAnim.batchId)
          ? ` data-choreo-batch="${esc(activeMainAnim.batchId)}" data-choreo-type="${preworkLateAnim ? 'prework-late' : 'node'}" data-choreo-id="${esc(n.id)}"`
          : '';
        const nodeLockedVars = activeMainAnim
          ? [
              Number.isFinite(activeMainAnim.avatarOffsetMs) ? `--avatar-offset:${Math.round(activeMainAnim.avatarOffsetMs)}ms;` : '',
              Number.isFinite(activeMainAnim.cardOffsetMs) ? `--card-offset:${Math.round(activeMainAnim.cardOffsetMs)}ms;` : ''
            ].join('')
          : '';
        const nodeFlowStyle = activeMainAnim ? `${nodeLockedVars}--flow-elapsed:${Math.round(activeMainAnim.elapsed)}ms;` : '';
        if (n.kind === 'user') {
          const isOpen = state.expandedRows.has(n.id);
          const userIdent = { brandKey: 'user', brandLabel: '你', subModel: '', tierLevel: 'balanced', colorVar: 'var(--brand-user)' };
          const useAiBrief = !isOpen && state.aiCondense && Boolean(n.aiBrief);
          const userText = isOpen ? n.content : (useAiBrief ? n.aiBrief : (n.briefSummary || n.content));
          const canExpand = Boolean(n.briefSummary && n.briefSummary !== n.content) || Boolean(n.aiBrief) || String(n.content || '').length > 48;
          htmlRows.push(`
            <div class="tl-row tl-main-row wing-row is-user-row ${isOpen ? 'is-open' : ''} ${nodeChoreoCls}" data-row-type="main" data-hl-group="discussion" data-row-id="${esc(n.id)}" data-kind="user" data-max-lane="${item.maxLane}"${nodeChoreoAttrs} style="${rowGutterStyle}${nodeFlowStyle}">
              <div class="wing-left tl-content">
                <div class="wing-card main-card user-card ${isOpen ? 'is-open' : ''}" data-action="toggle-row" data-row-id="${esc(n.id)}">
                  <div class="card-head">
                    <div class="card-head-left">
                      <span class="brand-strong">你</span>
                      ${useAiBrief ? '<span class="ai-sparkle-badge" title="已由官方 Gemini Flash-Lite 静默凝练">✨</span>' : ''}
                    </div>
                    <span class="row-time mono">${esc(shortClock(n.timestamp))}</span>
                  </div>
                  <div class="card-summary">${esc(userText)}</div>
                  ${canExpand ? `
                    <div class="card-foot">
                      <span class="row-foot-left"></span>
                      <span class="detail-trigger">${isOpen ? '▲ 收起全文' : '↳ 全文'}</span>
                    </div>
                  ` : ''}
                </div>
              </div>
              <div class="wing-axis tl-gutter">
                ${renderAvatarHtml(userIdent)}
              </div>
              <div class="wing-right wing-right-empty" aria-hidden="true"></div>
            </div>
          `);
          continue;
        }

        if (n.kind === 'dialogue_group') {
          const isOpen = state.expandedRows.has(n.id);
          const aiSum = state.aiCondense && n.aiSummary ? n.aiSummary : null;
          const topic = aiSum?.topic || n.localTopic || '人机讨论回合';
          const decision = aiSum?.decision || n.decisionTag || '';
          const startClock = shortClock(n.timestamp);
          const endClock = n.endTimestamp ? shortClock(n.endTimestamp) : '';
          const timeText = endClock && endClock !== startClock ? `${startClock}→${endClock}` : startClock;
          const exchanges = Array.isArray(n.exchanges) ? n.exchanges : [];
          const flowHtml = aiSum?.flow
            ? `<div class="dlg-flow">${esc(aiSum.flow)}</div>`
            : `<ul class="dlg-bullets">${(n.localBullets || []).map((b) => `<li>${esc(b)}</li>`).join('')}</ul>`;

          htmlRows.push(`
            <div class="tl-row tl-main-row wing-row is-dialogue-row ${isOpen ? 'is-open' : ''} ${nodeChoreoCls}" data-row-type="main" data-hl-group="discussion" data-row-id="${esc(n.id)}" data-kind="dialogue" data-max-lane="${item.maxLane}"${nodeChoreoAttrs} style="${rowGutterStyle}${nodeFlowStyle}">
              <div class="wing-left tl-content">
                <div class="wing-card main-card dialogue-card ${isOpen ? 'is-open' : ''}" data-action="toggle-row" data-row-id="${esc(n.id)}">
                  <div class="card-head">
                    <div class="card-head-left">
                      <span class="dlg-chip">💬 讨论回合（${esc(n.turnCount || 1)} 轮来回）</span>
                      ${aiSum ? '<span class="ai-sparkle-badge" title="已由官方 Gemini Flash-Lite 静默凝练">✨</span>' : ''}
                    </div>
                    <span class="row-time mono">${esc(timeText)}</span>
                  </div>
                  <div class="dlg-topic">${esc(topic)}</div>
                  ${flowHtml}
                  ${decision ? `<div class="dlg-decision-row"><span class="dlg-decision-badge">✓ 拍板 · ${esc(decision)}</span></div>` : ''}
                  <div class="card-foot">
                    <span class="row-foot-left"></span>
                    <span class="detail-trigger">${isOpen ? '▲ 收起原话' : `↳ 展开 ${exchanges.length} 条原话`}</span>
                  </div>
                  ${isOpen ? `
                    <div class="inline-drawer dlg-drawer" data-drawer="true">
                      ${exchanges.map((ex) => `
                        <div class="dlg-exchange-item ${ex.role === 'user' ? 'is-user' : 'is-planner'}">
                          <div class="dlg-exchange-head">
                            <span class="dlg-role-tag ${ex.role === 'user' ? 'is-user' : 'is-planner'}">${ex.role === 'user' ? '你' : '主控'}</span>
                            <span class="row-time mono">${esc(shortClock(ex.timestamp))}</span>
                          </div>
                          <div class="drawer-content">${esc(ex.content || '')}</div>
                        </div>
                      `).join('')}
                    </div>
                  ` : ''}
                </div>
              </div>
              <div class="wing-axis tl-gutter">
                <span class="rail-dot-dialogue" title="人机讨论回合"></span>
              </div>
              <div class="wing-right wing-right-empty" aria-hidden="true"></div>
            </div>
          `);
          continue;
        }

        if (n.kind === 'noise_group') {
          const isOpen = state.expandedNoise.has(n.id);
          htmlRows.push(`
            <div class="tl-row tl-main-row wing-row is-noise-row ${isOpen ? 'is-open' : ''} ${nodeChoreoCls}" data-row-type="main" data-hl-group="planner" data-row-id="${esc(n.id)}" data-kind="noise" data-max-lane="${item.maxLane}"${nodeChoreoAttrs} style="${rowGutterStyle}${nodeFlowStyle}">
              <div class="wing-left tl-content">
                <div class="wing-card main-card noise-card ${isOpen ? 'is-open' : ''}" data-action="toggle-noise" data-noise-id="${esc(n.id)}">
                  <div class="card-head">
                    <span class="action-hint">🗂 ${esc(n.summary)}</span>
                    <span class="row-time mono">${isOpen ? '▲ 收起' : '▼ 明细'}</span>
                  </div>
                  ${isOpen ? `
                    <div class="noise-detail-list" data-drawer="true">
                      ${(n.items || []).map((ni) => `
                        <div class="noise-detail-item">
                          <span><code class="mono">${esc(ni.tool)}</code> ${esc(ni.detail)}</span>
                          <span class="mono">${ni.durationMs !== null && ni.durationMs !== undefined ? `${esc(ni.durationMs)}ms` : ''}</span>
                        </div>
                      `).join('')}
                    </div>
                  ` : ''}
                </div>
              </div>
              <div class="wing-axis tl-gutter">
                <span class="rail-dot-noise"></span>
              </div>
              <div class="wing-right wing-right-empty" aria-hidden="true"></div>
            </div>
          `);
          continue;
        }

        // Planner main row (either standalone planner or prework header before fork)
        const planIdent = parseModelIdentity(n.model, 'planner', '');
        const isOpen = state.expandedRows.has(n.id);
        const hitPct = n.inputTokens > 0 ? Math.round((n.cacheReadTokens / n.inputTokens) * 100) : 0;
        const tokenStr = n.inputTokens > 0 ? `${(n.inputTokens / 1000).toFixed(1)}k · 缓存 ${hitPct}%` : '';
        const useAiBrief = !isOpen && state.aiCondense && Boolean(n.aiBrief);
        const planText = isOpen ? n.conclusion : (useAiBrief ? n.aiBrief : (n.briefSummary || n.conclusion));
        const isPlannerActive = isPlannerDispatchWaitingOnly(plan, planIdx, timeline);
        const isPlannerRingRetracting = Boolean(
          !isPlannerActive &&
          isHandoffFromThinking &&
          !reducedMotion &&
          nodeAnim.elapsed >= 0 &&
          nodeAnim.elapsed < CHOREO_TIMING.ringRetractDurMs
        );

        const preworkTitle = item.isPrework
          ? (n.title && n.title !== '工具调度轮次' ? (n.title === '派发外援' ? '阶段处理' : n.title) : '')
          : (n.title && n.title !== '工具调度轮次' ? n.title : '');
        const preworkBranchHint = item.isPrework
          ? `<span class="action-hint">并发 ${(n.branches || []).length} 路外援 ↘</span>`
          : '';
        const axisInnerHtml = (item.isPrework && !isDrawer)
          ? ''
          : renderAvatarHtml(planIdent, isPlannerActive ? 'running' : false, { ringRetracting: isPlannerRingRetracting });
        const axisClass = (item.isPrework && !isDrawer) ? 'wing-axis wing-axis-pass tl-gutter' : 'wing-axis tl-gutter';
        let plannerRingDelayStyle = '';
        if (isPlannerActive && !reducedMotion && (!item.isPrework || isDrawer)) {
          plannerRingDelayStyle = `--ag-ring-delay:${computePhaseDelayStr(undefined, CHOREO_TIMING.ringSpinDurMs, 0, renderNow)};`;
        }

        htmlRows.push(`
          <div class="tl-row tl-main-row wing-row is-planner-row ${isOpen ? 'is-open' : ''} ${nodeChoreoCls}" data-row-type="main" data-hl-group="planner" ${item.isPrework ? `data-row-role="prework" data-parent-id="${esc(n.id)}"` : ''} data-row-id="${esc(n.id)}" data-kind="planner" data-color="${esc(planIdent.colorVar)}" data-max-lane="${item.maxLane}"${nodeChoreoAttrs} style="${rowGutterStyle}${nodeFlowStyle}${plannerRingDelayStyle}">
            <div class="wing-left tl-content">
              <div class="wing-card main-card planner-card ${isOpen ? 'is-open' : ''}" data-action="toggle-row" data-row-id="${esc(n.id)}">
                <div class="card-head">
                  <div class="card-head-left">
                    <span class="brand-strong">${esc(planIdent.brandLabel)}</span>
                    <span class="submodel-tag ${planIdent.tierLevel === 'flagship' ? 'is-flagship' : ''}" style="--brand-color:${planIdent.colorVar}">${esc(planIdent.subModel)}</span>
                    ${preworkTitle ? `<span class="action-hint">· ${esc(preworkTitle)}</span>` : ''}
                    ${useAiBrief ? '<span class="ai-sparkle-badge" title="已由官方 Gemini Flash-Lite 静默凝练">✨</span>' : ''}
                  </div>
                  <span class="row-time mono">${esc(shortClock(n.timestamp))}</span>
                </div>
                <div class="card-summary">${esc(planText)}</div>
                <div class="card-foot">
                  <div class="row-foot-left">
                    ${preworkBranchHint}
                    ${tokenStr ? `<span class="token-hover">${esc(tokenStr)}</span>` : ''}
                  </div>
                  <span class="detail-trigger">${isOpen ? '▲ 收起正文' : '↳ 全文'}</span>
                </div>
              </div>
            </div>
            <div class="${axisClass}"${item.isPrework && !isDrawer ? ' aria-hidden="true"' : ''}>
              ${axisInnerHtml}
            </div>
            <div class="wing-right wing-right-empty" aria-hidden="true"></div>
          </div>
        `);
        continue;
      }

      if (item.type === 'fork') {
        const n = item.node;
        const w = item.wave;
        const isNewNode = state.pendingNewNodeIds.has(n.id);
        const nodeAnim = reducedMotion ? null : getActiveNodeAnim(n.id, renderNow);
        const forkChoreoCls = nodeAnim ? 'is-node-choreo is-fork-choreo' : (isNewNode ? 'is-newly-added' : '');
        const forkChoreoAttrs = (nodeAnim && nodeAnim.batchId)
          ? ` data-choreo-batch="${esc(nodeAnim.batchId)}" data-choreo-type="node" data-choreo-id="${esc(n.id)}"`
          : '';
        const defaultForkOffset = (nodeAnim ? Boolean(nodeAnim.hasRealText) : w.hasRealText)
          ? CHOREO_TIMING.preworkForkLeadMs
          : CHOREO_TIMING.forkSpineDurMs;
        const forkRevealOffset = Number.isFinite(nodeAnim?.forkRevealOffsetMs)
          ? Math.round(nodeAnim.forkRevealOffsetMs)
          : defaultForkOffset;
        const forkFlowStyle = nodeAnim
          ? `--fork-reveal-offset:${forkRevealOffset}ms;--flow-elapsed:${Math.round(nodeAnim.elapsed)}ms;`
          : '';
        const planIdent = parseModelIdentity(n.model, 'planner', '');
        const isPlannerActive = isPlannerDispatchWaitingOnly(plan, planIdx, timeline);
        const toneCls = state.interactionTone ? 'is-warm' : 'is-calm';
        const displayedBranches = w.displayedEntries.map((e) => e.b);
        const completedBranches = w.completedDisplayed.map((e) => e.b);
        const groupInteract = pickGroupInteraction(n, displayedBranches, completedBranches, w.bInteractMap);
        const allBranchesBlocked = (n.branches || []).length > 0 && (n.branches || []).every((b) => b.status === 'blocked');

        const leftHtml = isDrawer
          ? ''
          : (groupInteract.dispatchText
              ? `<div class="speech-bubble is-dispatch ${toneCls}" data-brand="${esc(planIdent.brandKey)}" style="--bubble-brand:${planIdent.colorVar}">
                   <span class="speech-text">${esc(formatSpeechBubbleText(groupInteract.dispatchText, state.interactionTone))}</span>
                   <span class="speech-connector" aria-hidden="true"></span>
                 </div>`
              : '');
        const axisHtml = isDrawer
          ? '<span class="drawer-fork-anchor" aria-hidden="true"></span>'
          : renderAvatarHtml(planIdent, isPlannerActive ? 'running' : false, { roleCls: 'is-dispatch-avatar' });
        const forkRingDelayStyle = (!isDrawer && isPlannerActive && !reducedMotion)
          ? `--ag-ring-delay:${computePhaseDelayStr(undefined, CHOREO_TIMING.ringSpinDurMs, 0, renderNow)};`
          : '';

        htmlRows.push(`
          <div class="tl-row tl-fork-row ${forkChoreoCls}"
               data-row-type="fork"
               data-hl-group="external"
               data-parent-id="${esc(n.id)}"
               data-row-id="${esc(n.id)}"
               data-kind="planner"
               data-color="${esc(planIdent.colorVar)}"
               data-main-concurrent="${n.mainConcurrentDuringBranches ? '1' : '0'}"
               data-all-blocked="${allBranchesBlocked ? '1' : '0'}"
               data-has-running="${w.hasRunningInWave ? '1' : '0'}"
               data-max-lane="${item.maxLane}"${forkChoreoAttrs}
               style="${rowGutterStyle}${forkFlowStyle}${forkRingDelayStyle}">
            <div class="wing-left wing-speech-left tl-content">
              ${leftHtml}
            </div>
            <div class="wing-axis wing-axis-dispatch tl-gutter">
              ${axisHtml}
            </div>
            <div class="wing-right wing-right-empty" aria-hidden="true"></div>
          </div>
        `);
        continue;
      }

      if (item.type === 'branch') {
        const w = item.wave;
        htmlRows.push(
          renderBranchItemHtml(
            item.branch,
            item.parentNode,
            w.bInteractMap?.get(item.branch) || { dispatch: '', ack: '', deliver: '', praise: '' },
            {
              laneIdx: item.laneIdx,
              maxLane: item.maxLane,
              isCompactDrawer: isDrawer,
              waveSubagentAccent: w.waveSubagentAccent,
              isLastCompletedInWave: item.isLastCompletedInWave,
              renderNow
            }
          )
        );
        continue;
      }

      if (item.type === 'bundle') {
        const w = item.wave;
        htmlRows.push(
          renderBundleItemHtml(
            item.parentNode,
            w.allBranches,
            item.hiddenCount,
            item.isBundleExpanded,
            item.laneIdx,
            { maxLane: item.maxLane }
          )
        );
        continue;
      }

      if (item.type === 'merge') {
        const n = item.parentNode;
        const w = item.wave;
        const mergeAnim = reducedMotion ? null : getActiveMergeAnim(n.id, renderNow);
        const mergeChoreoCls = mergeAnim ? 'is-merge-choreo' : '';
        const mergeChoreoAttrs = (mergeAnim && mergeAnim.batchId)
          ? ` data-choreo-batch="${esc(mergeAnim.batchId)}" data-choreo-type="merge" data-choreo-id="${esc(n.id)}"`
          : '';
        const mergeFlowStyle = mergeAnim ? `--flow-elapsed:${Math.round(mergeAnim.elapsed)}ms;` : '';
        const planIdent = parseModelIdentity(n.model, 'planner', '');
        const toneCls = state.interactionTone ? 'is-warm' : 'is-calm';
        const displayedBranches = w.displayedEntries.map((e) => e.b);
        const completedBranches = w.completedDisplayed.map((e) => e.b);
        const groupInteract = pickGroupInteraction(n, displayedBranches, completedBranches, w.bInteractMap);
        const receiveOutcomeCls = completedBranches.some((b) => b.status === 'warn') ? 'warn' : 'ok';
        const firstFollowUp = item.hideFollowUp ? '' : pickWaveTailFollowUp(w, completedBranches, groupInteract.praiseText);

        const leftHtml = isDrawer
          ? `
            ${firstFollowUp ? `
              <div class="receive-followup">
                <span class="branch-kv-tag is-follow">后续</span>
                <span>${esc(firstFollowUp)}</span>
              </div>
            ` : ''}
          `
          : `
            ${groupInteract.praiseText ? `
              <div class="speech-bubble is-receive ${toneCls} is-outcome-${receiveOutcomeCls}" data-brand="${esc(planIdent.brandKey)}" style="--bubble-brand:${planIdent.colorVar}">
                <span class="speech-text">${esc(formatSpeechBubbleText(groupInteract.praiseText, state.interactionTone))}</span>
                <span class="speech-connector" aria-hidden="true"></span>
              </div>
            ` : ''}
            ${firstFollowUp ? `
              <div class="receive-followup">
                <span class="branch-kv-tag is-follow">后续</span>
                <span>${esc(firstFollowUp)}</span>
              </div>
            ` : ''}
          `;
        const axisHtml = isDrawer
          ? '<span class="tl-merge-anchor drawer-merge-anchor" aria-hidden="true"></span>'
          : renderAvatarHtml(planIdent, false, { roleCls: `is-receive-avatar is-outcome-${receiveOutcomeCls}` });

        const emptyMergeAttr = (isDrawer && !firstFollowUp) ? ' data-empty-merge="1"' : '';
        htmlRows.push(`
          <div class="tl-row tl-merge-band ${mergeChoreoCls}"
               data-row-type="merge"
               data-hl-group="external"
               data-parent-id="${esc(n.id)}"
               data-merge-branches="${esc((item.finalBranchIds || []).join(','))}"
               data-kind="merge"
               data-color="${esc(planIdent.colorVar)}"
               data-max-lane="${item.maxLane}"${emptyMergeAttr}${mergeChoreoAttrs}
               style="${rowGutterStyle}${item.mergeBandExtraPx > 0 ? `--merge-band-extra:${item.mergeBandExtraPx}px;` : ''}${mergeFlowStyle}">
            <div class="wing-left wing-speech-left is-receive tl-content">
              ${leftHtml}
            </div>
            <div class="wing-axis wing-axis-receive tl-gutter">
              ${axisHtml}
            </div>
            <div class="wing-right wing-right-empty" aria-hidden="true"></div>
          </div>
        `);
        continue;
      }

      if (item.type === 'wave_checkpoint') {
        const n = item.parentNode;
        const planIdent = parseModelIdentity(n?.model || timeline.model || 'Antigravity', 'planner', '');
        const cpId = item.id;
        const isWaiting = Boolean(item.isWaiting);
        if (isWaiting) renderedWaitingCheckpointId = cpId;
        const rawCpAnim = reducedMotion ? null : getActiveNodeAnim(cpId, renderNow);
        const cpAvatarOffset = Number.isFinite(rawCpAnim?.avatarOffsetMs) ? rawCpAnim.avatarOffsetMs : CHOREO_TIMING.nodeAvatarOffsetMs;
        const cpCardOffset = Number.isFinite(rawCpAnim?.cardOffsetMs) ? rawCpAnim.cardOffsetMs : (cpAvatarOffset + CHOREO_TIMING.compactNodeCardAfterAvatarMs);
        const cpEntryEndMs = Math.max(
          cpAvatarOffset + CHOREO_TIMING.nodeAvatarDurMs,
          cpCardOffset + CHOREO_TIMING.nodeCardDurMs
        );
        const cpAnim = (rawCpAnim && rawCpAnim.elapsed < cpEntryEndMs) ? rawCpAnim : null;
        const cpChoreoCls = cpAnim ? 'is-node-choreo' : '';
        const cpChoreoAttrs = (cpAnim && cpAnim.batchId)
          ? ` data-choreo-batch="${esc(cpAnim.batchId)}" data-choreo-type="node" data-choreo-id="${esc(cpId)}"`
          : '';
        const cpLockedVars = cpAnim
          ? [
              Number.isFinite(cpAnim.avatarOffsetMs) ? `--avatar-offset:${Math.round(cpAnim.avatarOffsetMs)}ms;` : '',
              Number.isFinite(cpAnim.cardOffsetMs) ? `--card-offset:${Math.round(cpAnim.cardOffsetMs)}ms;` : ''
            ].join('')
          : '';
        const cpFlowStyle = cpAnim ? `${cpLockedVars}--flow-elapsed:${Math.round(cpAnim.elapsed)}ms;` : '';
        const mergeExtraStyle = item.mergeBandExtraPx > 0 ? `--merge-band-extra:${item.mergeBandExtraPx}px;` : '';
        const settledAt = state.checkpointSettledAtMap.get(cpId) || 0;
        const isCpRingRetracting = Boolean(
          !isWaiting &&
          !reducedMotion &&
          settledAt > 0 &&
          renderNow >= settledAt &&
          renderNow - settledAt < CHOREO_TIMING.ringRetractDurMs
        );
        let cpRingDelay = '';
        if (isWaiting && !reducedMotion) {
          if (!state.branchPulseAnchors.has(cpId)) {
            state.branchPulseAnchors.set(
              cpId,
              rawCpAnim ? getChoreoStartAt(rawCpAnim) + cpAvatarOffset : renderNow
            );
          }
          const cpAnchorMs = rawCpAnim
            ? getChoreoStartAt(rawCpAnim) + cpAvatarOffset
            : state.branchPulseAnchors.get(cpId);
          if (rawCpAnim) {
            state.branchPulseAnchors.set(cpId, cpAnchorMs);
          }
          cpRingDelay = `--ag-ring-delay:${computePhaseDelayStr(cpAnchorMs, CHOREO_TIMING.ringSpinDurMs, 0, renderNow)};${buildThinkingDotDelayStyle(cpAnchorMs, renderNow)}`;
        }
        const cpLabelRaw = String(item.label || '').trim();
        const cpBrief = String(item.checkinBrief || '').trim();
        const showCpBrief = Boolean(cpBrief && !isDuplicateOrContainedText(cpLabelRaw, cpBrief));
        const hasRedundantWaitInBrief = Boolean(
          isWaiting &&
          showCpBrief &&
          /(?:等待|等候)(?:其余|其他|剩下|剩余)/.test(cpLabelRaw) &&
          /(?:正在|继续)?等(?:待|候)?(?:其余|剩下|其他|第\s*\d+\s*路|另外|剩余)/.test(cpBrief)
        );
        const cpLabel = hasRedundantWaitInBrief
          ? ((Number.isFinite(item.group?.doneSoFar) && Number.isFinite(item.group?.totalCount) && item.group.totalCount > 0)
              ? `已收回 ${item.group.doneSoFar}/${item.group.totalCount} 路`
              : (cpLabelRaw.replace(/[，,]\s*(?:正在|继续)?(?:处理并)?等(?:待|候).*$/, '').trim() || cpLabelRaw))
          : cpLabelRaw;
        const cpCardHtml = isWaiting
          ? `
              <div class="wing-card main-card thinking-card checkpoint-card is-waiting">
                ${isDrawer ? '' : `<div class="card-head">
                  <div class="card-head-left">
                    <span class="brand-strong">${esc(planIdent.brandLabel)}</span>
                    ${planIdent.subModel ? `<span class="submodel-tag ${planIdent.tierLevel === 'flagship' ? 'is-flagship' : ''}" style="--brand-color:${planIdent.colorVar}">${esc(planIdent.subModel)}</span>` : ''}
                  </div>
                </div>`}
                <div class="thinking-card-row">
                  <span class="thinking-label">${esc(cpLabel)}</span>
                  <span class="thinking-pulse-dots" aria-hidden="true"><span></span><span></span><span></span></span>
                </div>
                ${showCpBrief ? `<div class="checkpoint-note">${esc(cpBrief)}</div>` : ''}
              </div>
          `
          : `
              <div class="wing-card main-card checkpoint-card is-settled">
                <div class="checkpoint-settled-row">
                  <span class="checkpoint-check" aria-hidden="true">✓</span>
                  <span class="checkpoint-label">${esc(cpLabel)}</span>
                </div>
                ${showCpBrief ? `<div class="checkpoint-note">${esc(cpBrief)}</div>` : ''}
              </div>
          `;
        htmlRows.push(`
          <div class="tl-row tl-main-row tl-checkpoint-row wing-row is-planner-row is-checkpoint-row ${isWaiting ? 'is-checkpoint-waiting is-thinking-row' : 'is-checkpoint-settled'} ${cpChoreoCls}"
               data-row-type="wave_checkpoint"
               data-hl-group="planner"
               data-parent-id="${esc(n.id)}"
               data-row-id="${esc(cpId)}"
               data-checkpoint-id="${esc(cpId)}"
               data-checkpoint-state="${isWaiting ? 'waiting' : 'settled'}"
               data-checkpoint-branches="${esc((item.group?.branchIds || []).join(','))}"
               data-kind="checkpoint"
               data-color="${esc(planIdent.colorVar)}"
               data-max-lane="${item.maxLane}"${cpChoreoAttrs}
               style="${rowGutterStyle}${mergeExtraStyle}${cpFlowStyle}${cpRingDelay}">
            <div class="wing-left tl-content">
              ${cpCardHtml}
            </div>
            <div class="wing-axis tl-gutter">
              ${renderAvatarHtml(planIdent, isWaiting ? 'running' : false, { ringRetracting: isCpRingRetracting })}
            </div>
            <div class="wing-right wing-right-empty" aria-hidden="true"></div>
          </div>
        `);
        continue;
      }

      if (item.type === 'thinking') {
        const liveAct = item.liveActivity || {};
        const thinkIdent = parseModelIdentity(liveAct.model || timeline.model || 'Antigravity', 'planner', '');
        const rawNodeAnim = reducedMotion ? null : getActiveNodeAnim(item.id, renderNow);
        const thinkAvatarOffset = Number.isFinite(rawNodeAnim?.avatarOffsetMs) ? rawNodeAnim.avatarOffsetMs : CHOREO_TIMING.nodeAvatarOffsetMs;
        const thinkCardOffset = Number.isFinite(rawNodeAnim?.cardOffsetMs) ? rawNodeAnim.cardOffsetMs : CHOREO_TIMING.nodeCardOffsetMs;
        const thinkEntryEndMs = Math.max(
          thinkAvatarOffset + CHOREO_TIMING.nodeAvatarDurMs,
          thinkCardOffset + CHOREO_TIMING.nodeCardDurMs
        );
        const nodeAnim = (rawNodeAnim && rawNodeAnim.elapsed < thinkEntryEndMs) ? rawNodeAnim : null;
        const thinkChoreoCls = nodeAnim ? 'is-node-choreo' : '';
        const thinkChoreoAttrs = (nodeAnim && nodeAnim.batchId)
          ? ` data-choreo-batch="${esc(nodeAnim.batchId)}" data-choreo-type="node" data-choreo-id="${esc(item.id)}"`
          : '';
        const thinkLockedVars = nodeAnim
          ? [
              Number.isFinite(nodeAnim.avatarOffsetMs) ? `--avatar-offset:${Math.round(nodeAnim.avatarOffsetMs)}ms;` : '',
              Number.isFinite(nodeAnim.cardOffsetMs) ? `--card-offset:${Math.round(nodeAnim.cardOffsetMs)}ms;` : ''
            ].join('')
          : '';
        const thinkFlowStyle = nodeAnim ? `${thinkLockedVars}--flow-elapsed:${Math.round(nodeAnim.elapsed)}ms;` : '';
        if (!reducedMotion && !state.branchPulseAnchors.has(item.id)) {
          state.branchPulseAnchors.set(
            item.id,
            rawNodeAnim
              ? getChoreoStartAt(rawNodeAnim) + thinkAvatarOffset
              : renderNow
          );
        }
        const thinkAnchorMs = rawNodeAnim
          ? getChoreoStartAt(rawNodeAnim) + thinkAvatarOffset
          : state.branchPulseAnchors.get(item.id);
        if (!reducedMotion && rawNodeAnim) {
          state.branchPulseAnchors.set(item.id, thinkAnchorMs);
        }
        const thinkRingDelay = !reducedMotion
          ? `--ag-ring-delay:${computePhaseDelayStr(thinkAnchorMs, CHOREO_TIMING.ringSpinDurMs, 0, renderNow)};${buildThinkingDotDelayStyle(thinkAnchorMs, renderNow)}`
          : '';
        const thinkLabel = String(liveAct.label || '正在理解需求并思考').replace(/(?:…|\.{2,})+\s*$/, '').trim() || '正在理解需求并思考';
        htmlRows.push(`
          <div class="tl-row tl-main-row wing-row is-planner-row is-thinking-row ${thinkChoreoCls}" data-row-type="thinking" data-hl-group="planner" data-row-id="${esc(item.id)}" data-turn-key="${esc(item.turnKey || '')}" data-kind="thinking" data-color="${esc(thinkIdent.colorVar)}" data-max-lane="${item.maxLane}"${thinkChoreoAttrs} style="${rowGutterStyle}${thinkFlowStyle}${thinkRingDelay}">
            <div class="wing-left tl-content">
              <div class="wing-card main-card thinking-card">
                <div class="card-head">
                  <div class="card-head-left">
                    <span class="brand-strong">${esc(thinkIdent.brandLabel)}</span>
                    ${thinkIdent.subModel ? `<span class="submodel-tag ${thinkIdent.tierLevel === 'flagship' ? 'is-flagship' : ''}" style="--brand-color:${thinkIdent.colorVar}">${esc(thinkIdent.subModel)}</span>` : ''}
                  </div>
                </div>
                <div class="thinking-card-row">
                  <span class="thinking-label">${esc(thinkLabel)}</span>
                  <span class="thinking-pulse-dots" aria-hidden="true"><span></span><span></span><span></span></span>
                </div>
              </div>
            </div>
            <div class="wing-axis tl-gutter">
              ${renderAvatarHtml(thinkIdent, 'running')}
            </div>
            <div class="wing-right wing-right-empty" aria-hidden="true"></div>
          </div>
        `);
      }
    }

    const prevWaitCpId = state.activeWaitingCheckpointId;
    if (prevWaitCpId && prevWaitCpId !== renderedWaitingCheckpointId) {
      state.checkpointSettledAtMap.set(prevWaitCpId, state.checkpointSettledAtMap.get(prevWaitCpId) || renderNow);
    }
    state.activeWaitingCheckpointId = renderedWaitingCheckpointId;

    scrollRuntime.programmaticGuardUntil = Math.max(
      scrollRuntime.programmaticGuardUntil,
      Date.now() + PROGRAMMATIC_GUARD_MS
    );
    state.hasRenderedRows = true;
    els.timelineCanvas.innerHTML = htmlRows.join('');
    cleanupDetachedScrollTimers(false);
    state.pendingNewNodeIds.clear();
    state.pendingNewBranchIds.clear();
    bindRowEvents();

    const shiftedRunningItems = [];
    const stagedEls = [];
    const stagedBranchIds = new Set();
    let postEntries = [];
    if (preRowPosMap.size > 0 && els.timelineStage && typeof els.timelineStage.getBoundingClientRect === 'function') {
      const postStageRect = els.timelineStage.getBoundingClientRect();
      const postRowEls = [...(els.timelineCanvas.querySelectorAll?.('.tl-row') || [])];
      postEntries = [];
      for (const rEl of postRowEls) {
        const k = getTimelineRowKey(rEl);
        const rr = rEl.getBoundingClientRect?.();
        if (!k || !rr) continue;
        const postTop = rr.top - postStageRect.top;
        const rowType = rEl.dataset?.rowType || '';
        const status = rEl.dataset?.status || '';
        const branchId = rEl.dataset?.branchId || '';
        const preInfo = preRowPosMap.get(k) || null;
        postEntries.push({ el: rEl, key: k, postTop, rowType, status, branchId, preInfo });
        if (
          rowType === 'branch' &&
          status === 'running' &&
          preInfo &&
          postTop - preInfo.top > 4
        ) {
          const activeBr = branchId ? getActiveBranchAnim(branchId, renderNow) : null;
          if (activeBr?.type === 'dispatch-run') {
            const brAvatarOff = Number.isFinite(activeBr.avatarOffsetMs)
              ? activeBr.avatarOffsetMs
              : CHOREO_TIMING.dispatchAvatarOffsetMs;
            if (activeBr.elapsed < brAvatarOff) continue;
          }
          shiftedRunningItems.push({
            el: rEl,
            key: k,
            branchId,
            shiftY: postTop - preInfo.top,
            postTop
          });
        }
      }
      if (shiftedRunningItems.length > 0) {
        const movingKeys = new Set(shiftedRunningItems.map((x) => x.key).filter(Boolean));
        const maxShiftedFinalTop = Math.max(...shiftedRunningItems.map((x) => x.postTop));
        for (const pe of postEntries) {
          if (movingKeys.has(pe.key) || pe.postTop >= maxShiftedFinalTop) continue;
          const isNewIntruder = !pe.preInfo;
          const isEarlyMovedUp = Boolean(pe.preInfo && pe.preInfo.top > pe.postTop + 4);
          if (isNewIntruder || isEarlyMovedUp) {
            pe.el.classList?.add?.('is-shift-staging');
            stagedEls.push(pe.el);
            if (pe.rowType === 'branch' && pe.branchId) {
              stagedBranchIds.add(pe.branchId);
            }
          }
        }
      }
    }

    const startShiftChoreography = (cameraLeadMs, shiftDurMs) => {
      if (drawRaf) {
        cancelAnimationFrame(drawRaf);
        drawRaf = 0;
      }
      const shiftEpoch = ++shiftRuntime.epoch;
      const shiftStartAt = renderNow + cameraLeadMs;
      const shiftEndAt = shiftStartAt + shiftDurMs;
      shiftRuntime.active = true;
      shiftRuntime.startAtMs = shiftStartAt;
      shiftRuntime.endAtMs = shiftEndAt;
      shiftRuntime.items = shiftedRunningItems;
      shiftRuntime.stagedEls = stagedEls;
      shiftRuntime.stagedBranchIds = stagedBranchIds;
      shiftRuntime.movingBranchIds = new Set(shiftedRunningItems.map((x) => x.branchId).filter(Boolean));
      shiftRuntime.svgTargets.clear();

      drawGitGraphSvg();

      for (const item of shiftRuntime.items) {
        applyShiftOffsetToItem(item, -item.shiftY);
      }

      const runShiftLoop = () => {
        const stepFrame = () => {
          shiftRuntime.rafId = 0;
          if (!shiftRuntime.active || shiftRuntime.epoch !== shiftEpoch) return;
          if (safeDiag(() => window.AgyTimelineDiag?.isReplayPaused?.())) return;
          const curNow = nowMs();
          const rawT = Math.min(1, Math.max(0, (curNow - shiftStartAt) / shiftDurMs));
          const eased = 1 - Math.pow(1 - rawT, 3);
          for (const item of shiftRuntime.items) {
            applyShiftOffsetToItem(item, -item.shiftY * (1 - eased));
          }
          if (rawT >= 1) {
            finishShiftAnim(shiftEpoch);
            return;
          }
          let reenteredSync = false;
          let isInsideSchedule = true;
          shiftRuntime.rafId = requestAnimationFrame(() => {
            if (isInsideSchedule) {
              reenteredSync = true;
              return;
            }
            stepFrame();
          });
          isInsideSchedule = false;
          if (reenteredSync) {
            shiftRuntime.rafId = 0;
            finishShiftAnim(shiftEpoch);
          }
        };
        let reenteredSync = false;
        let isInsideSchedule = true;
        shiftRuntime.rafId = requestAnimationFrame(() => {
          if (isInsideSchedule) {
            reenteredSync = true;
            return;
          }
          stepFrame();
        });
        isInsideSchedule = false;
        if (reenteredSync) {
          shiftRuntime.rafId = 0;
          finishShiftAnim(shiftEpoch);
        }
      };

      const scheduleShiftStartOrLoop = () => {
        if (!shiftRuntime.active || shiftRuntime.epoch !== shiftEpoch) return;
        if (safeDiag(() => window.AgyTimelineDiag?.isReplayPaused?.())) return;
        const curNow = nowMs();
        if (shiftStartAt > curNow) {
          if (shiftRuntime.wakeTimer) {
            clearTimeout(shiftRuntime.wakeTimer);
            shiftRuntime.wakeTimer = 0;
          }
          shiftRuntime.wakeTimer = setTimeout(() => {
            shiftRuntime.wakeTimer = 0;
            if (!shiftRuntime.active || shiftRuntime.epoch !== shiftEpoch) return;
            if (safeDiag(() => window.AgyTimelineDiag?.isReplayPaused?.())) return;
            runShiftLoop();
          }, scaleReplayDelay(Math.max(8, Math.round(shiftStartAt - curNow))));
        } else {
          runShiftLoop();
        }
      };

      shiftRuntime.resumeFn = scheduleShiftStartOrLoop;
      scheduleShiftStartOrLoop();
    };

    const shiftDurMs = shiftedRunningItems.length > 0
      ? Math.round(
          Math.max(
            CHOREO_TIMING.shiftDurMinMs,
            Math.min(CHOREO_TIMING.shiftDurMaxMs, 200 + Math.max(...shiftedRunningItems.map((x) => x.shiftY)) * 1.4)
          )
        )
      : 0;

    if (scrollMode === 'smooth' && isTimelineVisibleForScroll() && !reducedMotion) {
      const postMetrics = getTimelineScrollMetrics();
      const lockedTop = Math.min(prevTop, postMetrics.maxScrollTop);
      const deltaScroll = Math.max(0, postMetrics.maxScrollTop - lockedTop);
      let isBottomCushionAbsorbed = false;
      if (!isRevealScroll && !scrollRuntime.autoScrolling && deltaScroll > 0 && deltaScroll <= BOTTOM_CUSHION_MAX_ABSORB_PX) {
        const cushion = getLastVisibleRowCushionState(BOTTOM_CUSHION_MIN_BREATHING_PX);
        if (cushion.measurable && cushion.comfortable) {
          isBottomCushionAbsorbed = true;
        }
      }
      let scrollDurMs = 0;
      if (!isBottomCushionAbsorbed && deltaScroll > CHOREO_TIMING.scrollDeltaThresholdPx) {
        if (maxScrollDurMs > 0) {
          const minReveal = Math.min(maxScrollDurMs, CHOREO_TIMING.revealScrollMinMs);
          scrollDurMs = Math.round(
            Math.min(maxScrollDurMs, Math.max(minReveal, minReveal + deltaScroll * 1.1))
          );
        } else {
          scrollDurMs = computeChoreoScrollDurMs(deltaScroll);
        }
      }
      let priorFlowEndAt = isRevealScroll
        ? (shiftRuntime.active ? shiftRuntime.endAtMs : 0)
        : getActiveFlowEndAtMs(renderNow, {
            maxBatchId: choreoBatchId > 0 ? choreoBatchId - 1 : Infinity,
            excludeBatchId: choreoBatchId,
            includeShift: true
          });
      const scrollRemainMs = getRemainingAutoScrollMs();
      if (scrollRemainMs > 0) {
        priorFlowEndAt = Math.max(priorFlowEndAt, renderNow + scrollRemainMs);
      }
      const waitBeforeScrollMs = priorFlowEndAt > renderNow ? Math.ceil(priorFlowEndAt - renderNow) : 0;
      const ownScrollLeadMs = scrollDurMs > 0 ? scrollDurMs + CHOREO_TIMING.scrollSettlePauseMs : 0;
      const cameraLeadMs = waitBeforeScrollMs + ownScrollLeadMs;
      let hasBatchMergeReturn = false;
      let hasBatchNonMergeEntry = false;
      if (choreoBatchId > 0) {
        for (const entry of state.nodeAnimLedger.values()) {
          if (entry?.batchId === choreoBatchId) {
            hasBatchNonMergeEntry = true;
            break;
          }
        }
        if (!hasBatchNonMergeEntry) {
          for (const entry of state.preworkLateAnimLedger.values()) {
            if (entry?.batchId === choreoBatchId) {
              hasBatchNonMergeEntry = true;
              break;
            }
          }
        }
        if (!hasBatchNonMergeEntry) {
          for (const entry of state.branchAnimLedger.values()) {
            if (!entry || entry.batchId !== choreoBatchId) continue;
            if (entry.type === 'merge-return') hasBatchMergeReturn = true;
            else {
              hasBatchNonMergeEntry = true;
              break;
            }
          }
        }
      }
      const isMergeOnlyBatch = hasBatchMergeReturn && !hasBatchNonMergeEntry;
      const baseCameraLeadMs = isMergeOnlyBatch ? ownScrollLeadMs : cameraLeadMs;
      const shiftBaseWaitMs = isMergeOnlyBatch ? 0 : waitBeforeScrollMs;
      const shiftLeadMs = shiftDurMs > 0
        ? (shiftBaseWaitMs + (scrollDurMs > 0 ? Math.min(ownScrollLeadMs, 750) : 0))
        : 0;
      const shiftFinishRelMs = shiftDurMs > 0
        ? (shiftLeadMs + shiftDurMs + CHOREO_TIMING.shiftPostSettleMs)
        : 0;
      const batchLeadMs = shiftDurMs > 0
        ? Math.max(baseCameraLeadMs, shiftFinishRelMs)
        : baseCameraLeadMs;

      if (choreoBatchId > 0 && batchLeadMs > 0) {
        stampBatchScrollLead(choreoBatchId, batchLeadMs, renderNow);
      }

      if (waitBeforeScrollMs > 0) {
        if (!scrollRuntime.autoScrolling) {
          scrollRuntime.programmaticGuardUntil = Math.max(
            scrollRuntime.programmaticGuardUntil,
            Date.now() + PROGRAMMATIC_GUARD_MS
          );
          els.timelineScroll.scrollTop = lockedTop;
          scrollRuntime.lastScrollTop = lockedTop;
        }
        if (!isBottomCushionAbsorbed && deltaScroll > 0) {
          enqueueDeferredScroll({
            runAtMs: priorFlowEndAt,
            targetTop: postMetrics.maxScrollTop,
            durMs: scrollDurMs,
            batchId: choreoBatchId,
            convEpoch: state.convEpoch,
            modeEpoch: state.modeEpoch,
            syncEpoch: scrollRuntime.syncEpoch
          });
        } else if (isBottomCushionAbsorbed) {
          updateJumpLatestBtn();
        }
      } else if (scrollDurMs > 0) {
        scrollRuntime.programmaticGuardUntil = Math.max(
          scrollRuntime.programmaticGuardUntil,
          Date.now() + PROGRAMMATIC_GUARD_MS
        );
        els.timelineScroll.scrollTop = lockedTop;
        scrollRuntime.lastScrollTop = lockedTop;
        animateTimelineScrollTo(lockedTop, postMetrics.maxScrollTop, scrollDurMs);
      } else if (isBottomCushionAbsorbed) {
        scrollRuntime.programmaticGuardUntil = Math.max(
          scrollRuntime.programmaticGuardUntil,
          Date.now() + PROGRAMMATIC_GUARD_MS
        );
        els.timelineScroll.scrollTop = lockedTop;
        scrollRuntime.lastScrollTop = lockedTop;
        updateJumpLatestBtn();
      } else {
        scrollTimelineToBottom('instant');
      }

      if (shiftedRunningItems.length > 0) {
        startShiftChoreography(shiftLeadMs, shiftDurMs);
      } else {
        scheduleDrawSvg();
      }
    } else {
      if (shiftedRunningItems.length > 0) {
        if (choreoBatchId > 0) {
          stampBatchScrollLead(choreoBatchId, shiftDurMs + CHOREO_TIMING.shiftPostSettleMs, renderNow);
        }
        startShiftChoreography(0, shiftDurMs);
      } else {
        scheduleDrawSvg();
      }
      if (scrollMode === 'instant' || scrollMode === 'smooth') {
        schedulePostRenderScroll(scrollMode);
      } else if (scrollMode === 'restore') {
        const normalizedRestoreTop = Math.max(0, Number(restoreScrollTop) || 0);
        if (els.timelineScroll && isTimelineVisibleForScroll()) {
          const { maxScrollTop } = getTimelineScrollMetrics();
          const targetTop = Math.min(normalizedRestoreTop, maxScrollTop);
          scrollRuntime.programmaticGuardUntil = Math.max(
            scrollRuntime.programmaticGuardUntil,
            Date.now() + PROGRAMMATIC_GUARD_MS
          );
          els.timelineScroll.scrollTop = targetTop;
          scrollRuntime.lastScrollTop = targetTop;
          state.pendingRestoreScrollTop = null;
        } else {
          state.pendingRestoreScrollTop = normalizedRestoreTop;
        }
        updateJumpLatestBtn();
      } else {
        if (els.timelineScroll && isTimelineVisibleForScroll()) {
          const metricsAfterKeep = getTimelineScrollMetrics();
          if (prevTop > 0 && metricsAfterKeep.scrollTop === 0) {
            const clampedTop = Math.min(prevTop, metricsAfterKeep.maxScrollTop);
            scrollRuntime.programmaticGuardUntil = Math.max(
              scrollRuntime.programmaticGuardUntil,
              Date.now() + PROGRAMMATIC_GUARD_MS
            );
            els.timelineScroll.scrollTop = clampedTop;
            scrollRuntime.lastScrollTop = clampedTop;
          }
          const keepSeq = ++scrollRuntime.syncEpoch;
          requestAnimationFrame(() => {
            if (keepSeq !== scrollRuntime.syncEpoch || scrollRuntime.autoScrolling) return;
            const m = getTimelineScrollMetrics();
            if (!m.canMeasure) return;
            const nearBottom = isWithinStickyBottom(m);
            state.pinnedToBottom = nearBottom;
            if (nearBottom) state.hasUnseenUpdates = false;
            updateJumpLatestBtn();
          });
        } else {
          updateJumpLatestBtn();
        }
      }
    }
    safeDiag(() => window.AgyTimelineDiag?.recordRenderFrame?.({
      convId: state.activeConvId || timeline.id || '',
      nowMs: renderNow,
      shiftActive: shiftedRunningItems.length > 0 || shiftRuntime.active,
      postEntries,
      canvasEl: els.timelineCanvas,
      timeline
    }));
    scheduleRingRetractCleanup();
    scheduleChoreoRevealTimer(renderNow);
  }

  function svgEl(tag, attrs = {}, text = null) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) el.setAttribute(k, String(v));
    }
    if (text !== null) el.textContent = text;
    return el;
  }

  function symmetricSCurveBezier(x0, y0, x1, y1, k = SYMMETRIC_S_K) {
    const c = (y1 - y0) * k;
    return {
      p0: { x: x0, y: y0 },
      p1: { x: x0, y: y0 + c },
      p2: { x: x1, y: y1 - c },
      p3: { x: x1, y: y1 }
    };
  }

  function bezierToD(b) {
    const f = (n) => Number(n.toFixed(2));
    return `M ${f(b.p0.x)} ${f(b.p0.y)} C ${f(b.p1.x)} ${f(b.p1.y)}, ${f(b.p2.x)} ${f(b.p2.y)}, ${f(b.p3.x)} ${f(b.p3.y)}`;
  }

  function makeSymmetricSCurve(x0, y0, x1, y1, k = SYMMETRIC_S_K) {
    return bezierToD(symmetricSCurveBezier(x0, y0, x1, y1, k));
  }

  function splitCubicBezierAt(b, t) {
    const lerp = (a, c) => ({ x: a.x + (c.x - a.x) * t, y: a.y + (c.y - a.y) * t });
    const q0 = lerp(b.p0, b.p1);
    const q1 = lerp(b.p1, b.p2);
    const q2 = lerp(b.p2, b.p3);
    const r0 = lerp(q0, q1);
    const r1 = lerp(q1, q2);
    const s = lerp(r0, r1);
    return {
      left: { p0: b.p0, p1: q0, p2: r0, p3: s },
      right: { p0: s, p1: r1, p2: q2, p3: b.p3 }
    };
  }

  function sliceCubicBezier(b, t0 = 0.08, t1 = 0.92) {
    const { right } = splitCubicBezierAt(b, t0);
    const u = (t1 - t0) / (1 - t0);
    return splitCubicBezierAt(right, u).left;
  }

  function drawBlockedCross(layer, x, y, isCompact = false) {
    const r = isCompact ? 6.5 : 9;
    const d = isCompact ? 2.5 : 3.5;
    const sw = isCompact ? 1.65 : 2;
    const g = svgEl('g', { class: 'svg-blocked-cross' });
    g.appendChild(svgEl('circle', {
      cx: x,
      cy: y,
      r,
      fill: 'var(--blocked)'
    }));
    g.appendChild(svgEl('path', {
      d: `M ${x - d} ${y - d} L ${x + d} ${y + d} M ${x + d} ${y - d} L ${x - d} ${y + d}`,
      stroke: '#ffffff',
      'stroke-width': sw,
      'stroke-linecap': 'round'
    }));
    layer.appendChild(g);
    return g;
  }

  function drawForkRing(layer, x, y, color) {
    const el = svgEl('circle', {
      cx: x,
      cy: y,
      r: 3.5,
      fill: color,
      class: 'svg-external-el svg-fork-dot'
    });
    layer.appendChild(el);
    return el;
  }

  function drawMergeDot(layer, x, y, color) {
    const el = svgEl('circle', {
      cx: x,
      cy: y,
      r: 3.5,
      fill: color,
      class: 'svg-merge-dot'
    });
    layer.appendChild(el);
    return el;
  }

  function addSvgClass(el, clsName) {
    if (!el || !clsName) return;
    const prev = typeof el.getAttribute === 'function' ? el.getAttribute('class') : el.attrs?.class;
    const tokens = String(prev || '').split(/\s+/).filter(Boolean);
    if (!tokens.includes(clsName)) {
      tokens.push(clsName);
      if (typeof el.setAttribute === 'function') {
        el.setAttribute('class', tokens.join(' '));
      }
    }
    el.classList?.add?.(clsName);
  }

  function computeCubicBezierArcLen(bez, samples = 24) {
    if (!bez?.p0 || !bez?.p1 || !bez?.p2 || !bez?.p3) return 0;
    let len = 0;
    let prevX = bez.p0.x;
    let prevY = bez.p0.y;
    for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      const mt = 1 - t;
      const x =
        mt * mt * mt * bez.p0.x +
        3 * mt * mt * t * bez.p1.x +
        3 * mt * t * t * bez.p2.x +
        t * t * t * bez.p3.x;
      const y =
        mt * mt * mt * bez.p0.y +
        3 * mt * mt * t * bez.p1.y +
        3 * mt * t * t * bez.p2.y +
        t * t * t * bez.p3.y;
      len += Math.hypot(x - prevX, y - prevY);
      prevX = x;
      prevY = y;
    }
    return len;
  }

  function computeFlowDurFromPx(pxLen, isDrawer) {
    const px = Math.max(0, Number(pxLen) || 0);
    const speed = isDrawer ? CHOREO_TIMING.flowSpeedDrawerPxPerSec : CHOREO_TIMING.flowSpeedWidePxPerSec;
    const minMs = isDrawer ? CHOREO_TIMING.flowDurDrawerMinMs : CHOREO_TIMING.flowDurWideMinMs;
    const maxMs = isDrawer ? CHOREO_TIMING.flowDurDrawerMaxMs : CHOREO_TIMING.flowDurWideMaxMs;
    const rawMs = (px / speed) * 1000;
    return Math.round(Math.max(minMs, Math.min(maxMs, rawMs)));
  }

  function rawSvgLen(el, fallback = 12) {
    let rawLen = NaN;
    if (el && typeof el.getTotalLength === 'function') {
      try {
        rawLen = Number(el.getTotalLength());
      } catch {
        rawLen = NaN;
      }
    }
    return Number.isFinite(rawLen) && rawLen > 0 ? rawLen : Math.max(1, fallback);
  }

  function measureSvgPathLen(el, fallback = 48) {
    let rawLen = NaN;
    if (el && typeof el.getTotalLength === 'function') {
      try {
        rawLen = Number(el.getTotalLength());
      } catch {
        rawLen = NaN;
      }
    }
    const base = Number.isFinite(rawLen) && rawLen > 0 ? rawLen : fallback;
    return Math.max(12, Math.ceil(base));
  }

  function animateSvgStrokeDraw(el) {
    if (!el || typeof el.getTotalLength !== 'function') return;
    try {
      const len = Math.ceil(el.getTotalLength());
      if (!Number.isFinite(len) || len <= 0) return;
      el.style?.setProperty?.('--draw-len', String(len));
      addSvgClass(el, 'svg-line-draw');
    } catch {
      // ignore unmeasurable SVG elements
    }
  }

  function buildMergedEntryPathD(bez, tx, targetY) {
    const f = (n) => Number(n.toFixed(2));
    const base = bezierToD(bez);
    if (Number.isFinite(targetY) && targetY > bez.p3.y + 1) {
      return `${base} L ${f(tx)} ${f(targetY)}`;
    }
    return base;
  }

  function applyTimedStrokeDraw(
    el,
    { durMs = 360, delayMs = 0, startRatio = 0, leftBezierD = '', rightBezierD = '', ease = '', fallbackLen = 48 } = {}
  ) {
    if (!el) return;
    const len = measureSvgPathLen(el, fallbackLen);
    let effectiveRatio = Number(startRatio) || 0;
    if (leftBezierD && rightBezierD && typeof el.getTotalLength === 'function') {
      try {
        const rawTotal = Number(el.getTotalLength());
        const lLen = Number(svgEl('path', { d: leftBezierD }).getTotalLength?.());
        const rLen = Number(svgEl('path', { d: rightBezierD }).getTotalLength?.());
        if (
          Number.isFinite(rawTotal) && rawTotal > 0 &&
          Number.isFinite(lLen) && lLen > 0 &&
          Number.isFinite(rLen) && rLen > 0 &&
          Math.abs(lLen - rawTotal) > 0.5
        ) {
          effectiveRatio = lLen / (lLen + rLen);
        }
      } catch {
        // Fallback to parameter ratio if SVG path measurement fails
      }
    }
    const clampedRatio = Math.max(0, Math.min(0.85, effectiveRatio));
    const drawFrom = Math.max(1, Number((len * (1 - clampedRatio)).toFixed(2)));
    el.style?.setProperty?.('--draw-len', String(len));
    el.style?.setProperty?.('--draw-from', String(drawFrom));
    el.style?.setProperty?.('--draw-dur', `${Math.max(1, Math.round(durMs))}ms`);
    el.style?.setProperty?.('--draw-delay', `${Math.round(delayMs)}ms`);
    if (ease) {
      el.style?.setProperty?.('--flow-ease', ease);
    }
    el.setAttribute?.('data-flow-anim', '1');
    addSvgClass(el, 'svg-flow-draw');
  }

  function applyFlowPop(el, { durMs = 160, delayMs = 0 } = {}) {
    if (!el) return;
    el.style?.setProperty?.('--flow-dur', `${Math.max(40, Math.round(durMs))}ms`);
    el.style?.setProperty?.('--flow-delay', `${Math.round(delayMs)}ms`);
    el.setAttribute?.('data-flow-anim', '1');
    addSvgClass(el, 'svg-flow-pop');
  }

  function applyFlowFade(el, { durMs = 450, delayMs = 0 } = {}) {
    if (!el) return;
    el.style?.setProperty?.('--flow-dur', `${Math.max(40, Math.round(durMs))}ms`);
    el.style?.setProperty?.('--flow-delay', `${Math.round(delayMs)}ms`);
    el.setAttribute?.('data-flow-anim', '1');
    addSvgClass(el, 'svg-flow-fade');
  }

  function appendFlowLeaderDot(
    layer,
    pathD,
    { durMs = 360, delayMs = 0, ease = '', isDrawer = false, auraFill = '', arriveExpand = false } = {}
  ) {
    if (!layer || !pathD) return null;
    const safePath = String(pathD).replace(/"/g, '');
    const durStr = `${Math.max(1, Math.round(durMs))}ms`;
    const delayStr = `${Math.round(delayMs)}ms`;
    const expandCls = arriveExpand ? ' is-arrive-expand' : '';
    const auraR = isDrawer ? 6 : 8;
    const coreR = isDrawer ? 2.4 : 3.2;

    const aura = svgEl('circle', {
      cx: 0,
      cy: 0,
      r: auraR,
      fill: auraFill || 'var(--running-pulse-glow)',
      'pointer-events': 'none',
      class: `svg-flow-head-aura svg-flow-head-dot${expandCls}`,
      'data-flow-anim': '1',
      'data-flow-head-layer': 'aura'
    });
    const core = svgEl('circle', {
      cx: 0,
      cy: 0,
      r: coreR,
      fill: 'url(#agy-flow-head-core-grad)',
      'pointer-events': 'none',
      class: `svg-flow-head-core svg-flow-head-dot${expandCls}`,
      'data-flow-anim': '1',
      'data-flow-head-layer': 'core'
    });
    for (const el of [aura, core]) {
      el.style?.setProperty?.('--flow-path', `path("${safePath}")`);
      el.style?.setProperty?.('--flow-dur', durStr);
      el.style?.setProperty?.('--flow-delay', delayStr);
      if (ease) {
        el.style?.setProperty?.('--flow-ease', ease);
      }
      layer.appendChild(el);
    }
    return core;
  }

  function appendArrivalBloom(layer, cx, cy, { durMs = 280, delayMs = 0, isDrawer = false, auraFill = '' } = {}) {
    if (!layer) return null;
    const bloom = svgEl('circle', {
      cx: Number(cx.toFixed(2)),
      cy: Number(cy.toFixed(2)),
      r: isDrawer ? 6 : 8,
      fill: auraFill || 'var(--running-pulse-glow)',
      'pointer-events': 'none',
      class: 'svg-arrival-bloom',
      'data-flow-anim': '1'
    });
    bloom.style?.setProperty?.('--flow-dur', `${Math.max(40, Math.round(durMs))}ms`);
    bloom.style?.setProperty?.('--flow-delay', `${Math.round(delayMs)}ms`);
    layer.appendChild(bloom);
    return bloom;
  }

  function appendMergeImpactRipple(layer, cx, cy, { durMs = 260, delayMs = 0, isDrawer = false } = {}) {
    if (!layer) return null;
    const ripple = svgEl('circle', {
      cx: Number(cx.toFixed(2)),
      cy: Number(cy.toFixed(2)),
      r: isDrawer ? 3.5 : 4.2,
      fill: 'none',
      stroke: 'var(--running-tip-ripple)',
      'stroke-width': isDrawer ? 1.2 : 1.5,
      class: 'svg-merge-impact-ripple',
      'data-flow-anim': '1'
    });
    ripple.style?.setProperty?.('--flow-dur', `${Math.max(40, Math.round(durMs))}ms`);
    ripple.style?.setProperty?.('--flow-delay', `${Math.round(delayMs)}ms`);
    layer.appendChild(ripple);
    return ripple;
  }

  function computePhaseDelayStr(anchorMs, durMs, staggerMs, now, branchId = '') {
    const safeDur = Math.max(200, Math.round(durMs));
    if (now < state.pulseEpoch) {
      state.pulseEpoch = now;
    }
    if (Number.isFinite(anchorMs)) {
      if (anchorMs - now > MAX_PULSE_ANCHOR_LEAD_MS) {
        if (branchId) state.branchPulseAnchors.delete(branchId);
      } else if (now < anchorMs) {
        return `${Math.round(anchorMs - now)}ms`;
      } else {
        const phase = ((now - anchorMs) % safeDur + safeDur) % safeDur;
        return `-${Math.round(phase)}ms`;
      }
    }
    const base = now - state.pulseEpoch - staggerMs;
    const phase = ((base % safeDur) + safeDur) % safeDur;
    return `-${Math.round(phase)}ms`;
  }

  function appendBranchSvg(
    svg,
    tag,
    attrs,
    { animateDraw = false } = {}
  ) {
    const el = svgEl(tag, attrs);
    svg.appendChild(el);
    if (animateDraw) {
      animateSvgStrokeDraw(el);
    }
    return el;
  }

  function createHandoffGradient(defs, id, x1, y1, x2, y2, fromColor, toColor) {
    let gx2 = x2;
    let gy2 = y2;
    if (Math.abs(gx2 - x1) < 0.5 && Math.abs(gy2 - y1) < 0.5) {
      gy2 = y1 + 1;
    }
    const grad = svgEl('linearGradient', {
      id,
      gradientUnits: 'userSpaceOnUse',
      x1: Number(x1.toFixed(2)),
      y1: Number(y1.toFixed(2)),
      x2: Number(gx2.toFixed(2)),
      y2: Number(gy2.toFixed(2))
    });
    grad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': fromColor }));
    grad.appendChild(svgEl('stop', { offset: '26%', 'stop-color': fromColor }));
    grad.appendChild(svgEl('stop', { offset: '76%', 'stop-color': toColor }));
    grad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': toColor }));
    defs.appendChild(grad);
    return `url(#${id})`;
  }

  function syncBubbleOverlayPositions(rowInfos, waveMap, rowByNodeId, stageRect, now = nowMs()) {
    if (!isBubbleContextActive()) {
      clearBubbleOverlay();
      return;
    }
    if (bubbleRuntime.entries.size === 0 || !stageRect) return;
    const branchInfoMap = new Map();
    for (const r of rowInfos) {
      if (r.rowType === 'branch' && r.branchId) {
        branchInfoMap.set(r.branchId, r);
      }
    }
    const stageW = stageRect.width || 320;
    const reducedMotion = prefersReducedMotion();
    const visibleLayouts = [];
    for (const [key, entry] of [...bubbleRuntime.entries.entries()]) {
      if (entry.anchorType === 'branch') {
        const liveBrInfo = branchInfoMap.get(entry.targetId);
        if (liveBrInfo?.status === 'running') {
          if (entry.queuedDeliver || entry.pendingUpdate) {
            entry.queuedDeliver = null;
            entry.pendingUpdate = null;
            if (entry.nextTimer) { clearTimeout(entry.nextTimer); entry.nextTimer = 0; }
            if (entry.kind !== 'deliver' && entry.shown && !entry.fadeTimer && !entry.isFadingOut && !entry.isHovered) {
              scheduleBubbleDismissTimers(entry, { resetHold: false, now });
            }
          }
          if (entry.kind === 'deliver') {
            removeBubbleEntry(key);
            continue;
          }
        }
      }

      if (!entry.shown && entry.syncChoreo && !reducedMotion) {
        const desiredShowAtMs = computeDesiredBubbleShowAtMs(entry.syncChoreo, now);
        if (Number.isFinite(desiredShowAtMs)) {
          if (desiredShowAtMs <= now + 16) {
            entry.showAtMs = now;
            showFloatingBubbleEntry(entry, now);
          } else if (Math.abs(desiredShowAtMs - entry.showAtMs) > 15) {
            entry.showAtMs = desiredShowAtMs;
            armBubbleShowTimer(entry, now);
          }
        }
      }

      if (entry.shown && entry.pendingUpdate && !reducedMotion) {
        const desiredPendingAtMs = computeDesiredBubbleShowAtMs(entry.pendingUpdate.syncChoreo, now);
        if (Number.isFinite(desiredPendingAtMs) && Math.abs(desiredPendingAtMs - (entry.pendingUpdate.showAtMs || 0)) > 20) {
          entry.pendingUpdate.showAtMs = desiredPendingAtMs;
          scheduleQueuedBubbleNext(entry, entry.pendingUpdate, 'pendingUpdate', now);
        }
      }

      if (entry.shown && entry.queuedDeliver && !reducedMotion) {
        const ba = getActiveBranchAnim(entry.targetId, now);
        if (ba && ba.type === 'fast-roundtrip') {
          const effStart = getChoreoStartAt(ba);
          const delivOff = Number.isFinite(ba.impactOffsetMs)
            ? ba.impactOffsetMs
            : (Number.isFinite(ba.deliverAvatarOffsetMs) ? ba.deliverAvatarOffsetMs : CHOREO_TIMING.fastImpactOffsetMs);
          const desiredDeliverAtMs = Math.max(entry.shownAtMs + 450, effStart + delivOff + BUBBLE_QUIET_DELIVER_MS);
          if (Math.abs(desiredDeliverAtMs - (entry.queuedDeliver.showAtMs || 0)) > 20) {
            entry.queuedDeliver.showAtMs = desiredDeliverAtMs;
            scheduleQueuedBubbleNext(entry, entry.queuedDeliver, 'queuedDeliver', now);
          }
        }
      }

      if (!entry.shown || !entry.el) continue;

      let anchorBox = null;
      let cardBox = null;
      if (entry.anchorType === 'branch') {
        const brInfo = branchInfoMap.get(entry.targetId);
        if (!brInfo) {
          removeBubbleEntry(key);
          continue;
        }
        anchorBox = brInfo.anchor || brInfo.rowBox;
        cardBox = brInfo.cardBox || null;
      } else if (entry.anchorType === 'fork') {
        const wave = waveMap.get(entry.targetId);
        const bucket = rowByNodeId.get(entry.targetId);
        const forkRow = wave?.forkRow || bucket?.forkRow || bucket?.mainRow || null;
        if (!forkRow) {
          removeBubbleEntry(key);
          continue;
        }
        anchorBox = forkRow.axis || forkRow.rowBox;
        cardBox = forkRow.preworkBox || bucket?.mainRow?.preworkBox || null;
      } else if (entry.anchorType === 'merge') {
        const wave = waveMap.get(entry.targetId);
        const mergeRow = wave?.mergeRow || null;
        if (!mergeRow) {
          removeBubbleEntry(key);
          continue;
        }
        anchorBox = mergeRow.axis || mergeRow.rowBox;
      }

      if (!anchorBox) continue;
      const layout = computeBubbleAnchorLayout(anchorBox, cardBox, stageW);
      entry.el.style.maxWidth = `${layout.maxWidth}px`;
      entry.el.style.minWidth = '';
      const size = measureBubbleSize(entry, layout.maxWidth);
      const baseTop = Math.max(size.height + 6, layout.top);
      visibleLayouts.push({ entry, left: layout.left, top: baseTop, maxWidth: layout.maxWidth, minWidth: 0, width: size.width, height: size.height });
    }

    visibleLayouts.sort((a, b) => a.top - b.top);
    for (let i = visibleLayouts.length - 2; i >= 0; i--) {
      const upper = visibleLayouts[i];
      const lower = visibleLayouts[i + 1];
      const xOverlap = !(upper.left + upper.width < lower.left || lower.left + lower.width < upper.left);
      const upperBottomNeeded = (lower.top - lower.height) - BUBBLE_STACK_GAP_PX;
      if (xOverlap && upper.top > upperBottomNeeded) {
        upper.top = Math.max(upper.height + 6, upperBottomNeeded);
      }
    }

    for (const item of visibleLayouts) {
      const { entry, left, top, maxWidth, width, height } = item;
      entry.el.style.left = `${left}px`;
      entry.el.style.top = `${top}px`;
      entry.el.style.maxWidth = `${maxWidth}px`;
      entry.el.style.minWidth = '';
      entry.hasPositioned = true;
      entry.rect = { left, top: top - height, right: left + width, bottom: top };
    }

    if (bubbleRuntime.hoveredRowEl) {
      applyBubbleHoverYield(bubbleRuntime.hoveredRowEl);
    }
  }

  // ═══ §8 SVG 协作轨线与动画绘制 ═══
  function drawGitGraphSvg() {
    const svg = els.graphSvg;
    const stage = els.timelineStage;
    if (!svg || !stage) return;
    svg.innerHTML = '';

    const rawRows = [...els.timelineCanvas.querySelectorAll('.tl-row')];
    if (rawRows.length === 0) {
      state.pendingSvgLineDraw = false;
      return;
    }

    const shouldDrawNewLines = state.pendingSvgLineDraw;
    state.pendingSvgLineDraw = false;

    const stageRect = stage.getBoundingClientRect();
    const isDrawer = document.body?.classList?.contains('is-drawer-mode');
    const isWide = !isDrawer && window.innerWidth >= 760;

    const boxOf = (el, { unscaled = false } = {}) => {
      const r = el.getBoundingClientRect();
      const cx = r.left - stageRect.left + r.width / 2;
      const cy = r.top - stageRect.top + r.height / 2;
      let w = r.width;
      let h = r.height;
      if (unscaled) {
        const ow = Number(el.offsetWidth);
        const oh = Number(el.offsetHeight);
        if (Number.isFinite(ow) && ow > 0) w = ow;
        if (Number.isFinite(oh) && oh > 0) h = oh;
      }
      return {
        cx,
        cy,
        left: cx - w / 2,
        right: cx + w / 2,
        top: cy - h / 2,
        bottom: cy + h / 2,
        r: w / 2
      };
    };

    const preworkByParent = new Map();
    const branchMetaById = new Map();
    for (const nd of (state.activeTimeline?.nodes || [])) {
      const brs = Array.isArray(nd?.branches) ? nd.branches : [];
      for (let origIdx = 0; origIdx < brs.length; origIdx++) {
        const b = brs[origIdx];
        if (!b?.id) continue;
        const effMs = Number.isFinite(b?.completedMs)
          ? b.completedMs
          : (Number.isFinite(b?.startMs) && b?.durationSec !== null && b?.durationSec !== undefined && Number.isFinite(Number(b.durationSec))
            ? b.startMs + Number(b.durationSec) * 1000
            : null);
        const dur = (b?.durationSec !== null && b?.durationSec !== undefined && Number.isFinite(Number(b.durationSec)))
          ? Number(b.durationSec)
          : null;
        branchMetaById.set(b.id, {
          origIdx,
          completedStep: Number.isSafeInteger(b?.completedStepIndex) ? b.completedStepIndex : null,
          completedMs: effMs,
          durationSec: dur
        });
      }
    }
    const waveMap = new Map();
    const ensureWave = (parentId) => {
      if (!waveMap.has(parentId)) {
        waveMap.set(parentId, {
          parentId,
          forkRow: null,
          mergeRow: null,
          checkpointRows: [],
          items: []
        });
      }
      return waveMap.get(parentId);
    };

    const rowInfos = rawRows.map((rowEl, domIdx) => {
      const rowType = rowEl.dataset.rowType || '';
      const parentId = rowEl.dataset.parentId || '';
      const isShiftStaging = Boolean(rowEl.classList?.contains?.('is-shift-staging'));
      const rowBox = boxOf(rowEl);

      if (rowType === 'main' || rowType === 'thinking' || rowType === 'wave_checkpoint') {
        const axisEl = rowEl.querySelector('.wing-axis .rail-avatar, .wing-axis .rail-dot-noise, .wing-axis .rail-dot-dialogue');
        const preworkCard = (rowType === 'main' && rowEl.dataset.rowRole === 'prework') ? rowEl.querySelector('.main-card') : null;
        const pBox = preworkCard ? boxOf(preworkCard) : null;
        if (pBox && parentId) preworkByParent.set(parentId, pBox);
        const cpBranches = rowType === 'wave_checkpoint'
          ? String(rowEl.dataset.checkpointBranches || '').split(',').map((s) => s.trim()).filter(Boolean)
          : [];
        const info = {
          el: rowEl,
          domIdx,
          rowType,
          parentId,
          rowId: rowEl.dataset.rowId || '',
          checkpointId: rowType === 'wave_checkpoint' ? (rowEl.dataset.checkpointId || rowEl.dataset.rowId || '') : '',
          checkpointState: rowType === 'wave_checkpoint' ? (rowEl.dataset.checkpointState || '') : '',
          checkpointBranches: cpBranches,
          kind: rowEl.dataset.kind || (rowType === 'thinking' ? 'thinking' : (rowType === 'wave_checkpoint' ? 'checkpoint' : '')),
          hlGroup: rowEl.dataset.hlGroup || (rowEl.dataset.kind === 'user' || rowEl.dataset.kind === 'dialogue' ? 'discussion' : 'planner'),
          color: rowEl.dataset.color || 'var(--brand-gemini)',
          isNew: rowEl.classList.contains('is-newly-added'),
          isShiftStaging,
          rowBox,
          axis: axisEl ? boxOf(axisEl, { unscaled: true }) : null,
          preworkBox: pBox
        };
        if (rowType === 'wave_checkpoint' && parentId) {
          ensureWave(parentId).checkpointRows.push(info);
        }
        return info;
      }

      if (rowType === 'fork') {
        const axisEl = rowEl.querySelector('.wing-axis-dispatch .rail-avatar, .wing-axis-dispatch .drawer-fork-anchor');
        const info = {
          el: rowEl,
          domIdx,
          rowType,
          parentId,
          rowId: rowEl.dataset.rowId || '',
          kind: 'fork',
          hlGroup: rowEl.dataset.hlGroup || 'external',
          color: rowEl.dataset.color || 'var(--brand-gemini)',
          isNew: rowEl.classList.contains('is-newly-added'),
          isShiftStaging,
          mainConcurrent: rowEl.dataset.mainConcurrent === '1',
          allSolidBlocked: rowEl.dataset.allBlocked === '1',
          hasRunningInWave: rowEl.dataset.hasRunning === '1',
          rowBox,
          axis: axisEl ? boxOf(axisEl, { unscaled: true }) : null,
          preworkBox: preworkByParent.get(parentId) || null
        };
        if (parentId) ensureWave(parentId).forkRow = info;
        return info;
      }

      if (rowType === 'merge') {
        const axisEl = rowEl.querySelector('.wing-axis-receive .rail-avatar, .wing-axis-receive .tl-merge-anchor, .wing-axis-receive .drawer-merge-anchor');
        const info = {
          el: rowEl,
          domIdx,
          rowType,
          parentId,
          rowId: parentId,
          mergeBranches: String(rowEl.dataset.mergeBranches || '').split(',').map((s) => s.trim()).filter(Boolean),
          kind: 'merge',
          hlGroup: rowEl.dataset.hlGroup || 'external',
          color: rowEl.dataset.color || 'var(--brand-gemini)',
          isNew: rowEl.classList.contains('is-newly-added'),
          isShiftStaging,
          rowBox,
          axis: axisEl ? boxOf(axisEl, { unscaled: true }) : null
        };
        if (parentId) ensureWave(parentId).mergeRow = info;
        return info;
      }

      if (rowType === 'branch') {
        const target = rowEl.querySelector('.branch-node-avatar, .branch-ack-avatar, .branch-blocked-anchor');
        const botTarget = rowEl.querySelector('.branch-deliver-avatar');
        const cardEl = rowEl.querySelector('.branch-card');
        const info = {
          el: rowEl,
          domIdx,
          rowType,
          parentId,
          isBundle: false,
          branchId: rowEl.dataset.branchId || '',
          laneIdx: Number(rowEl.dataset.laneIndex ?? 0) || 0,
          isLastCompleted: rowEl.dataset.lastCompleted === '1',
          isNew: rowEl.classList.contains('is-newly-added'),
          isShiftStaging,
          status: rowEl.dataset.status || 'ok',
          color: rowEl.dataset.color || 'var(--brand-subagent)',
          rowBox,
          anchor: target ? boxOf(target, { unscaled: true }) : null,
          botAnchor: botTarget ? boxOf(botTarget, { unscaled: true }) : null,
          cardBox: cardEl ? boxOf(cardEl) : null
        };
        if (parentId && info.anchor) ensureWave(parentId).items.push(info);
        return info;
      }

      if (rowType === 'bundle') {
        const bundleEl = rowEl.querySelector('.branch-bundle-item') || rowEl;
        const target = rowEl.querySelector('.bundle-badge');
        const cardEl = rowEl.querySelector('.bundle-card');
        const info = {
          el: rowEl,
          domIdx,
          rowType,
          parentId,
          isBundle: true,
          branchId: `bundle-${parentId}`,
          laneIdx: Number(rowEl.dataset.laneIndex ?? bundleEl.dataset?.laneIndex ?? 0) || 0,
          hiddenCount: Number(bundleEl.dataset?.hiddenCount ?? 0) || 0,
          isNew: false,
          isShiftStaging,
          status: 'bundle',
          color: 'var(--subtrack-color)',
          rowBox,
          anchor: target ? boxOf(target, { unscaled: true }) : null,
          botAnchor: null,
          cardBox: cardEl ? boxOf(cardEl) : null
        };
        if (parentId && info.anchor) ensureWave(parentId).items.push(info);
        return info;
      }

      return { el: rowEl, domIdx, rowType, parentId, isShiftStaging, rowBox, axis: null };
    });

    const axisRows = rowInfos.filter((r) => r.axis && !r.isShiftStaging);
    if (axisRows.length === 0) return;

    const firstAxisRow = axisRows[0];
    const spineX = firstAxisRow.axis.cx;
    const spineStartY = firstAxisRow.preworkBox
      ? Math.min(firstAxisRow.axis.cy, firstAxisRow.preworkBox.top + 20)
      : firstAxisRow.axis.cy;
    const lastAxisRow = axisRows[axisRows.length - 1];

    // 5-layer SVG order: guide -> spine -> rail -> curve(halo + stroke) -> anchor
    const defs = svgEl('defs');
    const guideLayer = svgEl('g', { class: 'svg-guide-layer' });
    const spineLayer = svgEl('g', { class: 'svg-spine-layer' });
    const railLayer = svgEl('g', { class: 'svg-rail-layer' });
    const curveLayer = svgEl('g', { class: 'svg-curve-layer' });
    const curveHaloGroup = svgEl('g', { class: 'svg-curve-halo-group' });
    const curveStrokeGroup = svgEl('g', { class: 'svg-curve-stroke-group' });
    curveLayer.appendChild(curveHaloGroup);
    curveLayer.appendChild(curveStrokeGroup);
    const anchorLayer = svgEl('g', { class: 'svg-anchor-layer' });
    svg.appendChild(defs);
    svg.appendChild(guideLayer);
    svg.appendChild(spineLayer);
    svg.appendChild(railLayer);
    svg.appendChild(curveLayer);
    svg.appendChild(anchorLayer);

    const spineToneColor = 'var(--spine-grad-mid, #6366f1)';
    const SPINE_BELT_W = isDrawer ? 0 : (isWide ? 16 : 12);
    const SPINE_CORE_W = isDrawer ? 1.75 : (isWide ? 3.5 : 3);
    const BRANCH_BELT_W = isDrawer ? 0 : (isWide ? 10 : 8);
    const BRANCH_CORE_W = isDrawer ? 1.5 : (isWide ? 2.6 : 2.2);
    const CURVE_W = isDrawer ? 1.5 : (isWide ? 2.4 : 2.2);
    const HALO_W = Number((CURVE_W + (isDrawer ? 2.6 : 3.4)).toFixed(2));
    const STD_ARC_H = isDrawer ? 26 : 38;
    const RETURN_OPACITY = isDrawer ? 0.9 : 0.92;
    const SUSPEND_W = isDrawer ? 1.25 : 1.8;
    const IDLE_W = isDrawer ? 1 : 1.5;
    const entryStopGap = isDrawer ? 2 : 3;
    const dashPattern = isDrawer ? '4 3.5' : '6 5';
    const prefersReducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    const now = nowMs();
    pruneExpiredBranchAnims(now);

    const rowByNodeId = new Map();
    for (const r of rowInfos) {
      const id = (r.rowType === 'main' || r.rowType === 'thinking' || r.rowType === 'wave_checkpoint')
        ? r.rowId
        : (r.rowType === 'fork' ? r.parentId : '');
      if (!id) continue;
      if (!rowByNodeId.has(id)) rowByNodeId.set(id, { mainRow: null, forkRow: null });
      const bucket = rowByNodeId.get(id);
      if (r.rowType === 'main' || r.rowType === 'thinking' || r.rowType === 'wave_checkpoint') bucket.mainRow = r;
      else if (r.rowType === 'fork') bucket.forkRow = r;
    }

    const syncRowDomTiming = (el, entry, curNow = now) => {
      if (!el || !entry) return;
      const effStart = getChoreoStartAt(entry);
      if (Number.isFinite(effStart)) {
        el.style?.setProperty?.('--flow-elapsed', `${Math.round(curNow - effStart)}ms`);
      }
      if (Number.isFinite(entry.avatarOffsetMs)) {
        el.style?.setProperty?.('--avatar-offset', `${Math.round(entry.avatarOffsetMs)}ms`);
      }
      if (Number.isFinite(entry.deliverAvatarOffsetMs)) {
        el.style?.setProperty?.('--deliver-avatar-offset', `${Math.round(entry.deliverAvatarOffsetMs)}ms`);
      }
      if (Number.isFinite(entry.cardOffsetMs)) {
        el.style?.setProperty?.('--card-offset', `${Math.round(entry.cardOffsetMs)}ms`);
      }
      if (Number.isFinite(entry.forkRevealOffsetMs)) {
        el.style?.setProperty?.('--fork-reveal-offset', `${Math.round(entry.forkRevealOffsetMs)}ms`);
      }
    };

    const syncOwnBranchesToNode = (nodeId, rawNodeEntry) => {
      if (!nodeId || !rawNodeEntry) return;
      const relForkLead = rawNodeEntry.hasRealText
        ? (Number.isFinite(rawNodeEntry.forkRevealOffsetMs) ? rawNodeEntry.forkRevealOffsetMs : CHOREO_TIMING.preworkForkLeadMs)
        : (Number.isFinite(rawNodeEntry.forkSpineDurMs) ? rawNodeEntry.forkSpineDurMs + 10 : CHOREO_TIMING.forkOnlyLeadMs);
      for (const [bid, bEntry] of state.branchAnimLedger.entries()) {
        if (!bEntry || bEntry.parentNodeId !== nodeId || !bEntry.waitForOwnNodeFork) continue;
        bEntry.ownForkLeadMs = relForkLead;
        bEntry.sameBatchWaitMs = (rawNodeEntry.sameBatchWaitMs || 0) + relForkLead;
        if (Number.isFinite(rawNodeEntry.minStartAtMs)) {
          bEntry.minStartAtMs = rawNodeEntry.minStartAtMs;
        }
        if (bEntry.type === 'dispatch-run') {
          const avOff = Number.isFinite(bEntry.avatarOffsetMs) ? bEntry.avatarOffsetMs : CHOREO_TIMING.dispatchAvatarOffsetMs;
          state.branchPulseAnchors.set(bid, getChoreoStartAt(bEntry) + avOff);
        }
        const bRow = rowInfos.find((r) => r.rowType === 'branch' && r.branchId === bid);
        if (bRow?.el) {
          syncRowDomTiming(bRow.el, bEntry, now);
          if (bEntry.type === 'dispatch-run') {
            const ringDelay = computePhaseDelayStr(
              state.branchPulseAnchors.get(bid),
              CHOREO_TIMING.ringSpinDurMs,
              0,
              now,
              bid
            );
            bRow.el.style?.setProperty?.('--ag-ring-delay', ringDelay);
          }
        }
      }
    };

    const syncNodeRelayFromPrev = (nodeId, rawNodeEntry, bucket) => {
      if (!nodeId || !rawNodeEntry?.waitForPrevNodeId) return false;
      const prevEntry = state.nodeAnimLedger.get(rawNodeEntry.waitForPrevNodeId);
      if (!prevEntry || prevEntry.handoffFromThinking) return false;
      const prevCardOff = Number.isFinite(prevEntry.cardOffsetMs)
        ? prevEntry.cardOffsetMs
        : CHOREO_TIMING.nodeCardOffsetMs;
      const prevReadyAt = getChoreoStartAt(prevEntry) + prevCardOff + 100;
      if (!Number.isFinite(prevReadyAt)) return false;
      let changed = false;
      if (prevEntry.batchId && prevEntry.batchId === rawNodeEntry.batchId) {
        const floorWait = Number.isFinite(rawNodeEntry.baseSameBatchWaitMs) ? rawNodeEntry.baseSameBatchWaitMs : 0;
        const neededWait = Math.max(0, Math.round(prevReadyAt - rawNodeEntry.startedAt - (rawNodeEntry.scrollLeadMs || 0)));
        const nextWait = Math.max(floorWait, neededWait);
        if (nextWait !== (rawNodeEntry.sameBatchWaitMs || 0)) {
          rawNodeEntry.sameBatchWaitMs = nextWait;
          changed = true;
        }
      } else {
        const baseMin = Number.isFinite(rawNodeEntry.baseMinStartAtMs) ? rawNodeEntry.baseMinStartAtMs : -Infinity;
        const nextMin = Math.max(baseMin, prevReadyAt);
        if (Number.isFinite(nextMin) && nextMin !== (Number.isFinite(rawNodeEntry.minStartAtMs) ? rawNodeEntry.minStartAtMs : -Infinity)) {
          rawNodeEntry.minStartAtMs = nextMin;
          changed = true;
        }
      }
      if (!changed) return false;
      if (nodeId === '__live_thinking__') {
        const avOff = Number.isFinite(rawNodeEntry.avatarOffsetMs) ? rawNodeEntry.avatarOffsetMs : CHOREO_TIMING.nodeAvatarOffsetMs;
        const thinkPulseAnchor = getChoreoStartAt(rawNodeEntry) + avOff;
        state.branchPulseAnchors.set(nodeId, thinkPulseAnchor);
        if (bucket?.mainRow?.el) {
          const ringDelay = computePhaseDelayStr(thinkPulseAnchor, CHOREO_TIMING.ringSpinDurMs, 0, now);
          bucket.mainRow.el.style?.setProperty?.('--ag-ring-delay', ringDelay);
          applyThinkingDotDelaysToEl(bucket.mainRow.el, thinkPulseAnchor, now);
        }
      }
      syncRowDomTiming(bucket?.mainRow?.el, rawNodeEntry, now);
      syncRowDomTiming(bucket?.forkRow?.el, rawNodeEntry, now);
      syncOwnBranchesToNode(nodeId, rawNodeEntry);
      return true;
    };

    if (!prefersReducedMotion) {
      for (let i = 0; i < axisRows.length; i++) {
        const nextRow = axisRows[i];
        const prevRow = i > 0 ? axisRows[i - 1] : null;
        const segY1 = prevRow ? prevRow.axis.cy : spineStartY;
        const segY2 = nextRow.axis.cy;
        const segLenPx = Math.max(0, segY2 - segY1);
        const nodeId = nextRow.rowId || nextRow.parentId || '';
        const rawNodeEntry = (nodeId && (nextRow.rowType === 'main' || nextRow.rowType === 'thinking' || nextRow.rowType === 'wave_checkpoint' || nextRow.rowType === 'fork'))
          ? state.nodeAnimLedger.get(nodeId)
          : null;
        if (!rawNodeEntry) continue;

        const bucket = rowByNodeId.get(nodeId) || {};
        syncNodeRelayFromPrev(nodeId, rawNodeEntry, bucket);
        if (!rawNodeEntry.geomLocked) {
          if (nextRow.rowType === 'main' || nextRow.rowType === 'thinking' || nextRow.rowType === 'wave_checkpoint' || rawNodeEntry.hasRealText) {
            const effectiveSegLenPx = nextRow.rowType === 'wave_checkpoint'
              ? (isDrawer ? 24 : 36)
              : segLenPx;
            const spineDurMs = computeFlowDurFromPx(effectiveSegLenPx, isDrawer);
            const avatarOffsetMs = Math.max(0, spineDurMs - CHOREO_TIMING.flowArrivalLeadMs);
            const isPostMergeThinking = Boolean(
              nextRow.rowType === 'thinking' &&
              nodeId === '__live_thinking__' &&
              (
                rawNodeEntry.waitForBatchImpact ||
                (Array.isArray(rawNodeEntry.waitForPrevParentIds) && rawNodeEntry.waitForPrevParentIds.length > 0) ||
                prevRow?.rowType === 'merge'
              )
            );
            const cardAfterAvatarMs = (nextRow.rowType === 'wave_checkpoint' || isPostMergeThinking)
              ? CHOREO_TIMING.compactNodeCardAfterAvatarMs
              : CHOREO_TIMING.nodeCardAfterAvatarMs;
            const cardOffsetMs = avatarOffsetMs + cardAfterAvatarMs;
            rawNodeEntry.spineDurMs = spineDurMs;
            rawNodeEntry.avatarOffsetMs = avatarOffsetMs;
            rawNodeEntry.cardOffsetMs = cardOffsetMs;
            if (rawNodeEntry.hasRealText && rawNodeEntry.hasBranches) {
              rawNodeEntry.forkRevealOffsetMs = cardOffsetMs + 60;
              rawNodeEntry.forkSegDurMs = 240;
            }
            rawNodeEntry.durationMs = Math.max(
              cardOffsetMs + CHOREO_TIMING.nodeCardDurMs + 100,
              rawNodeEntry.hasBranches ? (rawNodeEntry.forkRevealOffsetMs || CHOREO_TIMING.forkSpineDurMs) + 450 : 0
            );
            rawNodeEntry.geomLocked = true;
            if (
              (nextRow.rowType === 'thinking' && nodeId === '__live_thinking__') ||
              (nextRow.rowType === 'wave_checkpoint' && nextRow.checkpointState === 'waiting')
            ) {
              const thinkPulseAnchor = getChoreoStartAt(rawNodeEntry) + avatarOffsetMs;
              state.branchPulseAnchors.set(nodeId, thinkPulseAnchor);
              if (bucket.mainRow?.el) {
                const ringDelay = computePhaseDelayStr(thinkPulseAnchor, CHOREO_TIMING.ringSpinDurMs, 0, now);
                bucket.mainRow.el.style?.setProperty?.('--ag-ring-delay', ringDelay);
                applyThinkingDotDelaysToEl(bucket.mainRow.el, thinkPulseAnchor, now);
              }
            }
            syncRowDomTiming(bucket.mainRow?.el, rawNodeEntry, now);
            syncRowDomTiming(bucket.forkRow?.el, rawNodeEntry, now);
            syncOwnBranchesToNode(nodeId, rawNodeEntry);
          } else if (nextRow.rowType === 'fork' && !rawNodeEntry.hasRealText) {
            const forkSpineDurMs = computeFlowDurFromPx(segLenPx, isDrawer);
            rawNodeEntry.forkSpineDurMs = forkSpineDurMs;
            rawNodeEntry.forkRevealOffsetMs = forkSpineDurMs;
            rawNodeEntry.durationMs = Math.max(rawNodeEntry.durationMs, forkSpineDurMs + 450);
            rawNodeEntry.geomLocked = true;
            syncRowDomTiming(bucket.forkRow?.el, rawNodeEntry, now);
            syncOwnBranchesToNode(nodeId, rawNodeEntry);
          }
        } else if (
          nextRow.rowType === 'fork' &&
          prevRow?.rowType === 'main' &&
          (prevRow.rowId || prevRow.parentId) === nodeId &&
          rawNodeEntry.hasRealText &&
          !rawNodeEntry.forkSegLocked
        ) {
          rawNodeEntry.forkSegDurMs = Math.min(260, computeFlowDurFromPx(segLenPx, isDrawer));
          rawNodeEntry.forkSegLocked = true;
        }
      }
    }

    let handoffGradSeq = 0;
    const makeGrad = (x1, y1, x2, y2, fromColor, toColor) =>
      createHandoffGradient(defs, `agy-handoff-grad-${++handoffGradSeq}`, x1, y1, x2, y2, fromColor, toColor);

    let flowHeadCoreReady = false;
    let flowHeadAuraSeq = 0;
    const flowHeadAuraMap = new Map();
    const ensureFlowHeadGrads = (tintColor) => {
      if (!flowHeadCoreReady) {
        flowHeadCoreReady = true;
        const coreGrad = svgEl('radialGradient', {
          id: 'agy-flow-head-core-grad',
          cx: '50%',
          cy: '50%',
          r: '50%'
        });
        for (const [offset, op] of [
          ['0%', '1'],
          ['42%', '0.92'],
          ['75%', '0.32'],
          ['100%', '0']
        ]) {
          coreGrad.appendChild(svgEl('stop', {
            offset,
            'stop-color': '#ffffff',
            'stop-opacity': op,
            class: 'svg-flow-head-core-stop'
          }));
        }
        defs.appendChild(coreGrad);
      }
      const key = String(tintColor || 'var(--running-pulse-glow)');
      if (flowHeadAuraMap.has(key)) return flowHeadAuraMap.get(key);
      const id = `agy-flow-head-aura-${++flowHeadAuraSeq}`;
      const auraGrad = svgEl('radialGradient', {
        id,
        cx: '50%',
        cy: '50%',
        r: '50%'
      });
      auraGrad.style?.setProperty?.('--flow-head-color', key);
      for (const [offset, op, stopCls] of [
        ['0%', '0.92', 'svg-flow-head-aura-stop-head'],
        ['32%', '0.56', 'svg-flow-head-aura-stop-mid'],
        ['66%', '0.18', 'svg-flow-head-aura-stop-tail'],
        ['100%', '0', 'svg-flow-head-aura-stop-tail']
      ]) {
        auraGrad.appendChild(svgEl('stop', {
          offset,
          'stop-color': key,
          'stop-opacity': op,
          class: stopCls
        }));
      }
      defs.appendChild(auraGrad);
      const fillUrl = `url(#${id})`;
      flowHeadAuraMap.set(key, fillUrl);
      return fillUrl;
    };

    const drawEnergyBeltLine = (
      layer,
      { x, y1, y2, stroke, beltWidth, coreWidth, beltClass, isRunning = false, animateDraw = false, trimTop = 0, trimBot = 0, flowDraw = null }
    ) => {
      if (y2 <= y1 + 0.5) return;
      if (beltWidth > 0) {
        const beltY1 = (trimTop > 0 && y2 - trimBot > y1 + trimTop + 1) ? y1 + trimTop : y1;
        const beltY2 = (trimBot > 0 && y2 - trimBot > beltY1 + 1) ? y2 - trimBot : y2;
        if (beltY2 > beltY1 + 0.5) {
          const beltEl = svgEl('line', {
            x1: x,
            y1: beltY1,
            x2: x,
            y2: beltY2,
            stroke,
            'stroke-width': beltWidth,
            'stroke-linecap': 'round',
            class: isRunning ? `${beltClass} svg-belt-running` : beltClass
          });
          layer.appendChild(beltEl);
          if (flowDraw) {
            applyTimedStrokeDraw(beltEl, {
              ...flowDraw,
              fallbackLen: Math.max(8, beltY2 - beltY1)
            });
          } else if (!isRunning && animateDraw) {
            animateSvgStrokeDraw(beltEl);
          }
        }
      }
      const coreEl = svgEl('line', {
        x1: x,
        y1,
        x2: x,
        y2,
        stroke,
        'stroke-width': coreWidth,
        'stroke-linecap': 'round'
      });
      layer.appendChild(coreEl);
      if (flowDraw) {
        applyTimedStrokeDraw(coreEl, {
          ...flowDraw,
          fallbackLen: Math.max(8, y2 - y1)
        });
      } else if (!isRunning && animateDraw) {
        animateSvgStrokeDraw(coreEl);
      }
    };

    const drawVerticalLifespanTrack = (layer, item, animateDraw) => {
      if (isDrawer || !item || !item.botAnchor || item.status === 'blocked') return;
      const yTop = item.anchor.bottom + 1;
      const yBot = item.botAnchor.top - 1;
      if (yBot <= yTop + 1) return;
      drawEnergyBeltLine(layer, {
        x: item.anchor.cx,
        y1: yTop,
        y2: yBot,
        stroke: item.color,
        beltWidth: BRANCH_BELT_W,
        coreWidth: BRANCH_CORE_W,
        beltClass: 'svg-branch-belt',
        isRunning: item.status === 'running',
        animateDraw
      });
    };

    const getExitBottomY = (item) => (item.botAnchor ? item.botAnchor.bottom + 1 : item.anchor.bottom + 1);

    const verticalRails = [];
    const pendingCurves = [];
    const realMergeDots = [];
    const waveEarliestRetStartByParent = new Map();

    const strokeAttrs = (colorVal, opacity = 1) => ({
      fill: 'none',
      stroke: colorVal,
      'stroke-width': CURVE_W,
      'stroke-linecap': 'round',
      'stroke-opacity': opacity,
      class: 'svg-branch-stroke'
    });

    const waveMaxImpactByParent = new Map();
    const batchMaxImpactByBatchId = new Map();
    const branchImpactAtById = new Map();
    const syncWaveTailLedgers = (parentId) => {
      if (!parentId || prefersReducedMotion) return;
      const waveImpactAt = waveMaxImpactByParent.get(parentId);
      if (Number.isFinite(waveImpactAt)) {
        const mEntry = state.mergeAnimLedger.get(parentId);
        if (mEntry) {
          const targetMergeStart = waveImpactAt + CHOREO_TIMING.mergePostImpactPauseMs;
          if (mEntry.waitForSameBatchWave) {
            mEntry.sameBatchWaitMs = Math.max(
              0,
              Math.round(targetMergeStart - mEntry.startedAt - (mEntry.scrollLeadMs || 0))
            );
          } else {
            mEntry.minStartAtMs = Number.isFinite(mEntry.minStartAtMs)
              ? Math.max(mEntry.minStartAtMs, targetMergeStart)
              : targetMergeStart;
          }
          const mWave = waveMap.get(parentId);
          syncRowDomTiming(mWave?.mergeRow?.el, mEntry, now);
        }
      }

      for (const [nId, nEntry] of state.nodeAnimLedger.entries()) {
        if (!nEntry) continue;
        let changed = false;
        if (
          nEntry.kind === 'checkpoint' &&
          Array.isArray(nEntry.waitForBranchIds) &&
          nEntry.waitForBranchIds.length > 0 &&
          (!nEntry.parentNodeId || nEntry.parentNodeId === parentId)
        ) {
          let cpImpactAt = NaN;
          for (const bid of nEntry.waitForBranchIds) {
            const bImp = branchImpactAtById.get(bid);
            if (Number.isFinite(bImp) && (!Number.isFinite(cpImpactAt) || bImp > cpImpactAt)) {
              cpImpactAt = bImp;
            }
          }
          if (Number.isFinite(cpImpactAt)) {
            const targetCpStart = cpImpactAt + CHOREO_TIMING.mergeNextNodePauseMs;
            if (nEntry.batchId && batchMaxImpactByBatchId.has(nEntry.batchId)) {
              const cpWaitMs = Math.max(
                0,
                Math.round(targetCpStart - nEntry.startedAt - (nEntry.scrollLeadMs || 0))
              );
              if (cpWaitMs !== nEntry.sameBatchWaitMs) {
                nEntry.baseSameBatchWaitMs = cpWaitMs;
                nEntry.sameBatchWaitMs = cpWaitMs;
                changed = true;
              }
            } else {
              const nextMin = Number.isFinite(nEntry.baseMinStartAtMs)
                ? Math.max(nEntry.baseMinStartAtMs, targetCpStart)
                : targetCpStart;
              if (nextMin !== nEntry.minStartAtMs) {
                nEntry.baseMinStartAtMs = nextMin;
                nEntry.minStartAtMs = nextMin;
                changed = true;
              }
            }
          }
        } else if (nEntry.waitForBatchImpact && nEntry.batchId && batchMaxImpactByBatchId.has(nEntry.batchId)) {
          const batchImpactAt = batchMaxImpactByBatchId.get(nEntry.batchId);
          const targetSameStart = batchImpactAt + CHOREO_TIMING.mergeNextNodePauseMs;
          const impactWaitMs = Math.max(
            0,
            Math.round(targetSameStart - nEntry.startedAt - (nEntry.scrollLeadMs || 0))
          );
          nEntry.baseSameBatchWaitMs = impactWaitMs;
          nEntry.sameBatchWaitMs = impactWaitMs;
          changed = true;
        }
        if (
          Array.isArray(nEntry.waitForPrevParentIds) &&
          nEntry.waitForPrevParentIds.includes(parentId) &&
          Number.isFinite(waveImpactAt)
        ) {
          const targetPrevStart = waveImpactAt + CHOREO_TIMING.mergeNextNodePauseMs;
          nEntry.baseMinStartAtMs = Number.isFinite(nEntry.baseMinStartAtMs)
            ? Math.max(nEntry.baseMinStartAtMs, targetPrevStart)
            : targetPrevStart;
          nEntry.minStartAtMs = Number.isFinite(nEntry.minStartAtMs)
            ? Math.max(nEntry.minStartAtMs, targetPrevStart)
            : targetPrevStart;
          changed = true;
        }
        if (!changed) continue;
        const nBucket = rowByNodeId.get(nId);
        if (
          nId === '__live_thinking__' ||
          (nEntry.kind === 'checkpoint' && nBucket?.mainRow?.checkpointState === 'waiting')
        ) {
          const avOff = Number.isFinite(nEntry.avatarOffsetMs) ? nEntry.avatarOffsetMs : CHOREO_TIMING.nodeAvatarOffsetMs;
          const thinkPulseAnchor = getChoreoStartAt(nEntry) + avOff;
          state.branchPulseAnchors.set(nId, thinkPulseAnchor);
          if (nBucket?.mainRow?.el) {
            const ringDelay = computePhaseDelayStr(thinkPulseAnchor, CHOREO_TIMING.ringSpinDurMs, 0, now);
            nBucket.mainRow.el.style?.setProperty?.('--ag-ring-delay', ringDelay);
            applyThinkingDotDelaysToEl(nBucket.mainRow.el, thinkPulseAnchor, now);
          }
        }
        syncRowDomTiming(nBucket?.mainRow?.el, nEntry, now);
        syncRowDomTiming(nBucket?.forkRow?.el, nEntry, now);
        syncOwnBranchesToNode(nId, nEntry);
      }
      for (const [nId, nEntry] of state.nodeAnimLedger.entries()) {
        if (!nEntry?.waitForPrevNodeId) continue;
        syncNodeRelayFromPrev(nId, nEntry, rowByNodeId.get(nId));
      }
    };

    // Pass 1: Collect branch vertical rails, draw straight rails/guides/anchors, queue symmetric S-curves
    for (const wave of waveMap.values()) {
      const forkInfo = wave.forkRow;
      if (!forkInfo || !forkInfo.axis || wave.items.length === 0) continue;

      const clusterId = wave.parentId;
      const guideClusterG = svgEl('g', { class: 'svg-cluster-group', 'data-cluster-id': clusterId });
      const railClusterG = svgEl('g', { class: 'svg-cluster-group', 'data-cluster-id': clusterId });
      const haloClusterG = svgEl('g', { class: 'svg-cluster-group', 'data-cluster-id': clusterId });
      const curveClusterG = svgEl('g', { class: 'svg-cluster-group', 'data-cluster-id': clusterId });
      const anchorClusterG = svgEl('g', { class: 'svg-cluster-group', 'data-cluster-id': clusterId });
      guideLayer.appendChild(guideClusterG);
      railLayer.appendChild(railClusterG);
      curveHaloGroup.appendChild(haloClusterG);
      curveStrokeGroup.appendChild(curveClusterG);
      anchorLayer.appendChild(anchorClusterG);

      const yFork = isDrawer ? forkInfo.axis.cy : (forkInfo.axis.bottom + 1);
      if (isDrawer) {
        const forkRingEl = drawForkRing(anchorClusterG, spineX, forkInfo.axis.cy, spineToneColor);
        const forkNodeAnim = prefersReducedMotion ? null : getActiveNodeAnim(wave.parentId, now);
        if (forkNodeAnim) {
          const defaultForkPopOffset = (forkNodeAnim.hasRealText && forkInfo.preworkBox)
            ? CHOREO_TIMING.preworkForkLeadMs
            : CHOREO_TIMING.forkSpineDurMs;
          const forkPopOffset = Number.isFinite(forkNodeAnim.forkRevealOffsetMs)
            ? forkNodeAnim.forkRevealOffsetMs
            : defaultForkPopOffset;
          if (forkNodeAnim.elapsed < forkPopOffset + 180) {
            applyFlowPop(forkRingEl, { durMs: 180, delayMs: forkPopOffset - forkNodeAnim.elapsed });
          }
        }
      }

      const solidItems = wave.items.filter((it) => !it.isBundle);
      const bundleItem = wave.items.find((it) => it.isBundle);
      const hasAnyRunningInWave = Boolean(forkInfo.hasRunningInWave) || solidItems.some((s) => s.status === 'running');

      let lastCompletedIdx = -1;
      for (let i = solidItems.length - 1; i >= 0; i--) {
        if (solidItems[i].status !== 'blocked' && solidItems[i].status !== 'running') {
          lastCompletedIdx = i;
          break;
        }
      }

      const itemsByLane = new Map();
      for (let i = 0; i < solidItems.length; i++) {
        const it = solidItems[i];
        const lIdx = Math.max(0, Math.min(3, it.laneIdx || 0));
        if (!itemsByLane.has(lIdx)) itemsByLane.set(lIdx, []);
        itemsByLane.get(lIdx).push({ it, idx: i });
      }

      const nextSameLaneByBranchId = new Map();
      for (const laneEntries of itemsByLane.values()) {
        for (let eIdx = 0; eIdx + 1 < laneEntries.length; eIdx++) {
          nextSameLaneByBranchId.set(laneEntries[eIdx].it.branchId, laneEntries[eIdx + 1].it);
        }
      }

      // Precompute monotonic merge Y positions by true completion order while keeping DOM rows locked to origIdx.
      const precomputedMergeMap = new Map();
      const MIN_DOT_GAP = isDrawer ? 9 : 14;
      const MIN_CLUSTER_STEP = 4;
      const cpRowByBranchId = new Map();
      for (const cpRow of (wave.checkpointRows || [])) {
        for (const bid of (cpRow.checkpointBranches || [])) {
          if (bid) cpRowByBranchId.set(bid, cpRow);
        }
      }

      const sortCompletedSvgEntries = (arr) =>
        sortCompletedEntriesDeterministically(arr, ({ it, idx }) => {
          const meta = branchMetaById.get(it.branchId) || {};
          return {
            step: Number.isSafeInteger(meta.completedStep) ? meta.completedStep : null,
            ms: Number.isFinite(meta.completedMs) ? meta.completedMs : null,
            dur: Number.isFinite(meta.durationSec) ? meta.durationSec : null,
            liveSeq: it.branchId ? (state.branchLiveReturnSeqMap?.get(it.branchId)?.batchSeq ?? 0) : 0,
            isLast: it.isLastCompleted ? 1 : 0,
            origIdx: Number.isSafeInteger(meta.origIdx) ? meta.origIdx : idx
          };
        });

      const distributeCluster = (ys, metas, slotTopY, slotBottomY) => {
        if (metas.length < 2) return;
        const count = metas.length;
        let loFloor = Number.isFinite(slotTopY) ? slotTopY : -Infinity;
        for (let k = 0; k < count; k++) {
          if (metas[k].floorY > loFloor) loFloor = metas[k].floorY;
        }
        const hiY = Number.isFinite(slotBottomY)
          ? Math.max(loFloor, slotBottomY)
          : Math.max(ys[count - 1], loFloor + MIN_DOT_GAP * (count - 1));
        if (!Number.isFinite(hiY) || hiY <= loFloor) return;
        const maxStep = isDrawer ? 12 : 16;
        const step = Math.min(maxStep, Math.max(MIN_CLUSTER_STEP, (hiY - loFloor) / (count - 1)));
        const desiredStart = hiY - step * (count - 1);
        const startY = Math.max(loFloor, Math.min(ys[0], desiredStart));
        const actualStep = count > 1 ? Math.max(MIN_CLUSTER_STEP, (hiY - startY) / (count - 1)) : 0;
        for (let k = 0; k < count; k++) {
          const rawY = (k === count - 1 && metas[k].isWinner)
            ? slotBottomY
            : (startY + k * actualStep);
          ys[k] = Math.max(metas[k].floorY, Math.min(metas[k].laneCapY, rawY));
        }
      };

      const receiveY = wave.mergeRow?.axis
        ? (isDrawer ? wave.mergeRow.axis.cy : (wave.mergeRow.axis.top - 2))
        : NaN;
      const mergeBranchIdSet = new Set(wave.mergeRow?.mergeBranches || []);
      const canUseMergeBucket = Boolean(
        !hasAnyRunningInWave &&
        wave.mergeRow?.axis &&
        Number.isFinite(receiveY) &&
        mergeBranchIdSet.size > 0
      );

      // Anchor checkpoint-bound and final-merge-bound branches onto a shared co-point (zero split / zero pull-back).
      const cpBuckets = new Map();
      const mergeBucket = [];
      const unboundSolidItems = [];
      for (let i = 0; i < solidItems.length; i++) {
        const it = solidItems[i];
        const canBindReturn = it.status !== 'blocked' && it.status !== 'running' && !nextSameLaneByBranchId.has(it.branchId);
        const cpRow = canBindReturn ? (cpRowByBranchId.get(it.branchId) || null) : null;
        if (cpRow && cpRow.axis) {
          if (!cpBuckets.has(cpRow)) cpBuckets.set(cpRow, []);
          cpBuckets.get(cpRow).push({ it, idx: i });
        } else if (canBindReturn && canUseMergeBucket && mergeBranchIdSet.has(it.branchId)) {
          mergeBucket.push({ it, idx: i });
        } else {
          unboundSolidItems.push({ it, idx: i });
        }
      }

      for (const [cpRow, cpEntries] of cpBuckets.entries()) {
        const ordered = sortCompletedSvgEntries(cpEntries);
        const targetBottomY = cpRow.axis.cy - cpRow.axis.r - (isDrawer ? 12 : 14);
        let maxFloorY = -Infinity;
        for (const entry of ordered) {
          const it = entry.it;
          const exitY = isDrawer ? (it.anchor.bottom + 2) : getExitBottomY(it);
          const floorY = exitY + 5;
          if (floorY > maxFloorY) maxFloorY = floorY;
        }
        const sharedY = Math.max(maxFloorY, targetBottomY);
        for (const entry of ordered) {
          precomputedMergeMap.set(entry.it.branchId, {
            yMerge: sharedY,
            canMergeToReceive: false
          });
        }
      }

      if (mergeBucket.length > 0) {
        let maxFloorY = -Infinity;
        for (const entry of mergeBucket) {
          const it = entry.it;
          const exitY = isDrawer ? (it.anchor.bottom + 2) : getExitBottomY(it);
          const floorY = exitY + 5;
          if (floorY > maxFloorY) maxFloorY = floorY;
        }
        const sharedMergeY = Math.max(maxFloorY, receiveY);
        for (const entry of mergeBucket) {
          precomputedMergeMap.set(entry.it.branchId, {
            yMerge: sharedMergeY,
            canMergeToReceive: true
          });
        }
      }

      const slotGroups = [];
      for (let uIdx = 0; uIdx < unboundSolidItems.length; uIdx++) {
        const entry = unboundSolidItems[uIdx];
        const curIt = entry.it;
        if (slotGroups.length === 0) {
          slotGroups.push([entry]);
          continue;
        }
        const prevSlot = slotGroups[slotGroups.length - 1];
        const prevIt = prevSlot[prevSlot.length - 1].it;
        let hasSlotBreak = false;
        for (let rIdx = prevIt.domIdx + 1; rIdx < curIt.domIdx; rIdx++) {
          const midRow = rowInfos[rIdx];
          if (!midRow || midRow.parentId !== wave.parentId || (midRow.rowType !== 'branch' && midRow.rowType !== 'bundle')) {
            hasSlotBreak = true;
            break;
          }
        }
        if (hasSlotBreak) slotGroups.push([entry]);
        else prevSlot.push(entry);
      }

      for (let sIdx = 0; sIdx < slotGroups.length; sIdx++) {
        const slot = slotGroups[sIdx];
        const rawCompleted = slot.filter(({ it }) => it.status !== 'blocked' && it.status !== 'running');
        if (rawCompleted.length === 0) continue;
        const completedEntries = sortCompletedSvgEntries(rawCompleted);

        const slotHasMergeReceive = Boolean(
          !hasAnyRunningInWave &&
          wave.mergeRow?.axis &&
          Number.isFinite(receiveY) &&
          sIdx === slotGroups.length - 1
        );
        let receiveWinner = null;
        if (slotHasMergeReceive) {
          for (let k = completedEntries.length - 1; k >= 0; k--) {
            if (!nextSameLaneByBranchId.has(completedEntries[k].it.branchId)) {
              receiveWinner = completedEntries[k];
              break;
            }
          }
        }
        const slotMaxDomIdx = Math.max(...slot.map(({ it }) => it.domIdx));
        const afterSlotRow = rowInfos[slotMaxDomIdx + 1] || null;
        const slotMaxY = slotHasMergeReceive
          ? receiveY
          : (afterSlotRow ? (afterSlotRow.rowBox.top - 2) : Infinity);

        const metas = completedEntries.map((entry) => {
          const it = entry.it;
          const exitY = isDrawer ? (it.anchor.bottom + 2) : getExitBottomY(it);
          const cardBot = it.cardBox ? it.cardBox.bottom : (it.anchor.bottom + 24);
          const nextDomRow = rowInfos[it.domIdx + 1] || null;
          const nextSame = nextSameLaneByBranchId.get(it.branchId) || null;
          const nextDomLimit = nextDomRow ? (nextDomRow.rowBox.top - 2) : (cardBot + STD_ARC_H);
          const laneCapY = nextSame ? (nextSame.rowBox.top - 2) : Infinity;
          const floorY = exitY + 5;
          const naturalY = Math.max(floorY, Math.min(nextDomLimit, laneCapY, cardBot + (isDrawer ? 6 : 14)));
          return {
            entry,
            it,
            exitY,
            floorY,
            laneCapY,
            hasNextSameLane: Boolean(nextSame),
            naturalY,
            isWinner: entry === receiveWinner
          };
        });

        const ys = new Array(metas.length);
        for (let k = 0; k < metas.length; k++) {
          const m = metas[k];
          if (m.isWinner) {
            ys[k] = Math.max(m.floorY, receiveY);
          } else {
            const target = k === 0 ? m.naturalY : Math.max(m.naturalY, ys[k - 1] + MIN_DOT_GAP);
            ys[k] = Math.max(m.floorY, Math.min(m.laneCapY, target));
          }
        }

        // Evenly distribute compressed tail clusters when reverse-order or synchronous branches stack before a ceiling.
        if (metas.length >= 2) {
          let hasCompression = false;
          for (let k = 1; k < metas.length; k++) {
            if (ys[k] - ys[k - 1] < MIN_DOT_GAP - 0.5) {
              hasCompression = true;
              break;
            }
          }
          if (!hasCompression && Number.isFinite(slotMaxY)) {
            for (let k = 0; k < metas.length; k++) {
              if (!metas[k].hasNextSameLane && !metas[k].isWinner && ys[k] > slotMaxY + 0.5) {
                hasCompression = true;
                break;
              }
            }
          }
          if (hasCompression) {
            let clusterEnd = metas.length - 1;
            while (clusterEnd >= 0 && metas[clusterEnd].hasNextSameLane) clusterEnd--;
            if (clusterEnd >= 1) {
              let clusterStart = clusterEnd;
              while (clusterStart > 0 && !metas[clusterStart - 1].hasNextSameLane) {
                const needSpread = (ys[clusterStart] - ys[clusterStart - 1] < MIN_DOT_GAP - 0.5) ||
                  (Number.isFinite(slotMaxY) && ys[clusterStart] > slotMaxY + 0.5);
                if (!needSpread) break;
                clusterStart--;
              }
              const count = clusterEnd - clusterStart + 1;
              if (count >= 2) {
                let loFloor = clusterStart > 0 ? (ys[clusterStart - 1] + MIN_DOT_GAP) : -Infinity;
                if (slotHasMergeReceive && wave.mergeRow?.rowBox && clusterStart === 0) {
                  loFloor = Math.max(loFloor, wave.mergeRow.rowBox.top + 4);
                }
                for (let k = clusterStart; k <= clusterEnd; k++) {
                  if (metas[k].floorY > loFloor) loFloor = metas[k].floorY;
                }
                const hiY = metas[clusterEnd].isWinner
                  ? Math.max(metas[clusterEnd].floorY, receiveY)
                  : (Number.isFinite(slotMaxY)
                      ? Math.max(loFloor, slotMaxY)
                      : Math.max(ys[clusterEnd], loFloor + MIN_DOT_GAP * (count - 1)));
                if (Number.isFinite(hiY) && hiY > loFloor) {
                  const maxStep = isDrawer ? 12 : 16;
                  const step = Math.min(maxStep, Math.max(MIN_CLUSTER_STEP, (hiY - loFloor) / (count - 1)));
                  const desiredStart = hiY - step * (count - 1);
                  const startY = Math.max(loFloor, Math.min(ys[clusterStart], desiredStart));
                  const actualStep = count > 1 ? Math.max(MIN_CLUSTER_STEP, (hiY - startY) / (count - 1)) : 0;
                  for (let k = clusterStart; k <= clusterEnd; k++) {
                    const idxInCluster = k - clusterStart;
                    const rawY = k === clusterEnd && metas[k].isWinner
                      ? receiveY
                      : (startY + idxInCluster * actualStep);
                    ys[k] = Math.max(metas[k].floorY, Math.min(metas[k].laneCapY, rawY));
                  }
                }
              }
            }
          }
        }

        for (let k = 0; k < metas.length; k++) {
          precomputedMergeMap.set(metas[k].it.branchId, {
            yMerge: ys[k],
            canMergeToReceive: metas[k].isWinner
          });
        }
      }

      const pendingMergeRipples = new Map();
      const queueMergeRipple = (layer, yPos, delayMs) => {
        const rKey = `${wave.parentId}:${Math.round(yPos)}`;
        const prev = pendingMergeRipples.get(rKey);
        if (!prev || delayMs > prev.delayMs) {
          pendingMergeRipples.set(rKey, { layer, x: spineX, y: yPos, delayMs });
        }
      };

      for (const laneEntries of itemsByLane.values()) {
        for (let eIdx = 0; eIdx < laneEntries.length; eIdx++) {
          const { it, idx } = laneEntries[eIdx];
          const prevSameLane = eIdx > 0 ? laneEntries[eIdx - 1].it : null;
          const nextSameLane = eIdx + 1 < laneEntries.length ? laneEntries[eIdx + 1].it : null;
          const itAnimate = shouldDrawNewLines && (forkInfo.isNew || it.isNew);
          const isRunning = it.status === 'running';
          const isBlocked = it.status === 'blocked';
          const tx = it.anchor.cx;
          const branchAnim = prefersReducedMotion ? null : getActiveBranchAnim(it.branchId, now);
          const useLegacyDraw = itAnimate && !branchAnim;

          const gGuide = svgEl('g', { class: 'svg-branch-group', 'data-branch-id': it.branchId });
          const gRail = svgEl('g', { class: 'svg-branch-group', 'data-branch-id': it.branchId });
          const gHalo = svgEl('g', { class: 'svg-branch-group', 'data-branch-id': it.branchId });
          const gCurve = svgEl('g', { class: 'svg-branch-group', 'data-branch-id': it.branchId });
          const gAnchor = svgEl('g', { class: 'svg-branch-group', 'data-branch-id': it.branchId });
          guideClusterG.appendChild(gGuide);
          railClusterG.appendChild(gRail);
          haloClusterG.appendChild(gHalo);
          curveClusterG.appendChild(gCurve);
          anchorClusterG.appendChild(gAnchor);

          const shouldChainVertical = Boolean(
            prevSameLane &&
            prevSameLane.status === 'running' &&
            it.status === 'running'
          );
          let localForkY = yFork;
          if (prevSameLane && !shouldChainVertical) {
            if (Number.isFinite(prevSameLane._mergeY)) {
              localForkY = Math.max(yFork, prevSameLane._mergeY + 2);
            } else if (Number.isFinite(prevSameLane._runningEndY)) {
              localForkY = Math.max(yFork, prevSameLane._runningEndY + 2);
            } else {
              const prevBot = prevSameLane.cardBox ? prevSameLane.cardBox.bottom : prevSameLane.anchor.bottom;
              localForkY = Math.max(yFork, prevBot + 2);
            }
          }

          if (isBlocked) {
            const targetCrossY = it.anchor.cy - (isDrawer ? 6.5 : 9);
            const rawBlockedEntry = (!prefersReducedMotion && branchAnim?.type === 'dispatch-blocked' && branchAnim.prevStatus === 'absent')
              ? state.branchAnimLedger.get(it.branchId)
              : null;
            const fanEndPre = !shouldChainVertical
              ? Math.max(localForkY + 4, Math.min(localForkY + STD_ARC_H, targetCrossY))
              : localForkY;
            const bezPre = !shouldChainVertical
              ? symmetricSCurveBezier(spineX, localForkY, tx, fanEndPre, SYMMETRIC_S_K)
              : null;
            const blockedChainStartY = prevSameLane?._tailEndY ?? ((prevSameLane?.anchor?.bottom || localForkY) + 2);
            const blockedEntryPx = !shouldChainVertical
              ? computeCubicBezierArcLen(bezPre) + Math.max(0, targetCrossY - fanEndPre)
              : Math.max(0, targetCrossY - blockedChainStartY);
            if (rawBlockedEntry && !rawBlockedEntry.geomLocked) {
              const entryDurMs = computeFlowDurFromPx(blockedEntryPx, isDrawer);
              const crossOffsetMs = Math.max(0, entryDurMs - CHOREO_TIMING.flowArrivalLeadMs);
              const cardOffsetMs = crossOffsetMs + CHOREO_TIMING.flowCardAfterAvatarMs;
              rawBlockedEntry.entryDurMs = entryDurMs;
              rawBlockedEntry.crossOffsetMs = crossOffsetMs;
              rawBlockedEntry.cardOffsetMs = cardOffsetMs;
              rawBlockedEntry.durationMs = cardOffsetMs + CHOREO_TIMING.blockedCardDurMs + 100;
              rawBlockedEntry.geomLocked = true;
              syncRowDomTiming(it.el, rawBlockedEntry, now);
            }
            const activeBlockedAnim = prefersReducedMotion ? null : getActiveBranchAnim(it.branchId, now);
            const blockedEntryDur = Number.isFinite(activeBlockedAnim?.entryDurMs)
              ? activeBlockedAnim.entryDurMs
              : CHOREO_TIMING.blockedEntryDurMs;
            const blockedCrossOffset = Number.isFinite(activeBlockedAnim?.crossOffsetMs)
              ? activeBlockedAnim.crossOffsetMs
              : CHOREO_TIMING.blockedCrossOffsetMs;
            const blockedCardOffset = Number.isFinite(activeBlockedAnim?.cardOffsetMs)
              ? activeBlockedAnim.cardOffsetMs
              : CHOREO_TIMING.blockedCardOffsetMs;
            const blockedEntryFlow = Boolean(
              activeBlockedAnim?.type === 'dispatch-blocked' &&
              activeBlockedAnim.prevStatus === 'absent' &&
              activeBlockedAnim.elapsed < blockedEntryDur
            );
            let blockedRailTop = localForkY;
            if (!shouldChainVertical) {
              const fanEnd = fanEndPre;
              const bez = bezPre;
              if (blockedEntryFlow) {
                const mergedD = buildMergedEntryPathD(bez, tx, targetCrossY);
                pendingCurves.push({
                  branchId: it.branchId,
                  bezier: bez,
                  mergedPathD: mergedD,
                  gHalo,
                  gStroke: gCurve,
                  stroke: makeGrad(spineX, localForkY, tx, fanEnd, spineToneColor, 'var(--blocked)'),
                  opacity: 1,
                  extraClass: 'svg-flow-entry',
                  extraAttrs: { 'data-flow-anim': '1' },
                  flowDraw: {
                    durMs: blockedEntryDur,
                    delayMs: -activeBlockedAnim.elapsed,
                    ease: 'linear',
                    fallbackLen: Math.max(12, Math.ceil(blockedEntryPx)),
                    leaderLayer: gAnchor,
                    leaderPathD: mergedD,
                    leaderDurMs: blockedEntryDur,
                    leaderDelayMs: -activeBlockedAnim.elapsed,
                    leaderAuraFill: ensureFlowHeadGrads('var(--blocked)')
                  },
                  animateDraw: false
                });
              } else {
                pendingCurves.push({
                  branchId: it.branchId,
                  bezier: bez,
                  gHalo,
                  gStroke: gCurve,
                  stroke: makeGrad(spineX, localForkY, tx, fanEnd, spineToneColor, 'var(--blocked)'),
                  opacity: 1,
                  animateDraw: useLegacyDraw
                });
                if (targetCrossY > fanEnd + 1) {
                  appendBranchSvg(gRail, 'line', {
                    x1: tx,
                    y1: fanEnd,
                    x2: tx,
                    y2: targetCrossY,
                    ...strokeAttrs('var(--blocked)')
                  }, { animateDraw: useLegacyDraw });
                }
              }
              blockedRailTop = fanEnd;
            } else {
              const startY = blockedChainStartY;
              blockedRailTop = startY;
              if (targetCrossY > startY + 2) {
                appendBranchSvg(gRail, 'line', {
                  x1: tx,
                  y1: startY,
                  x2: tx,
                  y2: targetCrossY,
                  ...strokeAttrs('var(--blocked)')
                }, { animateDraw: useLegacyDraw });
              }
            }
            if (it.anchor.cy > blockedRailTop + 1) {
              verticalRails.push({ branchId: it.branchId, x: tx, y1: blockedRailTop, y2: it.anchor.cy });
            }
            const crossEl = drawBlockedCross(gAnchor, tx, it.anchor.cy, isDrawer);
            if (activeBlockedAnim?.type === 'dispatch-blocked') {
              if (activeBlockedAnim.prevStatus === 'running' && activeBlockedAnim.elapsed < CHOREO_TIMING.blockedCrossDurMs) {
                applyFlowPop(crossEl, {
                  durMs: CHOREO_TIMING.blockedCrossDurMs,
                  delayMs: -activeBlockedAnim.elapsed
                });
              } else if (
                activeBlockedAnim.prevStatus === 'absent' &&
                activeBlockedAnim.elapsed < blockedCrossOffset + CHOREO_TIMING.blockedCrossDurMs
              ) {
                applyFlowPop(crossEl, {
                  durMs: CHOREO_TIMING.blockedCrossDurMs,
                  delayMs: blockedCrossOffset - activeBlockedAnim.elapsed
                });
              }
            }
            if (it.cardBox && it.cardBox.left > tx + 10) {
              const guideEl = svgEl('line', {
                x1: tx + 8,
                y1: it.anchor.cy,
                x2: it.cardBox.left - 2,
                y2: it.anchor.cy,
                stroke: 'var(--blocked)',
                'stroke-width': 1,
                'stroke-opacity': 0.22,
                class: 'svg-branch-guide'
              });
              gGuide.appendChild(guideEl);
              if (
                activeBlockedAnim?.type === 'dispatch-blocked' &&
                activeBlockedAnim.prevStatus === 'absent' &&
                activeBlockedAnim.elapsed < blockedCardOffset + CHOREO_TIMING.blockedCardDurMs
              ) {
                applyFlowFade(guideEl, {
                  durMs: CHOREO_TIMING.blockedCardDurMs,
                  delayMs: blockedCardOffset - activeBlockedAnim.elapsed
                });
              }
            }
            continue;
          }

          const entryEndY = Math.max(localForkY + 4, it.anchor.top - entryStopGap);
          const entryFanEnd = !shouldChainVertical
            ? Math.max(localForkY + 4, Math.min(localForkY + STD_ARC_H, entryEndY))
            : localForkY;
          const entryBez = !shouldChainVertical
            ? symmetricSCurveBezier(spineX, localForkY, tx, entryFanEnd, SYMMETRIC_S_K)
            : null;
          const entryChainStartY = prevSameLane?._tailEndY ?? (prevSameLane ? getExitBottomY(prevSameLane) : localForkY);
          const entryGeomPx = !shouldChainVertical
            ? computeCubicBezierArcLen(entryBez) + Math.max(0, entryEndY - entryFanEnd)
            : Math.max(0, entryEndY - entryChainStartY);

          const rawNormEntry = !prefersReducedMotion ? state.branchAnimLedger.get(it.branchId) : null;
          if (rawNormEntry?.type === 'dispatch-run' && !rawNormEntry.geomLocked) {
            const entryDurMs = computeFlowDurFromPx(entryGeomPx, isDrawer);
            const avatarOffsetMs = Math.max(0, entryDurMs - CHOREO_TIMING.flowArrivalLeadMs);
            const cardOffsetMs = avatarOffsetMs + CHOREO_TIMING.flowCardAfterAvatarMs;
            rawNormEntry.entryDurMs = entryDurMs;
            rawNormEntry.avatarOffsetMs = avatarOffsetMs;
            rawNormEntry.cardOffsetMs = cardOffsetMs;
            rawNormEntry.durationMs = cardOffsetMs + CHOREO_TIMING.dispatchCardDurMs + 100;
            rawNormEntry.geomLocked = true;
            state.branchPulseAnchors.set(it.branchId, getChoreoStartAt(rawNormEntry) + avatarOffsetMs);
            syncRowDomTiming(it.el, rawNormEntry, now);
            if (it.el) {
              const ringDelay = computePhaseDelayStr(
                state.branchPulseAnchors.get(it.branchId),
                CHOREO_TIMING.ringSpinDurMs,
                0,
                now,
                it.branchId
              );
              it.el.style?.setProperty?.('--ag-ring-delay', ringDelay);
            }
          } else if (rawNormEntry?.type === 'fast-roundtrip' && !rawNormEntry.entryGeomLocked) {
            const entryDurMs = Number.isFinite(rawNormEntry.entryDurMs)
              ? rawNormEntry.entryDurMs
              : computeFlowDurFromPx(entryGeomPx, isDrawer);
            const avatarOffsetMs = Number.isFinite(rawNormEntry.avatarOffsetMs)
              ? rawNormEntry.avatarOffsetMs
              : Math.max(0, entryDurMs - CHOREO_TIMING.flowArrivalLeadMs);
            rawNormEntry.entryDurMs = entryDurMs;
            rawNormEntry.avatarOffsetMs = avatarOffsetMs;
            rawNormEntry.returnOffsetMs = entryDurMs + CHOREO_TIMING.fastReturnGapMs;
            rawNormEntry.entryGeomLocked = true;
            syncRowDomTiming(it.el, rawNormEntry, now);
          }

          const activeEntryAnim = prefersReducedMotion ? null : getActiveBranchAnim(it.branchId, now);
          const isShiftingRunning = Boolean(isRunning && shiftRuntime.active && shiftRuntime.movingBranchIds.has(it.branchId));
          const isStagedShift = Boolean(shiftRuntime.active && shiftRuntime.stagedBranchIds.has(it.branchId));
          const shiftFadeDelayMs = isStagedShift ? Math.max(0, shiftRuntime.endAtMs - now) : NaN;
          const entryFlowDur = activeEntryAnim?.type === 'dispatch-run'
            ? (Number.isFinite(activeEntryAnim.entryDurMs) ? activeEntryAnim.entryDurMs : CHOREO_TIMING.dispatchEntryDurMs)
            : (activeEntryAnim?.type === 'fast-roundtrip'
              ? (Number.isFinite(activeEntryAnim.entryDurMs) ? activeEntryAnim.entryDurMs : CHOREO_TIMING.fastEntryDurMs)
              : 0);
          const entryAvatarOffset = Number.isFinite(activeEntryAnim?.avatarOffsetMs)
            ? activeEntryAnim.avatarOffsetMs
            : (activeEntryAnim?.type === 'fast-roundtrip' ? CHOREO_TIMING.fastAvatarOffsetMs : CHOREO_TIMING.dispatchAvatarOffsetMs);
          const entryCardOffset = Number.isFinite(activeEntryAnim?.cardOffsetMs)
            ? activeEntryAnim.cardOffsetMs
            : (activeEntryAnim?.type === 'fast-roundtrip' ? CHOREO_TIMING.fastCardOffsetMs : CHOREO_TIMING.dispatchCardOffsetMs);
          const shouldFlowEntry = !isShiftingRunning && entryFlowDur > 0 && activeEntryAnim.elapsed < entryFlowDur;
          const entryAuraFill = shouldFlowEntry ? ensureFlowHeadGrads(it.color) : '';

          const registerShiftSvgTarget = (patch) => {
            if (!isShiftingRunning || !it.branchId) return;
            const prevTarget = shiftRuntime.svgTargets.get(it.branchId) || {
              railEl: null,
              baseY1: 0,
              baseY2: 0,
              y1Follows: false,
              guideEl: null,
              baseGuideY: NaN
            };
            shiftRuntime.svgTargets.set(it.branchId, { ...prevTarget, ...patch });
          };

          let branchRailTop = localForkY;
          if (!shouldChainVertical) {
            const fanEnd = entryFanEnd;
            const bez = entryBez;
            if (shouldFlowEntry) {
              const mergedD = buildMergedEntryPathD(bez, tx, entryEndY);
              pendingCurves.push({
                branchId: it.branchId,
                bezier: bez,
                mergedPathD: mergedD,
                gHalo,
                gStroke: gCurve,
                stroke: makeGrad(spineX, localForkY, tx, fanEnd, spineToneColor, it.color),
                opacity: 1,
                extraClass: 'svg-flow-entry',
                extraAttrs: { 'data-flow-anim': '1' },
                flowDraw: {
                  durMs: entryFlowDur,
                  delayMs: -activeEntryAnim.elapsed,
                  ease: 'linear',
                  fallbackLen: Math.max(12, Math.ceil(entryGeomPx)),
                  leaderLayer: gAnchor,
                  leaderPathD: mergedD,
                  leaderDurMs: entryFlowDur,
                  leaderDelayMs: -activeEntryAnim.elapsed,
                  leaderAuraFill: entryAuraFill,
                  leaderArriveExpand: true
                },
                animateDraw: false
              });
            } else {
              pendingCurves.push({
                branchId: it.branchId,
                bezier: bez,
                gHalo,
                gStroke: gCurve,
                stroke: makeGrad(spineX, localForkY, tx, fanEnd, spineToneColor, it.color),
                opacity: 1,
                shiftFadeDelayMs,
                animateDraw: useLegacyDraw
              });
              if (entryEndY > fanEnd + 1 || isShiftingRunning) {
                const railBaseY2 = Math.max(fanEnd, entryEndY);
                const railLineEl = appendBranchSvg(gRail, 'line', {
                  x1: tx,
                  y1: fanEnd,
                  x2: tx,
                  y2: railBaseY2,
                  ...strokeAttrs(it.color),
                  ...(isShiftingRunning && entryEndY <= fanEnd + 0.5 ? { 'stroke-opacity': 0 } : {}),
                  ...(isShiftingRunning ? {
                    'data-shift-rail': it.branchId,
                    'data-base-y1': fanEnd,
                    'data-base-y2': railBaseY2,
                    'data-shift-y1-follows': '0'
                  } : {})
                }, { animateDraw: useLegacyDraw });
                if (isShiftingRunning) {
                  registerShiftSvgTarget({
                    railEl: railLineEl,
                    baseY1: fanEnd,
                    baseY2: railBaseY2,
                    y1Follows: false
                  });
                }
                if (Number.isFinite(shiftFadeDelayMs)) {
                  applyFlowFade(railLineEl, { durMs: 180, delayMs: shiftFadeDelayMs });
                }
              }
            }
            branchRailTop = fanEnd;
          } else {
            const startY = entryChainStartY;
            branchRailTop = startY;
            if (entryEndY > startY + 2 || isShiftingRunning) {
              if (shouldFlowEntry) {
                const f = (n) => Number(n.toFixed(2));
                const chainD = `M ${f(tx)} ${f(startY)} L ${f(tx)} ${f(entryEndY)}`;
                const chainPath = appendBranchSvg(gRail, 'path', {
                  d: chainD,
                  ...strokeAttrs(it.color),
                  'data-flow-anim': '1'
                }, { animateDraw: false });
                applyTimedStrokeDraw(chainPath, {
                  durMs: entryFlowDur,
                  delayMs: -activeEntryAnim.elapsed,
                  ease: 'linear',
                  fallbackLen: entryEndY - startY
                });
                appendFlowLeaderDot(gAnchor, chainD, {
                  durMs: entryFlowDur,
                  delayMs: -activeEntryAnim.elapsed,
                  ease: 'linear',
                  isDrawer,
                  auraFill: entryAuraFill,
                  arriveExpand: true
                });
              } else {
                const railBaseY2 = Math.max(startY, entryEndY);
                const y1Follows = Boolean(
                  isShiftingRunning &&
                  prevSameLane &&
                  shiftRuntime.movingBranchIds.has(prevSameLane.branchId)
                );
                const railLineEl = appendBranchSvg(gRail, 'line', {
                  x1: tx,
                  y1: startY,
                  x2: tx,
                  y2: railBaseY2,
                  ...strokeAttrs(it.color),
                  ...(isShiftingRunning && entryEndY <= startY + 0.5 ? { 'stroke-opacity': 0 } : {}),
                  ...(isShiftingRunning ? {
                    'data-shift-rail': it.branchId,
                    'data-base-y1': startY,
                    'data-base-y2': railBaseY2,
                    'data-shift-y1-follows': y1Follows ? '1' : '0'
                  } : {})
                }, { animateDraw: useLegacyDraw });
                if (isShiftingRunning) {
                  registerShiftSvgTarget({
                    railEl: railLineEl,
                    baseY1: startY,
                    baseY2: railBaseY2,
                    y1Follows
                  });
                }
                if (Number.isFinite(shiftFadeDelayMs)) {
                  applyFlowFade(railLineEl, { durMs: 180, delayMs: shiftFadeDelayMs });
                }
              }
            }
          }

          if (
            !isShiftingRunning &&
            (activeEntryAnim?.type === 'dispatch-run' || activeEntryAnim?.type === 'fast-roundtrip') &&
            activeEntryAnim.elapsed < entryAvatarOffset + CHOREO_TIMING.arrivalBloomDurMs
          ) {
            appendArrivalBloom(gAnchor, tx, it.anchor.cy, {
              durMs: CHOREO_TIMING.arrivalBloomDurMs,
              delayMs: entryAvatarOffset - activeEntryAnim.elapsed,
              isDrawer,
              auraFill: ensureFlowHeadGrads(it.color)
            });
          }
          drawVerticalLifespanTrack(gRail, it, useLegacyDraw);

          if (it.cardBox && it.cardBox.left > tx + it.anchor.r + 3) {
            const guideEl = svgEl('line', {
              x1: tx + it.anchor.r + 2,
              y1: it.anchor.cy,
              x2: it.cardBox.left - 2,
              y2: it.anchor.cy,
              stroke: it.color,
              'stroke-width': 1,
              'stroke-opacity': 0.22,
              class: 'svg-branch-guide',
              ...(isShiftingRunning ? {
                'data-shift-guide': it.branchId,
                'data-base-y': it.anchor.cy
              } : {})
            });
            gGuide.appendChild(guideEl);
            if (isShiftingRunning) {
              registerShiftSvgTarget({
                guideEl,
                baseGuideY: it.anchor.cy
              });
            }
            if (
              activeEntryAnim?.type === 'dispatch-run' &&
              activeEntryAnim.elapsed < entryCardOffset + CHOREO_TIMING.dispatchCardDurMs
            ) {
              applyFlowFade(guideEl, {
                durMs: CHOREO_TIMING.dispatchCardDurMs,
                delayMs: entryCardOffset - activeEntryAnim.elapsed
              });
            } else if (
              activeEntryAnim?.type === 'fast-roundtrip' &&
              activeEntryAnim.elapsed < entryCardOffset + CHOREO_TIMING.fastCardDurMs
            ) {
              applyFlowFade(guideEl, {
                durMs: CHOREO_TIMING.fastCardDurMs,
                delayMs: entryCardOffset - activeEntryAnim.elapsed
              });
            } else if (Number.isFinite(shiftFadeDelayMs)) {
              applyFlowFade(guideEl, { durMs: 180, delayMs: shiftFadeDelayMs });
            }
          }

          if (isRunning) {
            const runningVisualBot = it.cardBox
              ? Math.max(it.anchor.bottom, it.cardBox.bottom - 4)
              : it.anchor.bottom;
            it._tailEndY = isDrawer ? (it.anchor.bottom + 2) : getExitBottomY(it);
            it._runningEndY = runningVisualBot;
            if (it.anchor.bottom > branchRailTop + 0.5) {
              verticalRails.push({ branchId: it.branchId, x: tx, y1: branchRailTop, y2: it.anchor.bottom });
            }
            continue;
          }

          const exitY = isDrawer ? (it.anchor.bottom + 2) : getExitBottomY(it);
          const cardBot = it.cardBox ? it.cardBox.bottom : (it.anchor.bottom + 24);
          const nextDomRow = rowInfos[it.domIdx + 1] || null;
          const precomputed = precomputedMergeMap.get(it.branchId) || null;
          const canMergeToReceive = precomputed
            ? precomputed.canMergeToReceive
            : (precomputedMergeMap.size > 0
                ? false
                : (!hasAnyRunningInWave && (it.isLastCompleted || idx === lastCompletedIdx) && !nextSameLane && Boolean(wave.mergeRow?.axis)));
          let yMerge;
          let yTurnStart;
          if (precomputed && Number.isFinite(precomputed.yMerge)) {
            yMerge = precomputed.yMerge;
            yTurnStart = Math.max(exitY + 1, yMerge - STD_ARC_H);
            if (yMerge <= yTurnStart + 3) {
              yTurnStart = Math.max(exitY + 1, yMerge - (canMergeToReceive ? 8 : 6));
            }
          } else if (canMergeToReceive) {
            yMerge = isDrawer ? wave.mergeRow.axis.cy : (wave.mergeRow.axis.top - 2);
            yTurnStart = Math.max(exitY + 1, yMerge - STD_ARC_H);
            if (yMerge <= yTurnStart + 3) {
              yTurnStart = Math.max(exitY + 1, yMerge - 8);
            }
          } else {
            const nextLimit = nextDomRow ? (nextDomRow.rowBox.top - 2) : (cardBot + STD_ARC_H);
            yMerge = Math.max(exitY + 5, Math.min(nextLimit, cardBot + (isDrawer ? 6 : 14)));
            yTurnStart = Math.max(exitY + 1, yMerge - STD_ARC_H);
            if (yMerge <= yTurnStart + 3) {
              yTurnStart = Math.max(exitY + 1, yMerge - 6);
            }
          }
          it._mergeY = yMerge;

          const hasRetVert = yTurnStart > exitY + 1;
          const retVertPx = hasRetVert ? Math.max(1, yTurnStart - exitY) : 0;
          const retBez = yMerge > yTurnStart + 3
            ? symmetricSCurveBezier(tx, yTurnStart, spineX, yMerge, SYMMETRIC_S_K)
            : null;
          const retCurvePx = retBez ? computeCubicBezierArcLen(retBez) : 0;
          const retTotalPx = retVertPx + retCurvePx;

          const rawRetEntry = !prefersReducedMotion ? state.branchAnimLedger.get(it.branchId) : null;
          if (rawRetEntry && (rawRetEntry.type === 'merge-return' || rawRetEntry.type === 'fast-roundtrip') && !rawRetEntry.geomLocked) {
            const returnDurMs = computeFlowDurFromPx(retTotalPx, isDrawer);
            rawRetEntry.returnDurMs = returnDurMs;
            if (rawRetEntry.type === 'merge-return') {
              const impactOffsetMs = Math.max(0, returnDurMs - CHOREO_TIMING.flowArrivalLeadMs);
              rawRetEntry.impactOffsetMs = impactOffsetMs;
              rawRetEntry.durationMs = Math.max(
                returnDurMs + CHOREO_TIMING.mergePostImpactPauseMs + 250,
                impactOffsetMs + CHOREO_TIMING.mergeRippleDurMs + 120,
                CHOREO_TIMING.mergeCardRevealDurMs + 120
              );
              rawRetEntry.geomLocked = true;
            } else {
              const returnOffsetMs = Number.isFinite(rawRetEntry.returnOffsetMs)
                ? rawRetEntry.returnOffsetMs
                : ((Number.isFinite(rawRetEntry.entryDurMs) ? rawRetEntry.entryDurMs : CHOREO_TIMING.fastEntryDurMs) + CHOREO_TIMING.fastReturnGapMs);
              const impactOffsetMs = returnOffsetMs + Math.max(0, returnDurMs - CHOREO_TIMING.flowArrivalLeadMs);
              rawRetEntry.returnOffsetMs = returnOffsetMs;
              rawRetEntry.impactOffsetMs = impactOffsetMs;
              rawRetEntry.deliverAvatarOffsetMs = impactOffsetMs;
              rawRetEntry.cardOffsetMs = impactOffsetMs + CHOREO_TIMING.mergePostImpactPauseMs;
              rawRetEntry.durationMs = rawRetEntry.cardOffsetMs + CHOREO_TIMING.fastCardDurMs + 100;
              rawRetEntry.geomLocked = true;
              syncRowDomTiming(it.el, rawRetEntry, now);
            }
          }
          if (rawRetEntry && (rawRetEntry.type === 'merge-return' || rawRetEntry.type === 'fast-roundtrip')) {
            const impOff = Number.isFinite(rawRetEntry.impactOffsetMs)
              ? rawRetEntry.impactOffsetMs
              : (rawRetEntry.type === 'merge-return' ? CHOREO_TIMING.mergeImpactOffsetMs : CHOREO_TIMING.fastImpactOffsetMs);
            const impAt = getChoreoStartAt(rawRetEntry) + impOff;
            if (Number.isFinite(impAt)) {
              if (it.branchId) {
                branchImpactAtById.set(it.branchId, impAt);
              }
              const prevW = waveMaxImpactByParent.get(wave.parentId);
              if (!Number.isFinite(prevW) || impAt > prevW) {
                waveMaxImpactByParent.set(wave.parentId, impAt);
              }
              if (rawRetEntry.batchId) {
                const prevB = batchMaxImpactByBatchId.get(rawRetEntry.batchId);
                if (!Number.isFinite(prevB) || impAt > prevB) {
                  batchMaxImpactByBatchId.set(rawRetEntry.batchId, impAt);
                }
              }
            }
          }

          const activeRetAnim = prefersReducedMotion ? null : getActiveBranchAnim(it.branchId, now);
          const mergeReturnDur = Number.isFinite(activeRetAnim?.returnDurMs)
            ? activeRetAnim.returnDurMs
            : CHOREO_TIMING.mergeReturnDurMs;
          const mergeImpactOffset = Number.isFinite(activeRetAnim?.impactOffsetMs)
            ? activeRetAnim.impactOffsetMs
            : CHOREO_TIMING.mergeImpactOffsetMs;
          const fastReturnOffset = Number.isFinite(activeRetAnim?.returnOffsetMs)
            ? activeRetAnim.returnOffsetMs
            : CHOREO_TIMING.fastReturnOffsetMs;
          const fastReturnDur = Number.isFinite(activeRetAnim?.returnDurMs)
            ? activeRetAnim.returnDurMs
            : CHOREO_TIMING.fastReturnDurMs;
          const fastImpactOffset = Number.isFinite(activeRetAnim?.impactOffsetMs)
            ? activeRetAnim.impactOffsetMs
            : CHOREO_TIMING.fastImpactOffsetMs;

          const isMergeReturnAnim = Boolean(
            activeRetAnim?.type === 'merge-return' &&
            activeRetAnim.elapsed < activeRetAnim.durationMs
          );
          const isFastRoundtripRetAnim = Boolean(
            activeRetAnim?.type === 'fast-roundtrip' &&
            activeRetAnim.elapsed < activeRetAnim.durationMs
          );
          const fastRetEnd = fastReturnOffset + fastReturnDur;
          const retAuraFill = (isMergeReturnAnim || isFastRoundtripRetAnim) ? ensureFlowHeadGrads(it.color) : '';

          let retLineEl = null;
          if (hasRetVert) {
            retLineEl = appendBranchSvg(gRail, 'line', {
              x1: tx,
              y1: exitY,
              x2: tx,
              y2: yTurnStart,
              ...strokeAttrs(it.color, RETURN_OPACITY)
            }, { animateDraw: isMergeReturnAnim ? false : useLegacyDraw });
            if (yMerge <= yTurnStart + 3) {
              const f = (n) => Number(n.toFixed(2));
              const vertRetD = `M ${f(tx)} ${f(exitY)} L ${f(tx)} ${f(yTurnStart)}`;
              if (isMergeReturnAnim && activeRetAnim.elapsed < mergeReturnDur) {
                applyTimedStrokeDraw(retLineEl, {
                  durMs: mergeReturnDur,
                  delayMs: -activeRetAnim.elapsed,
                  ease: 'linear',
                  fallbackLen: Math.max(1, retVertPx)
                });
                appendFlowLeaderDot(gAnchor, vertRetD, {
                  durMs: mergeReturnDur,
                  delayMs: -activeRetAnim.elapsed,
                  ease: 'linear',
                  isDrawer,
                  auraFill: retAuraFill
                });
              } else if (isFastRoundtripRetAnim && activeRetAnim.elapsed < fastRetEnd) {
                applyTimedStrokeDraw(retLineEl, {
                  durMs: fastReturnDur,
                  delayMs: fastReturnOffset - activeRetAnim.elapsed,
                  ease: 'linear',
                  fallbackLen: Math.max(1, retVertPx)
                });
                appendFlowLeaderDot(gAnchor, vertRetD, {
                  durMs: fastReturnDur,
                  delayMs: fastReturnOffset - activeRetAnim.elapsed,
                  ease: 'linear',
                  isDrawer,
                  auraFill: retAuraFill
                });
              }
            }
          }
          verticalRails.push({ branchId: it.branchId, x: tx, y1: branchRailTop, y2: yTurnStart });
          if (retBez) {
            const bez = retBez;
            let returnFlowDraw = null;
            if (isMergeReturnAnim && activeRetAnim.elapsed < mergeReturnDur) {
              const f = (n) => Number(n.toFixed(2));
              const bezD = bezierToD(bez);
              if (hasRetVert && retLineEl) {
                const combinedRetD = `M ${f(tx)} ${f(exitY)} L ${f(tx)} ${f(yTurnStart)} ${bezD.replace(/^M[^C]+/, '')}`;
                returnFlowDraw = {
                  linkedPrevEl: retLineEl,
                  linkedPrevFallbackLen: Math.max(1, retVertPx),
                  linkedCurveFallbackLen: Math.max(1, retCurvePx),
                  linkedTotalDurMs: mergeReturnDur,
                  linkedStartDelayMs: -activeRetAnim.elapsed,
                  ease: 'linear',
                  leaderLayer: gAnchor,
                  leaderPathD: combinedRetD,
                  leaderAuraFill: retAuraFill
                };
              } else {
                returnFlowDraw = {
                  durMs: mergeReturnDur,
                  delayMs: -activeRetAnim.elapsed,
                  ease: 'linear',
                  fallbackLen: Math.max(12, Math.ceil(retCurvePx)),
                  leaderLayer: gAnchor,
                  leaderPathD: bezD,
                  leaderAuraFill: retAuraFill
                };
              }
            } else if (isFastRoundtripRetAnim && activeRetAnim.elapsed < fastRetEnd) {
              const f = (n) => Number(n.toFixed(2));
              const bezD = bezierToD(bez);
              if (hasRetVert && retLineEl) {
                const combinedRetD = `M ${f(tx)} ${f(exitY)} L ${f(tx)} ${f(yTurnStart)} ${bezD.replace(/^M[^C]+/, '')}`;
                returnFlowDraw = {
                  linkedPrevEl: retLineEl,
                  linkedPrevFallbackLen: Math.max(1, retVertPx),
                  linkedCurveFallbackLen: Math.max(1, retCurvePx),
                  linkedTotalDurMs: fastReturnDur,
                  linkedStartDelayMs: fastReturnOffset - activeRetAnim.elapsed,
                  ease: 'linear',
                  leaderLayer: gAnchor,
                  leaderPathD: combinedRetD,
                  leaderAuraFill: retAuraFill
                };
              } else {
                returnFlowDraw = {
                  durMs: fastReturnDur,
                  delayMs: fastReturnOffset - activeRetAnim.elapsed,
                  ease: 'linear',
                  fallbackLen: Math.max(12, Math.ceil(retCurvePx)),
                  leaderLayer: gAnchor,
                  leaderPathD: bezD,
                  leaderAuraFill: retAuraFill
                };
              }
            }
            pendingCurves.push({
              branchId: it.branchId,
              bezier: bez,
              gHalo,
              gStroke: gCurve,
              stroke: makeGrad(tx, yTurnStart, spineX, yMerge, it.color, spineToneColor),
              opacity: RETURN_OPACITY,
              flowDraw: returnFlowDraw,
              animateDraw: (isMergeReturnAnim || isFastRoundtripRetAnim) ? false : useLegacyDraw
            });
            const dotIsActiveAnim = Boolean(isMergeReturnAnim || isFastRoundtripRetAnim);
            const dotImpactAtMs = dotIsActiveAnim
              ? (activeRetAnim.effectiveStartAt + (isMergeReturnAnim ? mergeImpactOffset : fastImpactOffset))
              : NaN;
            realMergeDots.push({
              y: yMerge,
              branchId: it.branchId,
              parentId: wave.parentId,
              mainConcurrent: Boolean(forkInfo.mainConcurrent),
              isActiveAnim: dotIsActiveAnim,
              impactAtMs: dotImpactAtMs
            });
            if (dotIsActiveAnim && rawRetEntry) {
              const retStartOff = rawRetEntry.type === 'fast-roundtrip' ? fastReturnOffset : 0;
              const retStartAt = getChoreoStartAt(rawRetEntry) + retStartOff;
              if (Number.isFinite(retStartAt)) {
                const prevEarliest = waveEarliestRetStartByParent.get(wave.parentId);
                if (!Number.isFinite(prevEarliest) || retStartAt < prevEarliest) {
                  waveEarliestRetStartByParent.set(wave.parentId, retStartAt);
                }
              }
            }
            let mergeAnchorEl = null;
            if (isDrawer || !(canMergeToReceive && wave.mergeRow?.axis)) {
              mergeAnchorEl = drawMergeDot(gAnchor, spineX, yMerge, spineToneColor);
            }
            if (isMergeReturnAnim) {
              if (
                mergeAnchorEl &&
                activeRetAnim.elapsed < mergeImpactOffset + CHOREO_TIMING.mergeAnchorDurMs
              ) {
                applyFlowPop(mergeAnchorEl, {
                  durMs: CHOREO_TIMING.mergeAnchorDurMs,
                  delayMs: mergeImpactOffset - activeRetAnim.elapsed
                });
              }
              if (activeRetAnim.elapsed < mergeImpactOffset + CHOREO_TIMING.mergeRippleDurMs) {
                queueMergeRipple(gAnchor, yMerge, mergeImpactOffset - activeRetAnim.elapsed);
              }
            } else if (isFastRoundtripRetAnim) {
              if (
                mergeAnchorEl &&
                activeRetAnim.elapsed < fastImpactOffset + CHOREO_TIMING.mergeAnchorDurMs
              ) {
                applyFlowPop(mergeAnchorEl, {
                  durMs: CHOREO_TIMING.mergeAnchorDurMs,
                  delayMs: fastImpactOffset - activeRetAnim.elapsed
                });
              }
              if (activeRetAnim.elapsed < fastImpactOffset + CHOREO_TIMING.mergeRippleDurMs) {
                queueMergeRipple(gAnchor, yMerge, fastImpactOffset - activeRetAnim.elapsed);
              }
            }
          }
        }
      }

      for (const rp of pendingMergeRipples.values()) {
        appendMergeImpactRipple(rp.layer, rp.x, rp.y, {
          durMs: CHOREO_TIMING.mergeRippleDurMs,
          delayMs: rp.delayMs,
          isDrawer
        });
      }

      if (bundleItem && bundleItem.hiddenCount > 0) {
        const bx = bundleItem.anchor.cx;
        const bTipY = bundleItem.anchor.top - 2;
        const bFanEnd = Math.max(yFork + 4, Math.min(bTipY - 2, yFork + STD_ARC_H));
        const gHaloB = svgEl('g', { class: 'svg-branch-group', 'data-branch-id': bundleItem.branchId });
        const gCurveB = svgEl('g', { class: 'svg-branch-group', 'data-branch-id': bundleItem.branchId });
        haloClusterG.appendChild(gHaloB);
        curveClusterG.appendChild(gCurveB);

        pendingCurves.push({
          branchId: bundleItem.branchId,
          bezier: symmetricSCurveBezier(spineX, yFork, bx, bFanEnd, SYMMETRIC_S_K),
          gHalo: gHaloB,
          gStroke: gCurveB,
          stroke: 'var(--subtrack-color)',
          opacity: 1,
          isRunning: false,
          isDashed: true,
          animateDraw: false
        });
        const gRailB = svgEl('g', { class: 'svg-branch-group', 'data-branch-id': bundleItem.branchId });
        railClusterG.appendChild(gRailB);
        if (bTipY > bFanEnd + 2) {
          gRailB.appendChild(svgEl('line', {
            x1: bx,
            y1: bFanEnd,
            x2: bx,
            y2: bTipY,
            stroke: 'var(--subtrack-color)',
            'stroke-width': CURVE_W,
            'stroke-dasharray': dashPattern,
            'stroke-linecap': 'round'
          }));
        }
        const bTailEnd = bundleItem.cardBox ? bundleItem.cardBox.bottom - 2 : bundleItem.anchor.bottom + 8;
        if (bTailEnd > bundleItem.anchor.bottom + 2) {
          gRailB.appendChild(svgEl('line', {
            x1: bx,
            y1: bundleItem.anchor.bottom + 2,
            x2: bx,
            y2: bTailEnd,
            stroke: 'var(--subtrack-color)',
            'stroke-width': CURVE_W,
            'stroke-dasharray': dashPattern,
            'stroke-opacity': 0.55,
            'stroke-linecap': 'round'
          }));
        }
        verticalRails.push({ branchId: bundleItem.branchId, x: bx, y1: bFanEnd, y2: Math.max(bTipY, bTailEnd) });
      }
      syncWaveTailLedgers(wave.parentId);
    }

    // Pass 2: Overpass halo detection (exact Bezier-rail intersection) & symmetric S-curve rendering
    const symmetricSCurveCrossesRail = (bez, rail) => {
      const x0 = bez.p0.x;
      const x1 = bez.p3.x;
      const dx = x1 - x0;
      if (Math.abs(dx) <= 4) return false;
      const minX = Math.min(x0, x1);
      const maxX = Math.max(x0, x1);
      if (rail.x <= minX + 2 || rail.x >= maxX - 2) return false;
      const minY = Math.min(bez.p0.y, bez.p3.y);
      const maxY = Math.max(bez.p0.y, bez.p3.y);
      if (rail.y1 >= maxY - 1 || rail.y2 <= minY + 1) return false;
      const targetU = (rail.x - x0) / dx;
      let lo = 0;
      let hi = 1;
      for (let step = 0; step < 24; step++) {
        const mid = (lo + hi) * 0.5;
        const u = mid * mid * (3 - 2 * mid);
        if (u < targetU) lo = mid;
        else hi = mid;
      }
      const t = (lo + hi) * 0.5;
      if (t < 0.08 || t > 0.92) return false;
      const mt = 1 - t;
      const yAtRail =
        mt * mt * mt * bez.p0.y +
        3 * mt * mt * t * bez.p1.y +
        3 * mt * t * t * bez.p2.y +
        t * t * t * bez.p3.y;
      return yAtRail >= rail.y1 - 1 && yAtRail <= rail.y2 + 1;
    };

    for (const c of pendingCurves) {
      const crossesRail = !c.skipHalo && verticalRails.some((r) =>
        r.branchId !== c.branchId && symmetricSCurveCrossesRail(c.bezier, r)
      );
      let haloEl = null;
      if (crossesRail) {
        const haloBez = sliceCubicBezier(c.bezier, 0.08, 0.92);
        haloEl = svgEl('path', {
          d: bezierToD(haloBez),
          fill: 'none',
          stroke: 'var(--bg-canvas)',
          'stroke-width': HALO_W,
          'stroke-linecap': 'butt',
          class: 'svg-curve-halo'
        });
        c.gHalo.appendChild(haloEl);
      }
      const pathD = c.mergedPathD || bezierToD(c.bezier);
      const pathAttrs = {
        d: pathD,
        ...strokeAttrs(c.stroke, c.opacity),
        ...(c.extraAttrs || {})
      };
      if (c.extraClass) {
        pathAttrs.class = `${pathAttrs.class} ${c.extraClass}`;
      }
      if (c.isDashed) {
        pathAttrs['stroke-dasharray'] = dashPattern;
      }
      const curveEl = appendBranchSvg(c.gStroke, 'path', pathAttrs, {
        animateDraw: c.flowDraw ? false : c.animateDraw
      });
      if (Number.isFinite(c.shiftFadeDelayMs) && !c.flowDraw) {
        applyFlowFade(curveEl, { durMs: 180, delayMs: c.shiftFadeDelayMs });
      }
      if (c.flowDraw) {
        if (c.flowDraw.linkedPrevEl) {
          const l1 = Number.isFinite(c.flowDraw.linkedPrevFallbackLen) && c.flowDraw.linkedPrevFallbackLen > 0
            ? c.flowDraw.linkedPrevFallbackLen
            : rawSvgLen(c.flowDraw.linkedPrevEl, 12);
          const l2 = Number.isFinite(c.flowDraw.linkedCurveFallbackLen) && c.flowDraw.linkedCurveFallbackLen > 0
            ? c.flowDraw.linkedCurveFallbackLen
            : rawSvgLen(curveEl, 24);
          const totalDur = Math.max(2, Math.round(c.flowDraw.linkedTotalDurMs || 280));
          const d1 = Math.max(1, Math.min(totalDur - 1, Math.round(totalDur * (l1 / (l1 + l2)))));
          const d2 = totalDur - d1;
          const startDelay = c.flowDraw.linkedStartDelayMs || 0;
          const ease = c.flowDraw.ease || 'linear';
          applyTimedStrokeDraw(c.flowDraw.linkedPrevEl, {
            durMs: d1,
            delayMs: startDelay,
            ease,
            fallbackLen: l1
          });
          applyTimedStrokeDraw(curveEl, {
            durMs: d2,
            delayMs: startDelay + d1,
            ease,
            fallbackLen: l2
          });
          if (haloEl) {
            applyTimedStrokeDraw(haloEl, {
              durMs: d2,
              delayMs: startDelay + d1,
              ease,
              fallbackLen: l2
            });
          }
          if (c.flowDraw.leaderLayer) {
            appendFlowLeaderDot(
              c.flowDraw.leaderLayer,
              c.flowDraw.leaderPathD || pathD,
              {
                durMs: totalDur,
                delayMs: startDelay,
                ease,
                isDrawer,
                auraFill: c.flowDraw.leaderAuraFill || ensureFlowHeadGrads(''),
                arriveExpand: Boolean(c.flowDraw.leaderArriveExpand)
              }
            );
          }
        } else {
          const flowEase = c.flowDraw.ease || 'linear';
          applyTimedStrokeDraw(curveEl, { ...c.flowDraw, ease: flowEase });
          if (haloEl) {
            const haloStartRatio = c.flowDraw.startRatio > 0.08
              ? Math.min(0.85, (c.flowDraw.startRatio - 0.08) / 0.84)
              : 0;
            applyTimedStrokeDraw(haloEl, {
              durMs: c.flowDraw.durMs,
              delayMs: c.flowDraw.delayMs,
              startRatio: haloStartRatio,
              ease: flowEase,
              fallbackLen: c.flowDraw.fallbackLen || 24
            });
          }
          if (c.flowDraw.leaderLayer) {
            appendFlowLeaderDot(
              c.flowDraw.leaderLayer,
              c.flowDraw.leaderPathD || pathD,
              {
                durMs: c.flowDraw.leaderDurMs ?? c.flowDraw.durMs,
                delayMs: c.flowDraw.leaderDelayMs ?? c.flowDraw.delayMs,
                ease: flowEase,
                isDrawer,
                auraFill: c.flowDraw.leaderAuraFill || ensureFlowHeadGrads(''),
                arriveExpand: Boolean(c.flowDraw.leaderArriveExpand)
              }
            );
          }
        }
      }
    }

    // Spine layer
    const spineSegments = [];
    const isRowNewForSpine = (idx) => shouldDrawNewLines && Boolean(axisRows[idx]?.isNew);
    const isSmallDotRow = (r) => Boolean(r && (r.kind === 'dialogue' || r.kind === 'noise'));

    let establishedDownstreamMaxY = 0;
    for (let idx = 0; idx < axisRows.length; idx++) {
      const r = axisRows[idx];
      if (!r?.axis || isRowNewForSpine(idx)) continue;
      const rId = r.rowId || r.parentId || '';
      if (r.rowType === 'main' || r.rowType === 'thinking' || r.rowType === 'wave_checkpoint') {
        const na = (!prefersReducedMotion && rId) ? getActiveNodeAnim(rId, now) : null;
        const spineDur = Number.isFinite(na?.spineDurMs) ? na.spineDurMs : CHOREO_TIMING.nodeSpineDurMs;
        const isEntering = Boolean(
          na &&
          !na.handoffFromThinking &&
          !(r.rowType === 'main' && !na.hasRealText) &&
          na.elapsed < spineDur
        );
        if (isEntering) continue;
      } else if (r.rowType === 'fork') {
        const na = (!prefersReducedMotion && rId) ? getActiveNodeAnim(rId, now) : null;
        const forkDur = Number.isFinite(na?.forkRevealOffsetMs) ? na.forkRevealOffsetMs : CHOREO_TIMING.forkSpineDurMs;
        if (na && na.elapsed < forkDur) continue;
      } else if (r.rowType === 'merge') {
        const ma = (!prefersReducedMotion && rId) ? getActiveMergeAnim(rId, now) : null;
        const waveImp = rId ? waveMaxImpactByParent.get(rId) : NaN;
        if (ma || (Number.isFinite(waveImp) && waveImp > now)) continue;
      }
      if (r.axis.cy > establishedDownstreamMaxY) {
        establishedDownstreamMaxY = r.axis.cy;
      }
    }
    for (const d of realMergeDots) {
      if (!d.isActiveAnim && Number.isFinite(d.y) && d.y > establishedDownstreamMaxY) {
        establishedDownstreamMaxY = d.y;
      }
    }
    const establishedY = Math.max(state.spineReachedY || 0, establishedDownstreamMaxY);

    if (spineStartY < firstAxisRow.axis.cy - 1) {
      spineSegments.push({
        y1: spineStartY,
        y2: firstAxisRow.axis.cy,
        kind: 'active',
        isNew: isRowNewForSpine(0),
        targetRowId: firstAxisRow.rowId || firstAxisRow.parentId || '',
        targetRowType: firstAxisRow.rowType || '',
        fromRowId: '',
        fromRowType: '',
        fromSmallDot: false,
        toSmallDot: isSmallDotRow(firstAxisRow),
        hlFrom: firstAxisRow.preworkBox ? 'planner' : (firstAxisRow.hlGroup || 'planner'),
        hlTo: firstAxisRow.hlGroup || 'planner'
      });
    }

    for (let i = 0; i < axisRows.length; i++) {
      const row = axisRows[i];
      const nextRow = axisRows[i + 1] || null;
      if (!nextRow || nextRow.axis.cy <= row.axis.cy + 1) continue;
      const nextIsIdleTarget = Boolean(nextRow.kind === 'user' || nextRow.kind === 'dialogue');
      let segKind = nextIsIdleTarget ? 'idle' : 'active';
      if (row.rowType === 'fork') {
        if (nextRow.rowType === 'merge' && nextRow.parentId === row.parentId) {
          segKind = row.mainConcurrent ? 'active' : 'suspend';
        } else if (!row.allSolidBlocked && !row.mainConcurrent && !nextIsIdleTarget && nextRow.rowType !== 'main' && nextRow.rowType !== 'thinking') {
          segKind = 'suspend';
        }
      }

      const midDots = [];
      const sortedMidDots = realMergeDots
        .filter((d) => d.y > row.axis.cy + 1 && d.y < nextRow.axis.cy - 1)
        .sort((a, b) => a.y - b.y);
      for (const d of sortedMidDots) {
        const prev = midDots[midDots.length - 1];
        if (prev && Math.abs(d.y - prev.y) <= 1) {
          if (d.isActiveAnim && !prev.isActiveAnim) {
            midDots[midDots.length - 1] = d;
          } else if (d.isActiveAnim === prev.isActiveAnim) {
            if (
              !d.isActiveAnim ||
              (Number.isFinite(d.impactAtMs) && (!Number.isFinite(prev.impactAtMs) || d.impactAtMs >= prev.impactAtMs))
            ) {
              midDots[midDots.length - 1] = d;
            }
          }
        } else {
          midDots.push(d);
        }
      }

      if (midDots.length > 0) {
        let prevY = row.axis.cy;
        let prevDot = null;
        for (const dot of midDots) {
          if (dot.y <= prevY + 0.5) continue;
          spineSegments.push({
            y1: prevY,
            y2: dot.y,
            // Mid-wave planner rows (non-fork) keep the main spine active before downstream slot dots merge in.
            kind: (prevDot || dot.mainConcurrent || row.rowType !== 'fork') ? 'active' : 'suspend',
            isNew: false,
            targetRowId: '',
            targetRowType: dot.isActiveAnim ? 'merge-tail' : 'merge-static',
            tailBranchId: dot.isActiveAnim ? dot.branchId : '',
            fromRowId: prevDot ? '' : (row.rowId || row.parentId || ''),
            fromRowType: prevDot ? 'merge-dot' : (row.rowType || ''),
            fromDotImpactAtMs: prevDot?.isActiveAnim ? prevDot.impactAtMs : NaN,
            fromSmallDot: prevDot ? false : isSmallDotRow(row),
            toSmallDot: false,
            hlFrom: prevDot ? 'external' : (row.hlGroup || 'planner'),
            hlTo: 'external'
          });
          prevY = dot.y;
          prevDot = dot;
        }
        spineSegments.push({
          y1: prevY,
          y2: nextRow.axis.cy,
          kind: (prevDot && !nextIsIdleTarget) ? 'active' : segKind,
          isNew: isRowNewForSpine(i + 1),
          targetRowId: nextRow.rowId || nextRow.parentId || '',
          targetRowType: nextRow.rowType || '',
          fromRowId: row.rowId || row.parentId || '',
          fromRowType: prevDot ? 'merge-dot' : (row.rowType || ''),
          fromMidDot: Boolean(prevDot),
          fromDotImpactAtMs: prevDot?.isActiveAnim ? prevDot.impactAtMs : NaN,
          fromSmallDot: prevDot ? false : isSmallDotRow(row),
          toSmallDot: isSmallDotRow(nextRow),
          hlFrom: prevDot ? 'external' : (row.hlGroup || 'planner'),
          hlTo: nextRow.hlGroup || 'planner'
        });
        continue;
      }

      spineSegments.push({
        y1: row.axis.cy,
        y2: nextRow.axis.cy,
        kind: segKind,
        isNew: isRowNewForSpine(i + 1),
        targetRowId: nextRow.rowId || nextRow.parentId || '',
        targetRowType: nextRow.rowType || '',
        fromRowId: row.rowId || row.parentId || '',
        fromRowType: row.rowType || '',
        fromSmallDot: isSmallDotRow(row),
        toSmallDot: isSmallDotRow(nextRow),
        hlFrom: row.hlGroup || 'planner',
        hlTo: nextRow.hlGroup || 'planner'
      });
    }

    const tailDots = [];
    const sortedDotsBelow = realMergeDots
      .filter((d) => d.y > lastAxisRow.axis.cy + 1)
      .sort((a, b) => a.y - b.y);
    for (const d of sortedDotsBelow) {
      const prev = tailDots[tailDots.length - 1];
      if (prev && Math.abs(d.y - prev.y) <= 1) {
        if (d.isActiveAnim && !prev.isActiveAnim) {
          tailDots[tailDots.length - 1] = d;
        } else if (d.isActiveAnim === prev.isActiveAnim) {
          if (
            !d.isActiveAnim ||
            (Number.isFinite(d.impactAtMs) && (!Number.isFinite(prev.impactAtMs) || d.impactAtMs >= prev.impactAtMs))
          ) {
            tailDots[tailDots.length - 1] = d;
          }
        }
      } else {
        tailDots.push(d);
      }
    }
    let prevTailY = lastAxisRow.axis.cy;
    let prevTailDot = null;
    for (const dot of tailDots) {
      if (dot.y <= prevTailY + 0.5) continue;
      spineSegments.push({
        y1: prevTailY,
        y2: dot.y,
        // Non-fork tail anchors (e.g., mid-wave planner rows) stay active when trailing branch dots return.
        kind: (prevTailDot || dot.mainConcurrent || lastAxisRow.rowType !== 'fork') ? 'active' : 'suspend',
        isNew: false,
        targetRowId: '',
        targetRowType: 'merge-tail',
        tailBranchId: dot.branchId,
        fromRowId: '',
        fromRowType: '',
        fromSmallDot: prevTailY === lastAxisRow.axis.cy ? isSmallDotRow(lastAxisRow) : false,
        toSmallDot: false,
        hlFrom: lastAxisRow.hlGroup || 'planner',
        hlTo: 'external'
      });
      prevTailY = dot.y;
      prevTailDot = dot;
    }

    const gradientEndY = Math.max(spineStartY + 1, lastAxisRow.axis.cy, prevTailY, ...spineSegments.map((s) => s.y2));
    const spineGrad = svgEl('linearGradient', {
      id: 'agy-spine-gradient',
      gradientUnits: 'userSpaceOnUse',
      x1: spineX,
      y1: spineStartY,
      x2: spineX,
      y2: gradientEndY
    });
    spineGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': 'var(--spine-grad-top, #4b7bec)' }));
    spineGrad.appendChild(svgEl('stop', { offset: '55%', 'stop-color': 'var(--spine-grad-mid, #6366f1)' }));
    spineGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': 'var(--spine-grad-bottom, #8b5cf6)' }));
    defs.appendChild(spineGrad);

    let maxStaticSpineY = establishedY;
    for (const seg of spineSegments) {
      if (seg.y2 <= seg.y1 + 0.5) continue;
      const isSegAlreadyLaid = seg.y2 <= establishedY + 1;
      const segG = svgEl('g', {
        class: 'svg-spine-seg',
        'data-hl-from': seg.hlFrom || 'planner',
        'data-hl-to': seg.hlTo || 'planner'
      });
      spineLayer.appendChild(segG);
      let segFlowDraw = null;
      const segPreworkLate = (!prefersReducedMotion && !isSegAlreadyLaid && seg.targetRowType === 'main' && seg.targetRowId)
        ? getActivePreworkLateAnim(seg.targetRowId, now)
        : null;
      if (!prefersReducedMotion && !isSegAlreadyLaid && seg.targetRowType === 'merge-tail' && seg.tailBranchId) {
        const tailRetAnim = getActiveBranchAnim(seg.tailBranchId, now);
        if (tailRetAnim && (tailRetAnim.type === 'merge-return' || tailRetAnim.type === 'fast-roundtrip')) {
          const impOff = Number.isFinite(tailRetAnim.impactOffsetMs)
            ? tailRetAnim.impactOffsetMs
            : (tailRetAnim.type === 'fast-roundtrip' ? CHOREO_TIMING.fastImpactOffsetMs : CHOREO_TIMING.mergeImpactOffsetMs);
          const retStartOff = tailRetAnim.type === 'fast-roundtrip'
            ? (Number.isFinite(tailRetAnim.returnOffsetMs) ? tailRetAnim.returnOffsetMs : CHOREO_TIMING.fastReturnOffsetMs)
            : 0;
          if (tailRetAnim.elapsed < impOff) {
            const segDur = Math.max(80, impOff - retStartOff);
            const segDelay = retStartOff - tailRetAnim.elapsed;
            segFlowDraw = {
              durMs: segDur,
              delayMs: segDelay,
              ease: 'linear',
              fallbackLen: Math.max(8, seg.y2 - seg.y1)
            };
            const f = (n) => Number(n.toFixed(2));
            appendFlowLeaderDot(
              anchorLayer,
              `M ${f(spineX)} ${f(seg.y1)} L ${f(spineX)} ${f(seg.y2)}`,
              { durMs: segDur, delayMs: segDelay, ease: 'linear', isDrawer, auraFill: ensureFlowHeadGrads(spineToneColor) }
            );
          }
        }
      } else if (!prefersReducedMotion && !isSegAlreadyLaid && seg.targetRowType === 'merge' && seg.targetRowId) {
        const segMergeAnim = getActiveMergeAnim(seg.targetRowId, now);
        const waveImpactAt = waveMaxImpactByParent.get(seg.targetRowId);
        if (Number.isFinite(waveImpactAt) && waveImpactAt > now) {
          const earliestStart = waveEarliestRetStartByParent.get(seg.targetRowId);
          const startAt = Number.isFinite(earliestStart) ? earliestStart : now;
          const segDur = Math.max(80, waveImpactAt - startAt);
          const segDelay = startAt - now;
          segFlowDraw = {
            durMs: segDur,
            delayMs: segDelay,
            ease: 'linear',
            fallbackLen: Math.max(8, seg.y2 - seg.y1)
          };
          const f = (n) => Number(n.toFixed(2));
          appendFlowLeaderDot(
            anchorLayer,
            `M ${f(spineX)} ${f(seg.y1)} L ${f(spineX)} ${f(seg.y2)}`,
            { durMs: segDur, delayMs: segDelay, ease: 'linear', isDrawer, auraFill: ensureFlowHeadGrads(spineToneColor) }
          );
        } else if (segMergeAnim && !Number.isFinite(waveImpactAt)) {
          const segDur = computeFlowDurFromPx(seg.y2 - seg.y1, isDrawer);
          if (segMergeAnim.elapsed < segDur) {
            segFlowDraw = {
              durMs: segDur,
              delayMs: -segMergeAnim.elapsed,
              ease: 'linear',
              fallbackLen: Math.max(8, seg.y2 - seg.y1)
            };
            const f = (n) => Number(n.toFixed(2));
            appendFlowLeaderDot(
              anchorLayer,
              `M ${f(spineX)} ${f(seg.y1)} L ${f(spineX)} ${f(seg.y2)}`,
              { durMs: segDur, delayMs: -segMergeAnim.elapsed, ease: 'linear', isDrawer, auraFill: ensureFlowHeadGrads(spineToneColor) }
            );
          }
        }
      }
      const rawSegNodeAnim = (!prefersReducedMotion && !isSegAlreadyLaid && !segPreworkLate && seg.targetRowId && seg.targetRowType !== 'merge' && seg.targetRowType !== 'merge-tail' && seg.targetRowType !== 'merge-static')
        ? getActiveNodeAnim(seg.targetRowId, now)
        : null;
      const segNodeAnim = (
        (rawSegNodeAnim?.handoffFromThinking && seg.targetRowType !== 'fork') ||
        (seg.targetRowType === 'main' && rawSegNodeAnim && !rawSegNodeAnim.hasRealText)
      )
        ? null
        : rawSegNodeAnim;
      if (!isSegAlreadyLaid && segNodeAnim && !segFlowDraw) {
        let segDur = seg.fromMidDot
          ? computeFlowDurFromPx(seg.y2 - seg.y1, isDrawer)
          : (Number.isFinite(segNodeAnim.spineDurMs) ? segNodeAnim.spineDurMs : CHOREO_TIMING.nodeSpineDurMs);
        let segDelay = -segNodeAnim.elapsed;
        let shouldFlowSeg = segNodeAnim.elapsed < segDur;
        if (segNodeAnim.hasRealText && seg.targetRowType === 'fork' && seg.fromRowType === 'main' && seg.fromRowId === seg.targetRowId) {
          const forkLead = Number.isFinite(segNodeAnim.forkRevealOffsetMs) ? segNodeAnim.forkRevealOffsetMs : CHOREO_TIMING.preworkForkLeadMs;
          segDur = Number.isFinite(segNodeAnim.forkSegDurMs) ? segNodeAnim.forkSegDurMs : 240;
          segDelay = (forkLead - segDur) - segNodeAnim.elapsed;
          shouldFlowSeg = segNodeAnim.elapsed < forkLead;
        } else if (seg.targetRowType === 'fork') {
          segDur = Number.isFinite(segNodeAnim.forkSpineDurMs) ? segNodeAnim.forkSpineDurMs : CHOREO_TIMING.forkSpineDurMs;
          segDelay = -segNodeAnim.elapsed;
          shouldFlowSeg = segNodeAnim.elapsed < segDur;
        }
        if (shouldFlowSeg) {
          segFlowDraw = {
            durMs: segDur,
            delayMs: segDelay,
            ease: 'linear',
            fallbackLen: Math.max(8, seg.y2 - seg.y1)
          };
          const f = (n) => Number(n.toFixed(2));
          appendFlowLeaderDot(
            anchorLayer,
            `M ${f(spineX)} ${f(seg.y1)} L ${f(spineX)} ${f(seg.y2)}`,
            { durMs: segDur, delayMs: segDelay, ease: 'linear', isDrawer, auraFill: ensureFlowHeadGrads(spineToneColor) }
          );
        }
      } else if (
        !prefersReducedMotion &&
        !isSegAlreadyLaid &&
        !segFlowDraw &&
        !segNodeAnim &&
        Number.isFinite(seg.fromDotImpactAtMs) &&
        seg.fromDotImpactAtMs > now
      ) {
        const segDur = computeFlowDurFromPx(seg.y2 - seg.y1, isDrawer);
        const segDelay = seg.fromDotImpactAtMs - now;
        segFlowDraw = {
          durMs: segDur,
          delayMs: segDelay,
          ease: 'linear',
          fallbackLen: Math.max(8, seg.y2 - seg.y1)
        };
        const f = (n) => Number(n.toFixed(2));
        appendFlowLeaderDot(
          anchorLayer,
          `M ${f(spineX)} ${f(seg.y1)} L ${f(spineX)} ${f(seg.y2)}`,
          { durMs: segDur, delayMs: segDelay, ease: 'linear', isDrawer, auraFill: ensureFlowHeadGrads(spineToneColor) }
        );
      }
      const allowLegacySegDraw = !isSegAlreadyLaid && seg.isNew && !segNodeAnim;
      if (!segFlowDraw && !allowLegacySegDraw && seg.y2 > maxStaticSpineY) {
        maxStaticSpineY = seg.y2;
      }
      if (seg.kind === 'idle' || seg.kind === 'suspend') {
        const isSuspend = seg.kind === 'suspend';
        const lineEl = svgEl('line', {
          x1: spineX,
          y1: seg.y1,
          x2: spineX,
          y2: seg.y2,
          stroke: isSuspend
            ? 'var(--spine-suspend, rgba(110, 114, 178, 0.34))'
            : 'var(--spine-idle, rgba(124, 127, 168, 0.22))',
          'stroke-width': isSuspend ? SUSPEND_W : IDLE_W,
          'stroke-linecap': 'round'
        });
        segG.appendChild(lineEl);
        if (segFlowDraw) {
          applyTimedStrokeDraw(lineEl, segFlowDraw);
        } else if (allowLegacySegDraw) {
          animateSvgStrokeDraw(lineEl);
        }
      } else {
        drawEnergyBeltLine(segG, {
          x: spineX,
          y1: seg.y1,
          y2: seg.y2,
          stroke: 'url(#agy-spine-gradient)',
          beltWidth: SPINE_BELT_W,
          coreWidth: SPINE_CORE_W,
          beltClass: 'svg-spine-belt',
          animateDraw: allowLegacySegDraw,
          flowDraw: segFlowDraw,
          trimTop: seg.fromSmallDot ? SPINE_BELT_W / 2 : 0,
          trimBot: seg.toSmallDot ? SPINE_BELT_W / 2 : 0
        });
      }
    }
    state.spineReachedY = Math.min(Math.max(state.spineReachedY || 0, maxStaticSpineY), gradientEndY);
    syncBubbleOverlayPositions(rowInfos, waveMap, rowByNodeId, stageRect, now);
  }

  let drawRaf = 0;
  function scheduleDrawSvg() {
    if (drawRaf) cancelAnimationFrame(drawRaf);
    drawRaf = requestAnimationFrame(() => {
      drawRaf = 0;
      drawGitGraphSvg();
    });
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (shiftRuntime.active) return;
      scheduleDrawSvg();
      const metrics = getTimelineScrollMetrics();
      if (!metrics.canMeasure) return;
      const isFlowOrScrollBusy = Boolean(
        scrollRuntime.autoScrolling ||
        scrollRuntime.deferredScrollTimer ||
        (scrollRuntime.deferredScrollQueue && scrollRuntime.deferredScrollQueue.length > 0) ||
        shiftRuntime.active ||
        getActiveFlowEndAtMs(nowMs()) > 0
      );
      if (isFlowOrScrollBusy) {
        updateJumpLatestBtn();
        scrollRuntime.lastScrollWidth = metrics.clientWidth;
        return;
      }
      if (
        (!state.pinnedToBottom && state.pendingRestoreScrollTop !== null && state.activeTimeline) ||
        (state.pendingScrollMode && state.pinnedToBottom && state.activeTimeline)
      ) {
        flushPendingScrollIfVisible({ preferInstant: true });
      } else if (
        scrollRuntime.lastScrollWidth > 0 &&
        Math.abs(metrics.clientWidth - scrollRuntime.lastScrollWidth) > 2 &&
        state.pinnedToBottom &&
        !scrollRuntime.autoScrolling
      ) {
        state.spineReachedY = 0;
        scrollTimelineToBottom('instant');
      } else {
        if (scrollRuntime.lastScrollWidth > 0 && Math.abs(metrics.clientWidth - scrollRuntime.lastScrollWidth) > 2) {
          state.spineReachedY = 0;
        }
        updateJumpLatestBtn();
      }
      scrollRuntime.lastScrollWidth = metrics.clientWidth;
    });
    ro.observe(els.timelineStage);
    if (els.timelineScroll) ro.observe(els.timelineScroll);
  }
  window.addEventListener('resize', () => {
    if (shiftRuntime.active) cancelShiftAnim({ resetDom: true });
    scheduleDrawSvg();
  });

  function bindRowEvents() {
    els.timelineCanvas.querySelectorAll('[data-action]').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-open-conv], [data-switch-timeline], [data-copy-path]')) {
          return;
        }
        if (e.target.closest('[data-drawer="true"]') && !e.target.closest('.detail-trigger')) {
          return;
        }
        const action = card.dataset.action;
        if (action === 'toggle-bundle') {
          window.AgyTimelineDiag?.markUserInteraction?.('toggle', nowMs());
          if (scrollRuntime.autoScrolling) handleUserScrollInterrupt(false);
          clearAnimLedgers({ reason: 'switch-mode' });
          const bId = card.dataset.bundleId;
          if (state.expandedBundles.has(bId)) state.expandedBundles.delete(bId);
          else state.expandedBundles.add(bId);
          renderTimeline();
          return;
        }
        if (action === 'toggle-noise') {
          window.AgyTimelineDiag?.markUserInteraction?.('toggle', nowMs());
          if (scrollRuntime.autoScrolling) handleUserScrollInterrupt(false);
          clearAnimLedgers({ reason: 'switch-mode' });
          const nId = card.dataset.noiseId;
          if (state.expandedNoise.has(nId)) state.expandedNoise.delete(nId);
          else state.expandedNoise.add(nId);
          renderTimeline();
          return;
        }
        if (action === 'toggle-row') {
          window.AgyTimelineDiag?.markUserInteraction?.('toggle', nowMs());
          if (scrollRuntime.autoScrolling) handleUserScrollInterrupt(false);
          clearAnimLedgers({ reason: 'switch-mode' });
          const id = card.dataset.rowId;
          if (state.expandedRows.has(id)) state.expandedRows.delete(id);
          else state.expandedRows.add(id);
          renderTimeline();
        }
      });
    });

    els.timelineCanvas.querySelectorAll('[data-open-conv]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openTargetConversation(btn.dataset.openConv, btn.dataset.openTitle || '', btn);
      });
    });

    els.timelineCanvas.querySelectorAll('[data-switch-timeline]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        switchToTargetTimeline(btn.dataset.switchTimeline, btn.dataset.openTitle || '');
      });
    });

    els.timelineCanvas.querySelectorAll('.tl-branch-row[data-branch-id], .branch-item[data-branch-id]').forEach((itemEl) => {
      const branchId = itemEl.dataset.branchId || '';
      const clusterEl = itemEl.closest?.('[data-parent-id]');
      const clusterId = itemEl.dataset.parentId || clusterEl?.dataset?.parentId || '';
      if (!branchId || !clusterId || !els.graphSvg) return;
      itemEl.addEventListener('mouseenter', () => {
        els.graphSvg.querySelectorAll('.svg-cluster-group').forEach((cg) => {
          if (cg.dataset.clusterId === clusterId) cg.classList.add('is-hovering');
        });
        els.graphSvg.querySelectorAll('.svg-branch-group').forEach((bg) => {
          if (bg.dataset.branchId === branchId) bg.classList.add('is-hl');
        });
      });
      itemEl.addEventListener('mouseleave', () => {
        els.graphSvg.querySelectorAll('.svg-cluster-group').forEach((cg) => {
          if (cg.dataset.clusterId === clusterId) cg.classList.remove('is-hovering');
        });
        els.graphSvg.querySelectorAll('.svg-branch-group').forEach((bg) => {
          if (bg.dataset.branchId === branchId) bg.classList.remove('is-hl');
        });
      });
    });

    els.timelineCanvas.querySelectorAll('.tl-row').forEach((rowEl) => {
      rowEl.addEventListener('mouseenter', () => {
        if (!isBubbleContextActive()) return;
        applyBubbleHoverYield(rowEl);
      });
      rowEl.addEventListener('mouseleave', () => {
        if (bubbleRuntime.hoveredRowEl === rowEl) {
          clearBubbleHoverYield();
        }
      });
    });

    if (!els.timelineCanvas.dataset.bubbleHoverBound) {
      els.timelineCanvas.dataset.bubbleHoverBound = '1';
      els.timelineCanvas.addEventListener('mouseleave', () => {
        clearBubbleHoverYield();
      });
    }

    els.timelineCanvas.querySelectorAll('[data-copy-path]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const text = btn.dataset.copyPath;
        try {
          await navigator.clipboard.writeText(text);
          const prev = btn.textContent;
          btn.textContent = `✓ 已复制：${text}`;
          setTimeout(() => { btn.textContent = prev; }, 1400);
        } catch {
          // ignore clipboard restrictions on file://
        }
      });
    });
  }

  function syncSeenBaseline(timeline, convId, { preserveLedger = false } = {}) {
    state.seenConvId = convId || '';
    state.seenNodeIds.clear();
    state.seenBranchIds.clear();
    state.seenCheckpointIds.clear();
    state.branchStatusMap.clear();
    state.nodeHasRealTextMap.clear();
    state.seenBaselineReady = Boolean(timeline && Array.isArray(timeline.nodes));
    if (!timeline) {
      state.lastThinkingActiveAtMs = 0;
    }
    if (!preserveLedger) {
      state.branchLiveReturnSeqMap.clear();
      state.checkpointSettledAtMap.clear();
      state.activeWaitingCheckpointId = '';
      clearAnimLedgers({ clearAnchors: true });
    }
    if (!timeline || !Array.isArray(timeline.nodes)) return;
    for (const node of timeline.nodes) {
      if (node?.id) {
        state.seenNodeIds.add(node.id);
        state.nodeHasRealTextMap.set(node.id, isPlannerRealTextNode(node));
      }
      for (const br of (node?.branches || [])) {
        if (br?.id) {
          state.seenBranchIds.add(br.id);
          state.branchStatusMap.set(br.id, br.status || 'ok');
        }
      }
    }
    const cpInfo = inspectTimelineCheckpoints(timeline);
    for (const cp of cpInfo.checkpoints) {
      if (cp?.id) state.seenCheckpointIds.add(cp.id);
    }
    if (!preserveLedger) {
      state.activeWaitingCheckpointId = cpInfo.waitingCheckpointId || '';
    }
  }

  function stopAutoFollow() {
    state.followEpoch++;
    if (state.followTimer) {
      clearInterval(state.followTimer);
      state.followTimer = null;
    }
  }

  function updateAutoFollowBtn() {
    const visible = state.dataMode === 'live';
    els.toggleAutoFollowBtn.classList.toggle('hidden', !visible);
    els.toggleAutoFollowBtn.classList.toggle('is-active', state.autoFollow);
    els.toggleAutoFollowLabel.textContent = state.autoFollow ? '跟随' : '暂停';
    const secStr = state.followIntervalMs === 1000 ? '1 秒' : '3 秒';
    els.toggleAutoFollowBtn.title = state.autoFollow
      ? `每 ${secStr}刷新当前锁定对话的新增日志（不会跳去后台任务）`
      : '已暂停自动刷新当前对话（点击恢复，仍不跳去后台任务）';
  }

  function renderEmptyTimelineState(kind = 'empty', detail = '') {
    state.hasRenderedRows = false;
    state.hasUnseenUpdates = false;
    state.pendingScrollMode = null;
    state.pendingRestoreScrollTop = null;
    state.spineReachedY = 0;
    clearBubbleOverlay();
    clearAnimLedgers();
    cancelAutoScroll();
    els.graphSvg.innerHTML = '';
    if (kind === 'reconnect') {
      els.timelineCanvas.innerHTML = `<div class="empty-state is-gentle"><div class="empty-state-title">暂未连上本地时间线服务</div><div class="empty-state-sub">${esc(detail || '可在右上角设置面板点「刷新」重试')}</div></div>`;
      updateJumpLatestBtn();
      return;
    }
    if (kind === 'no-selection') {
      els.timelineCanvas.innerHTML = '<div class="empty-state is-gentle"><div class="empty-state-title">等待同步主窗口对话</div><div class="empty-state-sub">在左侧切换任意对话后将自动展示时间线</div></div>';
      updateJumpLatestBtn();
      return;
    }
    els.timelineCanvas.innerHTML = '<div class="empty-state is-gentle"><div class="empty-state-title">当前对话暂无协作日志</div><div class="empty-state-sub">新开对话或纯问答尚未生成时间线轨迹，开始协作后将自动同步。</div></div>';
    updateJumpLatestBtn();
  }

  function projectTimelineWithCoalesceHold(rawTimeline) {
    if (!rawTimeline || !Array.isArray(rawTimeline.nodes) || state.pendingReturnCoalesce.size === 0) {
      return rawTimeline;
    }
    let nodesChanged = false;
    const projectedNodes = rawTimeline.nodes.map((node) => {
      const hold = node?.id ? state.pendingReturnCoalesce.get(node.id) : null;
      if (!hold || !hold.heldBranchIds || hold.heldBranchIds.size === 0) return node;
      const branches = Array.isArray(node.branches) ? node.branches : [];
      let branchChanged = false;
      const nextBranches = branches.map((br) => {
        if (!br?.id || !hold.heldBranchIds.has(br.id)) return br;
        branchChanged = true;
        return hold.prevBranchSnaps.get(br.id) || { ...br, status: 'running', statusLabel: '执行中' };
      });
      if (!branchChanged) return node;
      nodesChanged = true;
      return { ...node, branches: nextBranches };
    });
    let nextLiveActivity = rawTimeline.liveActivity;
    let laChanged = false;
    let lastRunningPlannerId = '';
    for (const nd of projectedNodes) {
      if (nd?.kind === 'planner' && Array.isArray(nd.branches) && nd.branches.some((b) => b?.status === 'running')) {
        lastRunningPlannerId = nd.id || '';
      }
    }
    let liveActivityHold = null;
    if (rawTimeline.liveActivity?.phase === 'integrating_partial') {
      if (lastRunningPlannerId && state.pendingReturnCoalesce.has(lastRunningPlannerId)) {
        liveActivityHold = state.pendingReturnCoalesce.get(lastRunningPlannerId);
      } else if (lastRunningPlannerId && state.pendingReturnCoalesce.size > 0) {
        const lastRunningNode = projectedNodes.find((nd) => nd?.id === lastRunningPlannerId);
        const lastHasCompleted = Boolean(
          lastRunningNode?.branches?.some((b) => b?.status === 'ok' || b?.status === 'warn')
        );
        if (!lastHasCompleted) {
          for (const h of state.pendingReturnCoalesce.values()) {
            if (!liveActivityHold || h.startedAtMs >= liveActivityHold.startedAtMs) {
              liveActivityHold = h;
            }
          }
        }
      }
    }
    if (liveActivityHold) {
      nextLiveActivity = liveActivityHold.prevLiveActivity;
      laChanged = true;
    }
    if (!nodesChanged && !laChanged) return rawTimeline;
    return {
      ...rawTimeline,
      nodes: nodesChanged ? projectedNodes : rawTimeline.nodes,
      liveActivity: nextLiveActivity
    };
  }

  function commitLiveTimelineUpdate(nextTimeline, targetConvId, { coalescedBranchIds = null } = {}) {
    const wasPinned = state.pinnedToBottom;
    const prevTimeline = state.activeTimeline;
    const prevProgressSig = buildTimelineProgressSig(prevTimeline);
    const nextProgressSig = buildTimelineProgressSig(nextTimeline);
    const reducedMotion = prefersReducedMotion();
    const hasBaseline = state.seenConvId === targetConvId && (state.seenBaselineReady || state.seenNodeIds.size > 0 || state.branchStatusMap.size > 0);
    let batchId = 0;
    let hasChoreoEntriesInBatch = false;
    if (hasBaseline) {
      const pollNow = nowMs();
      pruneExpiredBranchAnims(pollNow);
      batchId = ++state.choreoBatchSeq;
      const prevWasThinking = Boolean(prevTimeline?.liveActivity?.active);
      const nextIsThinking = Boolean(nextTimeline.liveActivity?.active);
      const prevCpInfo = inspectTimelineCheckpoints(prevTimeline);
      const prevRenderedBottomThinking = prevWasThinking && !prevCpInfo.suppressPartialThinking;
      if (prevRenderedBottomThinking && !nextIsThinking) {
        deleteChoreoLedgerEntry('nodeAnimLedger', state.nodeAnimLedger, '__live_thinking__', 'thinking-ended');
      }
      const firstNewPlanner = (nextTimeline.nodes || []).find(
        (nd) => nd?.kind === 'planner' && nd?.id && !state.seenNodeIds.has(nd.id)
      ) || null;
      const hasNewUserNode = (nextTimeline.nodes || []).some(
        (nd) => nd?.kind === 'user' && nd?.id && !state.seenNodeIds.has(nd.id)
      );
      if (hasNewUserNode) {
        state.lastThinkingActiveAtMs = 0;
        if (!nextIsThinking) {
          state.branchPulseAnchors.delete('__live_thinking__');
        }
      }
      if (prevRenderedBottomThinking && !nextIsThinking && !firstNewPlanner && !hasNewUserNode) {
        state.lastThinkingActiveAtMs = pollNow;
      }
      const thinkingGraceActive = Boolean(
        !prevRenderedBottomThinking &&
        !hasNewUserNode &&
        state.lastThinkingActiveAtMs > 0 &&
        pollNow - state.lastThinkingActiveAtMs <= 1500
      );
      const canHandoffFromThinking = Boolean(prevRenderedBottomThinking || thinkingGraceActive);
      if (!thinkingGraceActive && !prevRenderedBottomThinking) {
        state.lastThinkingActiveAtMs = 0;
        if (!nextIsThinking && !firstNewPlanner) {
          state.branchPulseAnchors.delete('__live_thinking__');
        }
      }
      const prevBranchObjMap = new Map();
      const prevMergedParentIds = new Set();
      for (const pn of (prevTimeline?.nodes || [])) {
        const pBranches = pn?.branches || [];
        for (const pbr of pBranches) {
          if (pbr?.id) prevBranchObjMap.set(pbr.id, pbr);
        }
        if (
          pn?.id &&
          pBranches.length > 0 &&
          !pBranches.some((b) => b?.status === 'running') &&
          pBranches.some((b) => b?.status === 'ok' || b?.status === 'warn')
        ) {
          prevMergedParentIds.add(pn.id);
        }
      }

      const nextNewNodes = new Set();
      const nextNewBranches = new Set();
      let latestSameBatchImpactOffsetMs = 0;
      let latestPrevBatchNextNodeAtMs = 0;
      const prevBatchReturnParentIds = new Set();
      let lastBatchMainNodeId = '';
      let lastActivePrevMainNodeId = '';
      let lastActivePrevMainReadyAtMs = 0;

      for (const node of (nextTimeline.nodes || [])) {
        const isNewNode = Boolean(node?.id && !state.seenNodeIds.has(node.id));
        if (isNewNode) nextNewNodes.add(node.id);
        const hasRealText = isPlannerRealTextNode(node);
        const isMainRowNode = Boolean(node?.kind !== 'planner' || hasRealText);
        const prevHasRealText = node?.id ? state.nodeHasRealTextMap.get(node.id) : undefined;
        if (!reducedMotion && !isNewNode && node?.id) {
          const existingNa = getActiveNodeAnim(node.id, pollNow);
          if (existingNa && !existingNa.handoffFromThinking && isMainRowNode) {
            const prevCardOff = Number.isFinite(existingNa.cardOffsetMs) ? existingNa.cardOffsetMs : CHOREO_TIMING.nodeCardOffsetMs;
            const readyAt = existingNa.effectiveStartAt + prevCardOff + 100;
            if (readyAt > pollNow) {
              lastActivePrevMainNodeId = node.id;
              lastActivePrevMainReadyAtMs = readyAt;
              lastBatchMainNodeId = '';
            } else {
              lastBatchMainNodeId = '';
              lastActivePrevMainNodeId = '';
              lastActivePrevMainReadyAtMs = 0;
            }
          } else if (isMainRowNode) {
            lastBatchMainNodeId = '';
            lastActivePrevMainNodeId = '';
            lastActivePrevMainReadyAtMs = 0;
          }
        }
        if (!reducedMotion && !isNewNode && node?.id && (node.branches || []).length > 0 && hasRealText && prevHasRealText === false) {
          setChoreoLedgerEntry('preworkLateAnimLedger', state.preworkLateAnimLedger, node.id, {
            startedAt: pollNow,
            scrollLeadMs: 0,
            sameBatchWaitMs: 0,
            minStartAtMs: undefined,
            durationMs: 420,
            batchId
          });
          hasChoreoEntriesInBatch = true;
        }
        let nodeSameBatchWait = 0;
        let nodeMinStartAt;
        const isHandoffNode = Boolean(canHandoffFromThinking && firstNewPlanner && node?.id === firstNewPlanner.id);
        const isPreworkHandoff = Boolean(isHandoffNode && hasRealText && (node?.branches || []).length > 0);
        if (!reducedMotion && isNewNode && node?.id) {
          const baseSameBatchWaitMs = latestSameBatchImpactOffsetMs > 0 ? latestSameBatchImpactOffsetMs + CHOREO_TIMING.mergeNextNodePauseMs : 0;
          const baseMinStartAtMs = latestPrevBatchNextNodeAtMs > pollNow ? latestPrevBatchNextNodeAtMs : undefined;
          if (isHandoffNode) {
            state.lastThinkingActiveAtMs = 0;
            lastBatchMainNodeId = '';
            lastActivePrevMainNodeId = '';
            lastActivePrevMainReadyAtMs = 0;
            setChoreoLedgerEntry('nodeAnimLedger', state.nodeAnimLedger, node.id, {
              startedAt: pollNow,
              scrollLeadMs: 0,
              sameBatchWaitMs: 0,
              baseSameBatchWaitMs: 0,
              minStartAtMs: undefined,
              baseMinStartAtMs: undefined,
              waitForBatchImpact: false,
              waitForPrevParentIds: [],
              waitForPrevNodeId: '',
              handoffFromThinking: true,
              geomLocked: true,
              spineDurMs: 0,
              avatarOffsetMs: 0,
              cardOffsetMs: 0,
              forkSpineDurMs: isPreworkHandoff ? 200 : 0,
              forkSegDurMs: isPreworkHandoff ? 200 : 0,
              forkRevealOffsetMs: isPreworkHandoff ? 360 : 0,
              durationMs: isPreworkHandoff ? 810 : 420,
              batchId,
              kind: node.kind,
              hasBranches: (node.branches || []).length > 0,
              hasRealText
            });
          } else {
            const prevNodeId = lastBatchMainNodeId || lastActivePrevMainNodeId || '';
            let prevRelWait = 0;
            if (lastBatchMainNodeId) {
              const prevEntry = state.nodeAnimLedger.get(lastBatchMainNodeId);
              if (prevEntry && !prevEntry.handoffFromThinking) {
                const prevCardOff = Number.isFinite(prevEntry.cardOffsetMs) ? prevEntry.cardOffsetMs : CHOREO_TIMING.nodeCardOffsetMs;
                prevRelWait = Math.max(0, getChoreoStartAt(prevEntry) + prevCardOff + 100 - pollNow);
              }
            }
            nodeSameBatchWait = Math.max(baseSameBatchWaitMs, prevRelWait);
            nodeMinStartAt = lastActivePrevMainReadyAtMs > pollNow
              ? (Number.isFinite(baseMinStartAtMs) ? Math.max(baseMinStartAtMs, lastActivePrevMainReadyAtMs) : lastActivePrevMainReadyAtMs)
              : baseMinStartAtMs;
            setChoreoLedgerEntry('nodeAnimLedger', state.nodeAnimLedger, node.id, {
              startedAt: pollNow,
              scrollLeadMs: 0,
              sameBatchWaitMs: nodeSameBatchWait,
              baseSameBatchWaitMs,
              minStartAtMs: nodeMinStartAt,
              baseMinStartAtMs,
              waitForBatchImpact: latestSameBatchImpactOffsetMs > 0,
              waitForPrevParentIds: [...prevBatchReturnParentIds],
              waitForPrevNodeId: prevNodeId,
              durationMs: CHOREO_TIMING.nodeTotalMs,
              batchId,
              kind: node.kind,
              hasBranches: (node.branches || []).length > 0,
              hasRealText
            });
            if (isMainRowNode) {
              lastBatchMainNodeId = node.id;
              lastActivePrevMainNodeId = '';
              lastActivePrevMainReadyAtMs = 0;
            }
          }
          hasChoreoEntriesInBatch = true;
        }
        const branchSameBatchWait = (!reducedMotion && isNewNode)
          ? (isHandoffNode ? (isPreworkHandoff ? 360 : 0) : (nodeSameBatchWait + (hasRealText ? CHOREO_TIMING.preworkForkLeadMs : CHOREO_TIMING.forkOnlyLeadMs)))
          : 0;
        const branchMinStartAt = (!reducedMotion && isNewNode && !isHandoffNode) ? nodeMinStartAt : undefined;
        let waveImpactSameBatchOffset = 0;
        let waveImpactPrevBatchBandAtMs = 0;
        const waveBranches = node?.branches || [];
        const shouldTriggerBubbles = Boolean(isDrawerMode() && state.interactionTone && waveBranches.length > 0);
        const bubbleInteractMap = shouldTriggerBubbles ? resolveParentBranchInteractions(node) : null;
        let nodeHasNewDispatchedBranch = false;
        let waveNewAckIdx = 0;

        for (const br of waveBranches) {
          if (!br?.id) continue;
          if (!state.seenBranchIds.has(br.id)) {
            nextNewBranches.add(br.id);
            nodeHasNewDispatchedBranch = true;
          }
          const prevStatus = state.branchStatusMap.get(br.id);
          const nextStatus = br.status || 'ok';
          if (nextStatus === 'running') {
            state.branchLiveReturnSeqMap.delete(br.id);
          } else if (
            (prevStatus === undefined || prevStatus === 'running') &&
            (nextStatus === 'ok' || nextStatus === 'warn') &&
            !state.branchLiveReturnSeqMap.has(br.id)
          ) {
            state.branchLiveReturnSeqMap.set(br.id, {
              batchSeq: batchId,
              observedAtMs: pollNow,
              coalesced: Boolean(coalescedBranchIds?.has(br.id))
            });
          }
          if (!reducedMotion) {
            const prevAnim = getActiveBranchAnim(br.id, pollNow);
            if (prevStatus === undefined && nextStatus === 'running') {
              const entry = {
                type: 'dispatch-run',
                prevStatus: 'absent',
                parentNodeId: node.id,
                waitForOwnNodeFork: Boolean(isNewNode),
                startedAt: pollNow,
                scrollLeadMs: 0,
                sameBatchWaitMs: branchSameBatchWait,
                minStartAtMs: branchMinStartAt,
                durationMs: CHOREO_TIMING.dispatchTotalMs,
                batchId
              };
              setChoreoLedgerEntry('branchAnimLedger', state.branchAnimLedger, br.id, entry, 'dispatch-run');
              state.branchPulseAnchors.set(br.id, getChoreoStartAt(entry) + CHOREO_TIMING.dispatchAvatarOffsetMs);
              hasChoreoEntriesInBatch = true;
            } else if (prevStatus === 'running' && (nextStatus === 'ok' || nextStatus === 'warn')) {
              const midFlightCutoff = Number.isFinite(prevAnim?.entryDurMs)
                ? prevAnim.entryDurMs + 100
                : CHOREO_TIMING.dispatchMidFlightCutoffMs;
              if (prevAnim?.type === 'dispatch-run' && prevAnim.elapsed < midFlightCutoff) {
                setChoreoLedgerEntry('branchAnimLedger', state.branchAnimLedger, br.id, {
                  type: 'fast-roundtrip',
                  prevStatus: 'absent',
                  parentNodeId: node.id,
                  waitForOwnNodeFork: Boolean(prevAnim.waitForOwnNodeFork),
                  ownForkLeadMs: prevAnim.ownForkLeadMs,
                  entryDurMs: prevAnim.entryDurMs,
                  avatarOffsetMs: prevAnim.avatarOffsetMs,
                  entryGeomLocked: Boolean(prevAnim.geomLocked),
                  startedAt: prevAnim.startedAt,
                  scrollLeadMs: prevAnim.scrollLeadMs || 0,
                  sameBatchWaitMs: prevAnim.sameBatchWaitMs || 0,
                  minStartAtMs: prevAnim.minStartAtMs,
                  durationMs: CHOREO_TIMING.fastTotalMs,
                  batchId: prevAnim.batchId || batchId
                });
                state.branchPulseAnchors.delete(br.id);
              } else {
                const prevTotal = Number.isFinite(prevAnim?.durationMs) ? prevAnim.durationMs : CHOREO_TIMING.dispatchTotalMs;
                const minStartAt = (prevAnim?.type === 'dispatch-run' && prevAnim.elapsed < prevTotal)
                  ? (prevAnim.effectiveStartAt + prevTotal)
                  : undefined;
                setChoreoLedgerEntry('branchAnimLedger', state.branchAnimLedger, br.id, {
                  type: 'merge-return',
                  prevStatus: 'running',
                  parentNodeId: node.id,
                  startedAt: pollNow,
                  scrollLeadMs: 0,
                  sameBatchWaitMs: 0,
                  minStartAtMs: minStartAt,
                  revealAtOffsetMs: 0,
                  prevBranchSnap: null,
                  durationMs: CHOREO_TIMING.mergeTotalMs,
                  batchId
                });
                state.branchPulseAnchors.delete(br.id);
                hasChoreoEntriesInBatch = true;
              }
            } else if (prevStatus === undefined && (nextStatus === 'ok' || nextStatus === 'warn')) {
              setChoreoLedgerEntry('branchAnimLedger', state.branchAnimLedger, br.id, {
                type: 'fast-roundtrip',
                prevStatus: 'absent',
                parentNodeId: node.id,
                waitForOwnNodeFork: Boolean(isNewNode),
                startedAt: pollNow,
                scrollLeadMs: 0,
                sameBatchWaitMs: branchSameBatchWait,
                minStartAtMs: branchMinStartAt,
                durationMs: CHOREO_TIMING.fastTotalMs,
                batchId
              }, 'fast-roundtrip');
              hasChoreoEntriesInBatch = true;
            } else if ((prevStatus === undefined || prevStatus === 'running') && nextStatus === 'blocked') {
              const isFromRun = prevStatus === 'running';
              const prevSnap = isFromRun ? cloneBranchCardSnap(prevBranchObjMap.get(br.id)) : null;
              setChoreoLedgerEntry('branchAnimLedger', state.branchAnimLedger, br.id, {
                type: 'dispatch-blocked',
                prevStatus: prevStatus || 'absent',
                parentNodeId: node.id,
                waitForOwnNodeFork: Boolean(!isFromRun && isNewNode),
                startedAt: pollNow,
                scrollLeadMs: 0,
                sameBatchWaitMs: isFromRun ? 0 : branchSameBatchWait,
                minStartAtMs: isFromRun ? undefined : branchMinStartAt,
                revealAtOffsetMs: isFromRun ? CHOREO_TIMING.blockedFromRunRevealOffsetMs : undefined,
                prevBranchSnap: prevSnap,
                durationMs: isFromRun ? CHOREO_TIMING.blockedFromRunTotalMs : CHOREO_TIMING.blockedTotalMs,
                batchId
              });
              state.branchPulseAnchors.delete(br.id);
              hasChoreoEntriesInBatch = true;
            } else if ((prevStatus === 'ok' || prevStatus === 'warn' || prevStatus === 'blocked') && nextStatus === 'running') {
              if (state.branchAnimLedger.has(br.id)) {
                deleteChoreoLedgerEntry('branchAnimLedger', state.branchAnimLedger, br.id, 'reset');
              }
              if (!state.branchPulseAnchors.has(br.id)) {
                state.branchPulseAnchors.set(br.id, pollNow);
              }
            }

            const curBrAnim = getActiveBranchAnim(br.id, pollNow);
            if (curBrAnim?.type === 'merge-return' || curBrAnim?.type === 'fast-roundtrip') {
              const impactOffset = curBrAnim.type === 'merge-return'
                ? (Number.isFinite(curBrAnim.impactOffsetMs) ? curBrAnim.impactOffsetMs : CHOREO_TIMING.mergeImpactOffsetMs)
                : (Number.isFinite(curBrAnim.impactOffsetMs) ? curBrAnim.impactOffsetMs : CHOREO_TIMING.fastImpactOffsetMs);
              const impactAt = curBrAnim.effectiveStartAt + impactOffset;
              if (curBrAnim.batchId === batchId) {
                const relOffset = Math.max(0, impactAt - pollNow);
                if (relOffset > latestSameBatchImpactOffsetMs) latestSameBatchImpactOffsetMs = relOffset;
                if (relOffset > waveImpactSameBatchOffset) waveImpactSameBatchOffset = relOffset;
              } else {
                if (node?.id) prevBatchReturnParentIds.add(node.id);
                const nextNodeResumeAt = impactAt + CHOREO_TIMING.mergeNextNodePauseMs;
                const bandResumeAt = impactAt + CHOREO_TIMING.mergePostImpactPauseMs;
                if (nextNodeResumeAt > pollNow && nextNodeResumeAt > latestPrevBatchNextNodeAtMs) {
                  latestPrevBatchNextNodeAtMs = nextNodeResumeAt;
                }
                if (bandResumeAt > pollNow && bandResumeAt > waveImpactPrevBatchBandAtMs) {
                  waveImpactPrevBatchBandAtMs = bandResumeAt;
                }
              }
            }
          }

          if (shouldTriggerBubbles) {
            const bIdent = parseModelIdentity(br.providerLabel, br.lane, br.modeTag);
            const bInteract = bubbleInteractMap?.get(br) || null;
            if (nextStatus === 'running') {
              const existingBubble = bubbleRuntime.entries.get(`branch:${br.id}`);
              if (existingBubble) {
                const hadPending = Boolean(existingBubble.pendingUpdate);
                existingBubble.queuedDeliver = null;
                existingBubble.pendingUpdate = null;
                if (existingBubble.nextTimer) { clearTimeout(existingBubble.nextTimer); existingBubble.nextTimer = 0; }
                if (existingBubble.kind === 'deliver') {
                  removeBubbleEntry(`branch:${br.id}`);
                } else if (hadPending && existingBubble.shown && !existingBubble.fadeTimer && !existingBubble.isFadingOut && !existingBubble.isHovered) {
                  scheduleBubbleDismissTimers(existingBubble, { resetHold: false, now: pollNow });
                }
              }
            }
            if (prevStatus === undefined && nextStatus === 'running') {
              if (bInteract?.ack) {
                const staggerIdx = waveNewAckIdx++;
                enqueueFloatingBubble({
                  key: `branch:${br.id}`,
                  kind: 'ack',
                  anchorType: 'branch',
                  targetId: br.id,
                  brandColor: bIdent.colorVar,
                  text: formatFloatBubbleText(bInteract.ack),
                  showAtMs: pollNow + (reducedMotion ? 0 : (CHOREO_TIMING.dispatchCardOffsetMs + CHOREO_TIMING.dispatchCardDurMs + BUBBLE_QUIET_ACK_MS + staggerIdx * BUBBLE_ACK_STAGGER_MS)),
                  syncChoreo: reducedMotion ? null : { type: 'branch-ack', id: br.id, staggerIdx }
                });
              }
            } else if (prevStatus === 'running' && (nextStatus === 'ok' || nextStatus === 'warn')) {
              if (bInteract?.deliver) {
                const curBrAnimDeliv = !reducedMotion ? getActiveBranchAnim(br.id, pollNow) : null;
                const delivImpOff = curBrAnimDeliv
                  ? (Number.isFinite(curBrAnimDeliv.impactOffsetMs)
                      ? curBrAnimDeliv.impactOffsetMs
                      : (curBrAnimDeliv.type === 'fast-roundtrip' ? CHOREO_TIMING.fastImpactOffsetMs : CHOREO_TIMING.mergeImpactOffsetMs))
                  : CHOREO_TIMING.mergeImpactOffsetMs;
                const deliverShowAt = reducedMotion
                  ? pollNow
                  : ((curBrAnimDeliv ? getChoreoStartAt(curBrAnimDeliv) : pollNow) + delivImpOff + BUBBLE_QUIET_DELIVER_MS);
                enqueueFloatingBubble({
                  key: `branch:${br.id}`,
                  kind: 'deliver',
                  anchorType: 'branch',
                  targetId: br.id,
                  brandColor: bIdent.colorVar,
                  isWarn: nextStatus === 'warn',
                  skipRunningGuard: true,
                  text: formatFloatBubbleText(bInteract.deliver),
                  showAtMs: deliverShowAt,
                  syncChoreo: reducedMotion ? null : { type: 'branch-deliver', id: br.id }
                });
              }
            } else if (prevStatus === undefined && (nextStatus === 'ok' || nextStatus === 'warn')) {
              const staggerIdx = bInteract?.ack ? waveNewAckIdx++ : 0;
              const delivSpec = bInteract?.deliver
                ? {
                    kind: 'deliver',
                    anchorType: 'branch',
                    targetId: br.id,
                    brandColor: bIdent.colorVar,
                    isWarn: nextStatus === 'warn',
                    skipRunningGuard: true,
                    text: formatFloatBubbleText(bInteract.deliver),
                    showAtMs: pollNow + (reducedMotion ? 0 : (CHOREO_TIMING.fastImpactOffsetMs + BUBBLE_QUIET_DELIVER_MS))
                  }
                : null;
              if (bInteract?.ack) {
                enqueueFloatingBubble({
                  key: `branch:${br.id}`,
                  kind: 'ack',
                  anchorType: 'branch',
                  targetId: br.id,
                  brandColor: bIdent.colorVar,
                  text: formatFloatBubbleText(bInteract.ack),
                  showAtMs: pollNow + (reducedMotion ? 0 : (CHOREO_TIMING.fastAvatarOffsetMs + CHOREO_TIMING.fastAvatarDurMs + 120 + staggerIdx * BUBBLE_ACK_STAGGER_MS)),
                  syncChoreo: reducedMotion ? null : { type: 'branch-ack', id: br.id, staggerIdx },
                  queuedDeliver: reducedMotion ? null : delivSpec
                });
              } else if (delivSpec) {
                enqueueFloatingBubble({
                  key: `branch:${br.id}`,
                  ...delivSpec,
                  syncChoreo: reducedMotion ? null : { type: 'branch-deliver', id: br.id }
                });
              }
            }
          }
        }

        if (shouldTriggerBubbles && nodeHasNewDispatchedBranch) {
          const planIdent = parseModelIdentity(node.model, 'planner', '');
          const completedWaveBranches = waveBranches.filter((b) => b.status === 'ok' || b.status === 'warn');
          const groupInteract = pickGroupInteraction(node, waveBranches, completedWaveBranches, bubbleInteractMap);
          if (groupInteract.dispatchText) {
            const forkQuietDelay = hasRealText
              ? Math.max(CHOREO_TIMING.nodeCardOffsetMs + CHOREO_TIMING.nodeCardDurMs, CHOREO_TIMING.preworkForkLeadMs) + BUBBLE_QUIET_DISPATCH_MS
              : CHOREO_TIMING.forkSpineDurMs + BUBBLE_QUIET_DISPATCH_MS;
            enqueueFloatingBubble({
              key: `fork:${node.id}`,
              kind: 'dispatch',
              anchorType: 'fork',
              targetId: node.id,
              brandColor: planIdent.colorVar,
              text: formatFloatBubbleText(groupInteract.dispatchText),
              showAtMs: pollNow + (reducedMotion ? 0 : forkQuietDelay),
              syncChoreo: reducedMotion ? null : { type: 'fork', id: node.id }
            });
          }
        }

        const isWaveJustMerged = Boolean(
          node?.id &&
          waveBranches.length > 0 &&
          !prevMergedParentIds.has(node.id) &&
          !waveBranches.some((b) => b?.status === 'running') &&
          waveBranches.some((b) => b?.status === 'ok' || b?.status === 'warn')
        );

        if (shouldTriggerBubbles && isWaveJustMerged) {
          const planIdent = parseModelIdentity(node.model, 'planner', '');
          const completedWaveBranches = waveBranches.filter((b) => b.status === 'ok' || b.status === 'warn');
          const groupInteract = pickGroupInteraction(node, waveBranches, completedWaveBranches, bubbleInteractMap);
          if (groupInteract.praiseText) {
            const praiseWaitMs = (waveImpactSameBatchOffset > 0 ? waveImpactSameBatchOffset + CHOREO_TIMING.mergePostImpactPauseMs : 0) +
              CHOREO_TIMING.mergeBandDurMs + BUBBLE_QUIET_PRAISE_MS;
            enqueueFloatingBubble({
              key: `merge:${node.id}`,
              kind: 'praise',
              anchorType: 'merge',
              targetId: node.id,
              brandColor: planIdent.colorVar,
              isWarn: completedWaveBranches.some((b) => b.status === 'warn'),
              text: formatFloatBubbleText(groupInteract.praiseText),
              showAtMs: pollNow + (reducedMotion ? 0 : praiseWaitMs),
              syncChoreo: reducedMotion ? null : { type: 'merge', id: node.id }
            });
          }
        }

        if (node?.id && prevMergedParentIds.has(node.id) && waveBranches.some((b) => b?.status === 'running') && state.mergeAnimLedger.has(node.id)) {
          deleteChoreoLedgerEntry('mergeAnimLedger', state.mergeAnimLedger, node.id, 'reset');
        }

        if (
          !reducedMotion &&
          isWaveJustMerged &&
          (waveImpactSameBatchOffset > 0 || waveImpactPrevBatchBandAtMs > pollNow)
        ) {
          setChoreoLedgerEntry('mergeAnimLedger', state.mergeAnimLedger, node.id, {
            parentId: node.id,
            waitForSameBatchWave: waveImpactSameBatchOffset > 0,
            waitForPrevBatchWave: waveImpactPrevBatchBandAtMs > pollNow,
            startedAt: pollNow,
            scrollLeadMs: 0,
            sameBatchWaitMs: waveImpactSameBatchOffset > 0 ? waveImpactSameBatchOffset + CHOREO_TIMING.mergePostImpactPauseMs : 0,
            minStartAtMs: waveImpactPrevBatchBandAtMs > pollNow ? waveImpactPrevBatchBandAtMs : undefined,
            durationMs: CHOREO_TIMING.mergeBandDurMs + 120,
            batchId
          });
          hasChoreoEntriesInBatch = true;
        }
      }
      const nextCpInfo = inspectTimelineCheckpoints(nextTimeline);
      if (state.activeWaitingCheckpointId && state.activeWaitingCheckpointId !== nextCpInfo.waitingCheckpointId) {
        if (nextCpInfo.checkpoints.some((cp) => cp.id === state.activeWaitingCheckpointId)) {
          state.checkpointSettledAtMap.set(state.activeWaitingCheckpointId, pollNow);
        }
      }
      let shouldChoreoCheckpoint = false;
      if (!reducedMotion) {
        for (const cp of nextCpInfo.checkpoints) {
          if (!cp?.id || state.seenCheckpointIds.has(cp.id)) continue;
          let cpSameBatchImpactOffsetMs = 0;
          let cpPrevBatchResumeAtMs = 0;
          for (const bid of (cp.branchIds || [])) {
            const curBrAnim = getActiveBranchAnim(bid, pollNow);
            if (curBrAnim?.type === 'merge-return' || curBrAnim?.type === 'fast-roundtrip') {
              const impactOffset = curBrAnim.type === 'merge-return'
                ? (Number.isFinite(curBrAnim.impactOffsetMs) ? curBrAnim.impactOffsetMs : CHOREO_TIMING.mergeImpactOffsetMs)
                : (Number.isFinite(curBrAnim.impactOffsetMs) ? curBrAnim.impactOffsetMs : CHOREO_TIMING.fastImpactOffsetMs);
              const impactAt = curBrAnim.effectiveStartAt + impactOffset;
              if (curBrAnim.batchId === batchId) {
                const relOffset = Math.max(0, impactAt - pollNow);
                if (relOffset > cpSameBatchImpactOffsetMs) cpSameBatchImpactOffsetMs = relOffset;
              } else {
                const resumeAt = impactAt + CHOREO_TIMING.mergeNextNodePauseMs;
                if (resumeAt > pollNow && resumeAt > cpPrevBatchResumeAtMs) cpPrevBatchResumeAtMs = resumeAt;
              }
            }
          }
          const cpWaitMs = cpSameBatchImpactOffsetMs > 0
            ? cpSameBatchImpactOffsetMs + CHOREO_TIMING.mergeNextNodePauseMs
            : 0;
          const cpMinStartAt = cpPrevBatchResumeAtMs > pollNow ? cpPrevBatchResumeAtMs : undefined;
          const cpEntry = {
            startedAt: pollNow,
            scrollLeadMs: 0,
            sameBatchWaitMs: cpWaitMs,
            baseSameBatchWaitMs: cpWaitMs,
            minStartAtMs: cpMinStartAt,
            baseMinStartAtMs: cpMinStartAt,
            waitForBatchImpact: false,
            waitForBranchIds: [...(cp.branchIds || [])],
            parentNodeId: cp.parentId || '',
            waitForPrevParentIds: [],
            waitForPrevNodeId: '',
            durationMs: CHOREO_TIMING.nodeTotalMs,
            batchId,
            kind: 'checkpoint',
            hasBranches: false,
            hasRealText: true
          };
          setChoreoLedgerEntry('nodeAnimLedger', state.nodeAnimLedger, cp.id, cpEntry, 'checkpoint');
          state.branchPulseAnchors.set(cp.id, getChoreoStartAt(cpEntry) + CHOREO_TIMING.nodeAvatarOffsetMs);
          hasChoreoEntriesInBatch = true;
          shouldChoreoCheckpoint = true;
        }
      }
      const nextRenderedBottomThinking = nextIsThinking && !nextCpInfo.suppressPartialThinking;
      if (!nextRenderedBottomThinking && nextCpInfo.suppressPartialThinking) {
        deleteChoreoLedgerEntry('nodeAnimLedger', state.nodeAnimLedger, '__live_thinking__', 'thinking-suppressed');
      }
      const isThinkingRelay = Boolean(
        prevRenderedBottomThinking &&
        nextRenderedBottomThinking &&
        (nextNewNodes.size > 0 || nextNewBranches.size > 0)
      );
      const shouldChoreoThinking = Boolean(
        (!prevRenderedBottomThinking && nextRenderedBottomThinking) || isThinkingRelay
      );
      if (!reducedMotion && shouldChoreoThinking) {
        const isGraceBlink = Boolean(!isThinkingRelay && thinkingGraceActive && nextNewNodes.size === 0);
        if (!isGraceBlink) {
          let baseThinkSameBatchWait = latestSameBatchImpactOffsetMs > 0
            ? latestSameBatchImpactOffsetMs + CHOREO_TIMING.mergeNextNodePauseMs
            : 0;
          const baseThinkMinStartAt = latestPrevBatchNextNodeAtMs > pollNow ? latestPrevBatchNextNodeAtMs : undefined;
          if (isThinkingRelay) {
            if (firstNewPlanner?.id) {
              const pnEntry = state.nodeAnimLedger.get(firstNewPlanner.id);
              if (pnEntry) {
                const pnEnd = getChoreoStartAt(pnEntry) + (Number.isFinite(pnEntry.durationMs) ? pnEntry.durationMs : CHOREO_TIMING.nodeTotalMs);
                const relWait = Math.max(0, pnEnd - pollNow);
                if (relWait > baseThinkSameBatchWait) baseThinkSameBatchWait = relWait;
              }
            }
            for (const bid of nextNewBranches) {
              const brEntry = state.branchAnimLedger.get(bid);
              if (brEntry) {
                const brEnd = getChoreoStartAt(brEntry) + (Number.isFinite(brEntry.durationMs) ? brEntry.durationMs : CHOREO_TIMING.dispatchTotalMs);
                const relWait = Math.max(0, brEnd - pollNow);
                if (relWait > baseThinkSameBatchWait) baseThinkSameBatchWait = relWait;
              }
            }
          }
          const thinkPrevNodeId = lastBatchMainNodeId || lastActivePrevMainNodeId || '';
          let thinkPrevRelWait = 0;
          if (lastBatchMainNodeId) {
            const prevEntry = state.nodeAnimLedger.get(lastBatchMainNodeId);
            if (prevEntry && !prevEntry.handoffFromThinking) {
              const prevCardOff = Number.isFinite(prevEntry.cardOffsetMs) ? prevEntry.cardOffsetMs : CHOREO_TIMING.nodeCardOffsetMs;
              thinkPrevRelWait = Math.max(0, getChoreoStartAt(prevEntry) + prevCardOff + 100 - pollNow);
            }
          }
          const thinkSameBatchWait = Math.max(baseThinkSameBatchWait, thinkPrevRelWait);
          const thinkMinStartAt = lastActivePrevMainReadyAtMs > pollNow
            ? (Number.isFinite(baseThinkMinStartAt) ? Math.max(baseThinkMinStartAt, lastActivePrevMainReadyAtMs) : lastActivePrevMainReadyAtMs)
            : baseThinkMinStartAt;
          const thinkEntry = {
            startedAt: pollNow,
            scrollLeadMs: 0,
            sameBatchWaitMs: thinkSameBatchWait,
            baseSameBatchWaitMs: baseThinkSameBatchWait,
            minStartAtMs: thinkMinStartAt,
            baseMinStartAtMs: baseThinkMinStartAt,
            waitForBatchImpact: latestSameBatchImpactOffsetMs > 0,
            waitForPrevParentIds: [...prevBatchReturnParentIds],
            waitForPrevNodeId: thinkPrevNodeId,
            durationMs: CHOREO_TIMING.nodeTotalMs,
            batchId,
            kind: 'thinking',
            hasBranches: false,
            hasRealText: true
          };
          setChoreoLedgerEntry('nodeAnimLedger', state.nodeAnimLedger, '__live_thinking__', thinkEntry, 'thinking-start');
          state.branchPulseAnchors.set('__live_thinking__', getChoreoStartAt(thinkEntry) + CHOREO_TIMING.nodeAvatarOffsetMs);
          hasChoreoEntriesInBatch = true;
        } else if (!state.branchPulseAnchors.has('__live_thinking__')) {
          state.branchPulseAnchors.set('__live_thinking__', pollNow);
        }
      }
      state.pendingNewNodeIds = nextNewNodes;
      state.pendingNewBranchIds = nextNewBranches;
      state.pendingSvgLineDraw = nextNewNodes.size > 0 || nextNewBranches.size > 0 || shouldChoreoThinking || shouldChoreoCheckpoint;
    } else {
      state.pendingNewNodeIds.clear();
      state.pendingNewBranchIds.clear();
      state.pendingSvgLineDraw = false;
    }
    const hasNewProgress =
      state.pendingNewNodeIds.size > 0 ||
      state.pendingNewBranchIds.size > 0 ||
      (Boolean(prevProgressSig) && nextProgressSig !== prevProgressSig);
    syncSeenBaseline(nextTimeline, targetConvId, { preserveLedger: true });
    state.activeTimeline = nextTimeline;
    syncAutoFollowInterval();
    renderLineage();
    renderHud();
    if (wasPinned) {
      renderTimeline({
        scrollMode: 'smooth',
        choreoBatchId: hasChoreoEntriesInBatch ? batchId : 0,
        allowShiftChoreo: true
      });
    } else {
      if (hasNewProgress) {
        state.hasUnseenUpdates = true;
      }
      renderTimeline({ scrollMode: 'keep', allowShiftChoreo: true });
    }
    renderDrawerTopbar();
  }

  // ═══ §9 增量轮询、数据源切换与在线探测 ═══
  function flushReturnCoalesce(parentId, expectedConvEpoch, expectedModeEpoch, expectedConvId) {
    const hold = state.pendingReturnCoalesce.get(parentId);
    if (!hold) return;
    if (hold.timer) clearTimeout(hold.timer);
    state.pendingReturnCoalesce.delete(parentId);
    if (
      state.dataMode !== 'live' ||
      state.isLoadingConv ||
      state.convEpoch !== expectedConvEpoch ||
      state.modeEpoch !== expectedModeEpoch ||
      state.activeConvId !== expectedConvId
    ) {
      if (
        state.convEpoch === expectedConvEpoch &&
        state.modeEpoch === expectedModeEpoch &&
        state.activeConvId === expectedConvId
      ) {
        state.activeEtag = '';
      }
      if (state.pendingReturnCoalesce.size === 0) {
        state.latestRawLiveTimeline = null;
      }
      return;
    }
    const rawTimeline = state.latestRawLiveTimeline;
    if (state.pendingReturnCoalesce.size === 0) {
      state.latestRawLiveTimeline = null;
    }
    if (!rawTimeline) return;
    const coalescedBranchIds = hold.heldBranchIds.size >= 2 ? new Set(hold.heldBranchIds) : null;
    const nextTimeline = state.pendingReturnCoalesce.size > 0
      ? projectTimelineWithCoalesceHold(rawTimeline)
      : rawTimeline;
    commitLiveTimelineUpdate(nextTimeline, expectedConvId, { coalescedBranchIds });
  }

  async function pollIncrementalTimeline() {
    if (
      state.dataMode !== 'live' ||
      !state.autoFollow ||
      document.visibilityState !== 'visible' ||
      (isDrawerMode() && !drawerRuntime.hostVisible) ||
      state.isPolling ||
      state.isLoadingConv
    ) {
      return;
    }
    const targetModeEpoch = state.modeEpoch;
    const targetFollowEpoch = state.followEpoch;
    const targetConvEpoch = state.convEpoch;
    const targetSyncEpoch = drawerRuntime.syncEpoch;
    const latestHostConvId = getEffectiveHostConvId();
    const hostChanged = Boolean(latestHostConvId && latestHostConvId !== state.hostConvId);
    let switchToId = '';
    state.isPolling = true;
    try {
      // 1. 轻量同步对话列表与最新发话标记（不跨窗抢切当前锁定对话）
      try {
        const convRes = await apiFetch(
          conversationsUrl(hostChanged ? latestHostConvId : (state.activeConvId || state.hostConvId))
        );
        if (
          state.dataMode !== 'live' ||
          !state.autoFollow ||
          state.isLoadingConv ||
          state.modeEpoch !== targetModeEpoch ||
          state.followEpoch !== targetFollowEpoch ||
          state.convEpoch !== targetConvEpoch ||
          drawerRuntime.syncEpoch !== targetSyncEpoch
        ) {
          return;
        }
        if (convRes.ok) {
          const convData = await convRes.json();
          if (
            state.dataMode !== 'live' ||
            !state.autoFollow ||
            state.isLoadingConv ||
            state.modeEpoch !== targetModeEpoch ||
            state.followEpoch !== targetFollowEpoch ||
            state.convEpoch !== targetConvEpoch ||
            drawerRuntime.syncEpoch !== targetSyncEpoch
          ) {
            return;
          }
          if (hostChanged) {
            state.hostConvId = latestHostConvId;
          }
          const hint = syncConversationsPayload(convData);

          if (!state.activeConvId) {
            if (isDrawerMode() && latestHostConvId && VALID_CONV_ID_RE.test(latestHostConvId)) {
              switchToId = latestHostConvId;
            } else {
              const initial = pickInitialConversation(state.conversations, hint);
              if (initial) switchToId = initial.id;
            }
          } else if (
            !state.userPinnedConv &&
            latestHostConvId &&
            VALID_CONV_ID_RE.test(latestHostConvId) &&
            latestHostConvId !== state.activeConvId &&
            (isDrawerMode() || (hostChanged && state.conversations.some((c) => c.id === latestHostConvId)))
          ) {
            switchToId = latestHostConvId;
          }
        }
      } catch {
        // Continue timeline check for current conversation if list fetch transiently fails
      }

      if (
        !switchToId &&
        isDrawerMode() &&
        !state.userPinnedConv &&
        drawerRuntime.syncEpoch === targetSyncEpoch
      ) {
        const currentHostId = getEffectiveHostConvId();
        if (
          currentHostId &&
          VALID_CONV_ID_RE.test(currentHostId) &&
          currentHostId !== state.activeConvId
        ) {
          switchToId = currentHostId;
        }
      }

      if (!switchToId) {
        const targetConvId = state.activeConvId;
        const targetConvEpochInner = state.convEpoch;
        if (!targetConvId) return;

        const headers = state.activeEtag ? { 'If-None-Match': state.activeEtag } : {};
        const res = await apiFetch(`/api/timeline?id=${encodeURIComponent(targetConvId)}&ai=${state.aiCondense ? '1' : '0'}`, headers);
        if (
          state.dataMode !== 'live' ||
          !state.autoFollow ||
          state.modeEpoch !== targetModeEpoch ||
          state.convEpoch !== targetConvEpochInner ||
          state.followEpoch !== targetFollowEpoch ||
          state.activeConvId !== targetConvId
        ) {
          return;
        }
        if (res.status === 304) return;
        if (res.status === 404 && isDrawerMode()) {
          state.activeEtag = '';
          state.activeTimeline = null;
          syncSeenBaseline(null, targetConvId);
          syncAutoFollowInterval();
          renderLineage();
          renderHud();
          renderDrawerTopbar();
          renderEmptyTimelineState('empty');
          return;
        }
        if (!res.ok) return;
        const nextEtag = res.headers.get('ETag') || '';
        const data = await res.json();
        if (
          state.dataMode !== 'live' ||
          !state.autoFollow ||
          state.modeEpoch !== targetModeEpoch ||
          state.convEpoch !== targetConvEpochInner ||
          state.followEpoch !== targetFollowEpoch ||
          state.activeConvId !== targetConvId
        ) {
          return;
        }
        if (data && data.timeline) {
          state.activeEtag = nextEtag;
          const rawTimeline = data.timeline;
          const pollNow = Date.now();
          // 4a. Flush any expired holds before evaluating the fresh payload so late branches stay in a new batch.
          const expiredHolds = [];
          for (const [holdParentId, hold] of [...state.pendingReturnCoalesce.entries()]) {
            if (
              hold.convEpoch !== targetConvEpochInner ||
              hold.modeEpoch !== targetModeEpoch ||
              hold.convId !== targetConvId
            ) {
              if (hold.timer) clearTimeout(hold.timer);
              state.pendingReturnCoalesce.delete(holdParentId);
              continue;
            }
            if (pollNow < hold.startedAtMs || pollNow >= hold.deadlineAtMs) {
              if (hold.timer) clearTimeout(hold.timer);
              state.pendingReturnCoalesce.delete(holdParentId);
              expiredHolds.push(hold);
            }
          }
          if (expiredHolds.length > 0 && state.latestRawLiveTimeline) {
            const expiredCoalescedIds = new Set();
            for (const eh of expiredHolds) {
              if (eh.heldBranchIds.size >= 2) {
                for (const bid of eh.heldBranchIds) expiredCoalescedIds.add(bid);
              }
            }
            const flushTl = state.pendingReturnCoalesce.size > 0
              ? projectTimelineWithCoalesceHold(state.latestRawLiveTimeline)
              : state.latestRawLiveTimeline;
            if (state.pendingReturnCoalesce.size === 0) {
              state.latestRawLiveTimeline = null;
            }
            commitLiveTimelineUpdate(flushTl, targetConvId, {
              coalescedBranchIds: expiredCoalescedIds.size >= 2 ? expiredCoalescedIds : null
            });
          } else if (state.pendingReturnCoalesce.size === 0) {
            state.latestRawLiveTimeline = null;
          }

          // 4b. Evaluate incoming payload against the 2-second return coalesce window (per parentId).
          const hasBaseline = state.seenConvId === targetConvId && (state.seenBaselineReady || state.seenNodeIds.size > 0 || state.branchStatusMap.size > 0);
          const rawNodes = Array.isArray(rawTimeline.nodes) ? rawTimeline.nodes : [];
          const shouldReleaseHoldForNode = (nIdx, newlyDone, existingHold = null) => {
            const freshDone = existingHold?.heldBranchIds?.size
              ? newlyDone.filter((b) => !existingHold.heldBranchIds.has(b.id))
              : newlyDone;
            let seenMidPlanner = false;
            for (let j = nIdx + 1; j < rawNodes.length; j++) {
              const nd = rawNodes[j];
              if (!nd) continue;
              if (nd.kind === 'user' || nd.kind === 'dialogue_group') {
                return Boolean(nd.id && !state.seenNodeIds.has(nd.id));
              }
              if (nd.kind === 'planner') {
                const isNewPlanner = Boolean(nd.id && !state.seenNodeIds.has(nd.id));
                if (!seenMidPlanner) {
                  if (isNewPlanner) return true;
                  seenMidPlanner = true;
                }
                if (!isNewPlanner && freshDone.length > 0) {
                  const ndStep = Number.isSafeInteger(nd.stepIndex) ? nd.stepIndex : null;
                  const ndMs = Number.isFinite(nd.timestampMs) ? nd.timestampMs : null;
                  const landsBeforeSeenPlanner = freshDone.some((b) => {
                    if (ndStep !== null && Number.isSafeInteger(b?.completedStepIndex)) {
                      return b.completedStepIndex < ndStep;
                    }
                    const bMs = Number.isFinite(b?.completedMs)
                      ? b.completedMs
                      : (Number.isFinite(b?.startMs) && b?.durationSec !== null && b?.durationSec !== undefined && Number.isFinite(Number(b.durationSec))
                          ? b.startMs + Number(b.durationSec) * 1000
                          : null);
                    if (ndMs !== null && bMs !== null) {
                      return bMs < ndMs;
                    }
                    return false;
                  });
                  if (landsBeforeSeenPlanner) return true;
                }
              }
            }
            return false;
          };

          if (!hasBaseline) {
            clearReturnCoalesceTimers();
            commitLiveTimelineUpdate(rawTimeline, targetConvId);
          } else {
            const seenRawNodeIds = new Set();
            const immediateCoalescedIds = new Set();
            for (let nIdx = 0; nIdx < rawNodes.length; nIdx++) {
              const node = rawNodes[nIdx];
              if (node?.id) seenRawNodeIds.add(node.id);
              if (node?.kind !== 'planner' || !node?.id) continue;
              const waveBranches = Array.isArray(node.branches) ? node.branches : [];
              const existingHold = state.pendingReturnCoalesce.get(node.id) || null;
              const remainingRunning = waveBranches.filter((b) => b?.status === 'running').length;
              const newlyDone = waveBranches.filter(
                (b) => b?.id && state.branchStatusMap.get(b.id) === 'running' && (b.status === 'ok' || b.status === 'warn')
              );
              const hasNewFollow = shouldReleaseHoldForNode(nIdx, newlyDone, existingHold);
              const anyCheckinNote = newlyDone.some((b) => Boolean(b.checkinNote?.brief || b.checkinNote?.text));

              if (existingHold && (remainingRunning === 0 || hasNewFollow || anyCheckinNote || newlyDone.length === 0)) {
                if (existingHold.timer) clearTimeout(existingHold.timer);
                state.pendingReturnCoalesce.delete(node.id);
                if (newlyDone.length >= 2) {
                  for (const b of newlyDone) immediateCoalescedIds.add(b.id);
                }
              } else if (newlyDone.length > 0 && remainingRunning > 0 && !hasNewFollow && !anyCheckinNote && state.seenNodeIds.has(node.id)) {
                const prevNode = (state.activeTimeline?.nodes || []).find((pn) => pn?.id === node.id) || null;
                const prevBrMap = new Map();
                for (const pbr of (prevNode?.branches || [])) {
                  if (pbr?.id) prevBrMap.set(pbr.id, pbr);
                }
                const nextHeldIds = new Set(newlyDone.map((b) => b.id));
                if (existingHold) {
                  for (const bid of [...existingHold.heldBranchIds]) {
                    if (!nextHeldIds.has(bid)) {
                      existingHold.heldBranchIds.delete(bid);
                      existingHold.prevBranchSnaps.delete(bid);
                    }
                  }
                  for (const b of newlyDone) {
                    if (!existingHold.heldBranchIds.has(b.id)) {
                      existingHold.heldBranchIds.add(b.id);
                      const prevSnap = prevBrMap.get(b.id);
                      if (prevSnap) existingHold.prevBranchSnaps.set(b.id, { ...prevSnap });
                    }
                  }
                  if (existingHold.heldBranchIds.size === 0) {
                    if (existingHold.timer) clearTimeout(existingHold.timer);
                    state.pendingReturnCoalesce.delete(node.id);
                  }
                } else {
                  const heldBranchIds = new Set();
                  const prevBranchSnaps = new Map();
                  for (const b of newlyDone) {
                    heldBranchIds.add(b.id);
                    const prevSnap = prevBrMap.get(b.id);
                    if (prevSnap) prevBranchSnaps.set(b.id, { ...prevSnap });
                  }
                  const holdParentId = node.id;
                  const holdConvEpoch = targetConvEpochInner;
                  const holdModeEpoch = targetModeEpoch;
                  const holdConvId = targetConvId;
                  const timer = setTimeout(
                    () => flushReturnCoalesce(holdParentId, holdConvEpoch, holdModeEpoch, holdConvId),
                    RETURN_COALESCE_WINDOW_MS
                  );
                  state.pendingReturnCoalesce.set(holdParentId, {
                    parentId: holdParentId,
                    startedAtMs: pollNow,
                    deadlineAtMs: pollNow + RETURN_COALESCE_WINDOW_MS,
                    heldBranchIds,
                    prevBranchSnaps,
                    prevLiveActivity: state.activeTimeline?.liveActivity ? { ...state.activeTimeline.liveActivity } : null,
                    timer,
                    convEpoch: holdConvEpoch,
                    modeEpoch: holdModeEpoch,
                    convId: holdConvId
                  });
                }
              } else if (!existingHold && newlyDone.length >= 2 && (remainingRunning === 0 || hasNewFollow || anyCheckinNote)) {
                for (const b of newlyDone) immediateCoalescedIds.add(b.id);
              }
            }
            for (const [holdParentId, hold] of [...state.pendingReturnCoalesce.entries()]) {
              if (!seenRawNodeIds.has(holdParentId)) {
                if (hold.timer) clearTimeout(hold.timer);
                state.pendingReturnCoalesce.delete(holdParentId);
              }
            }

            // 4c. Commit projection while holding, or commit raw immediately when nothing is held.
            const coalescedArg = immediateCoalescedIds.size >= 2 ? immediateCoalescedIds : null;
            if (state.pendingReturnCoalesce.size > 0) {
              state.latestRawLiveTimeline = rawTimeline;
              const projected = projectTimelineWithCoalesceHold(rawTimeline);
              if (
                immediateCoalescedIds.size > 0 ||
                buildTimelineProgressSig(projected) !== buildTimelineProgressSig(state.activeTimeline)
              ) {
                commitLiveTimelineUpdate(projected, targetConvId, { coalescedBranchIds: coalescedArg });
              }
            } else {
              state.latestRawLiveTimeline = null;
              commitLiveTimelineUpdate(rawTimeline, targetConvId, { coalescedBranchIds: coalescedArg });
            }
          }
        }
      }
    } catch {
      // Ignore transient poll errors
    } finally {
      state.isPolling = false;
    }

    if (
      switchToId &&
      state.dataMode === 'live' &&
      state.autoFollow &&
      state.modeEpoch === targetModeEpoch &&
      state.followEpoch === targetFollowEpoch &&
      state.convEpoch === targetConvEpoch &&
      drawerRuntime.syncEpoch === targetSyncEpoch &&
      !state.isLoadingConv
    ) {
      if (isDrawerMode()) {
        const freshHostId = getEffectiveHostConvId();
        if (state.userPinnedConv || freshHostId !== switchToId) return;
      }
      await selectConversation(switchToId);
    }
  }

  function startAutoFollow() {
    stopAutoFollow();
    const desiredMs = getDesiredFollowIntervalMs();
    state.followIntervalMs = desiredMs;
    if (state.dataMode === 'live' && state.autoFollow) {
      state.followTimer = setInterval(pollIncrementalTimeline, desiredMs);
    }
    updateAutoFollowBtn();
  }

  async function selectConversation(convId, opts = {}) {
    if (drawerRuntime.lineageOpen) {
      setDrawerLineageOpen(false);
    }
    if (drawerRuntime.highlightOpen) {
      setDrawerHighlightOpen(false);
    }
    const prevConvId = state.activeConvId;
    const isSameConv = Boolean(prevConvId && prevConvId === convId);
    const forceBottom = Boolean(opts?.forceBottom);
    const shouldRestoreUnpinned = isSameConv && !forceBottom && !state.pinnedToBottom;
    const preMetrics = getTimelineScrollMetrics();
    const savedScrollTop = shouldRestoreUnpinned
      ? (state.pendingRestoreScrollTop !== null
          ? state.pendingRestoreScrollTop
          : (preMetrics.canMeasure ? preMetrics.scrollTop : scrollRuntime.lastScrollTop))
      : 0;
    cancelAutoScroll(true);
    scrollRuntime.syncEpoch++;
    if (!shouldRestoreUnpinned) {
      state.pinnedToBottom = true;
      state.hasUnseenUpdates = false;
      state.pendingScrollMode = 'instant';
      state.pendingRestoreScrollTop = null;
    } else {
      state.pendingScrollMode = null;
      state.pendingRestoreScrollTop = savedScrollTop;
    }
    const reqModeEpoch = state.modeEpoch;
    const reqConvEpoch = ++state.convEpoch;
    state.aiReqEpoch++;
    state.activeConvId = convId;
    state.activeEtag = '';
    state.expandedBundles.clear();
    state.expandedRows.clear();
    state.expandedNoise.clear();
    state.seenConvId = '';
    state.seenNodeIds.clear();
    state.seenBranchIds.clear();
    state.seenCheckpointIds.clear();
    state.branchStatusMap.clear();
    state.branchLiveReturnSeqMap.clear();
    state.checkpointSettledAtMap.clear();
    state.activeWaitingCheckpointId = '';
    state.nodeHasRealTextMap.clear();
    state.lastThinkingActiveAtMs = 0;
    clearBubbleOverlay();
    clearAnimLedgers({ clearAnchors: true });
    state.pulseEpoch = Date.now();
    state.seenBaselineReady = false;
    state.pendingNewNodeIds.clear();
    state.pendingNewBranchIds.clear();
    state.pendingSvgLineDraw = false;
    renderConvSelect();
    renderDrawerTopbar();
    renderActiveCollabBar();

    if (state.dataMode === 'mock') {
      state.isLoadingConv = false;
      const found = (window.AGY_TIMELINE_MOCK?.conversations || []).find((c) => c.id === convId);
      state.activeTimeline = found || window.AGY_TIMELINE_MOCK?.conversations?.[0] || null;
      syncSeenBaseline(state.activeTimeline, convId);
      renderLineage();
      renderHud();
      renderTimeline({
        scrollMode: shouldRestoreUnpinned ? 'restore' : 'instant',
        restoreScrollTop: savedScrollTop
      });
      renderDrawerTopbar();
      return;
    }

    state.isLoadingConv = true;
    state.activeTimeline = null;
    state.hasRenderedRows = false;
    renderLineage();
    renderHud();
    renderDrawerTopbar();
    updateLiveStatusHint();
    updateJumpLatestBtn();
    scrollRuntime.programmaticGuardUntil = Date.now() + PROGRAMMATIC_GUARD_MS;
    els.timelineCanvas.innerHTML = isMcpAppMode()
      ? '<div class="empty-state">正在从本地 MCP 服务解析时间线…</div>'
      : '<div class="empty-state">正在从 127.0.0.1 解析本地时间线…</div>';
    els.graphSvg.innerHTML = '';
    try {
      const res = await apiFetch(`/api/timeline?id=${encodeURIComponent(convId)}&ai=${state.aiCondense ? '1' : '0'}`);
      if (reqModeEpoch !== state.modeEpoch || reqConvEpoch !== state.convEpoch) return;
      if (res.status === 404 && isDrawerMode()) {
        state.activeEtag = '';
        state.activeTimeline = null;
        state.hasRenderedRows = false;
        state.pendingScrollMode = null;
        state.pendingRestoreScrollTop = null;
        state.hasUnseenUpdates = false;
        syncAutoFollowInterval();
        renderLineage();
        renderHud();
        renderDrawerTopbar();
        updateLiveStatusHint();
        renderEmptyTimelineState('empty');
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const nextEtag = res.headers.get('ETag') || '';
      const data = await res.json();
      if (reqModeEpoch !== state.modeEpoch || reqConvEpoch !== state.convEpoch) return;
      state.activeEtag = nextEtag;
      state.activeTimeline = data.timeline;
      syncSeenBaseline(state.activeTimeline, convId);
      syncAutoFollowInterval();
      renderLineage();
      renderHud();
      renderTimeline({
        scrollMode: shouldRestoreUnpinned ? 'restore' : 'instant',
        restoreScrollTop: savedScrollTop
      });
      renderDrawerTopbar();
      updateLiveStatusHint();
    } catch (err) {
      if (reqModeEpoch !== state.modeEpoch || reqConvEpoch !== state.convEpoch) return;
      state.activeTimeline = null;
      state.hasRenderedRows = false;
      state.pendingScrollMode = null;
      state.pendingRestoreScrollTop = null;
      state.hasUnseenUpdates = false;
      renderLineage();
      renderHud();
      renderDrawerTopbar();
      updateJumpLatestBtn();
      els.timelineCanvas.innerHTML = `<div class="empty-state">读取本地日志失败：${esc(err.message)}</div>`;
    } finally {
      if (reqModeEpoch === state.modeEpoch && reqConvEpoch === state.convEpoch) {
        state.isLoadingConv = false;
      }
    }
  }

  async function loadModeData(mode) {
    const reqModeEpoch = ++state.modeEpoch;
    state.convEpoch++;
    state.dataMode = mode;
    state.activeEtag = '';
    clearReturnCoalesceTimers({ invalidateEtag: true });
    clearBubbleOverlay();
    state.spineReachedY = 0;
    els.modePill.classList.toggle('is-live', mode === 'live');
    els.modeLabel.textContent = mode === 'live' ? '实况' : '示例';
    els.refreshLiveBtn.classList.toggle('hidden', mode !== 'live');

    state.userPinnedConv = false;
    if (mode === 'mock') {
      stopAutoFollow();
      updateAutoFollowBtn();
      syncActiveHint(null);
      state.recentPendingOpens = [];
      renderActiveCollabBar();
      state.conversations = window.AGY_TIMELINE_MOCK?.conversations || [];
      const firstId = state.conversations[0]?.id || '';
      await selectConversation(firstId);
      setBaseStatusHint(
        !isLocalFileContext() && state.lastLiveError
          ? `未连上本地实况（${state.lastLiveError}），已暂切示例 · 点右上角「示例」重试`
          : '纯合成示例 · 点击行或分支展开详情'
      );
      return;
    }

    state.hostConvId = getEffectiveHostConvId();
    try {
      const res = await apiFetch(conversationsUrl(state.hostConvId));
      if (reqModeEpoch !== state.modeEpoch) return;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (reqModeEpoch !== state.modeEpoch) return;
      state.lastLiveError = '';
      state.conversations = data.conversations || [];
      const hint = data.activeHint || null;
      syncActiveHint(hint);
      if (Array.isArray(data.recentPendingOpens)) {
        mergeRecentPendingOpens(data.recentPendingOpens);
      }
      const effectiveHostId = getEffectiveHostConvId();
      const targetId =
        isDrawerMode() && effectiveHostId && VALID_CONV_ID_RE.test(effectiveHostId)
          ? effectiveHostId
          : (pickInitialConversation(state.conversations, hint)?.id || '');
      if (targetId) {
        await selectConversation(targetId);
        if (reqModeEpoch !== state.modeEpoch) return;
      } else {
        state.activeConvId = '';
        state.activeEtag = '';
        state.isLoadingConv = false;
        state.activeTimeline = null;
        renderConvSelect();
        renderDrawerTopbar();
        renderActiveCollabBar();
        renderLineage();
        renderHud();
        if (isDrawerMode()) {
          renderEmptyTimelineState('no-selection');
        } else {
          renderTimeline();
        }
      }
      async function reconcileDrawerHost() {
        if (
          !isDrawerMode() ||
          !drawerRuntime.lastHostConvId ||
          !VALID_CONV_ID_RE.test(drawerRuntime.lastHostConvId) ||
          state.userPinnedConv ||
          state.activeConvId === drawerRuntime.lastHostConvId
        ) {
          return;
        }
        const reqSyncEpoch = drawerRuntime.syncEpoch;
        const reconciledId = drawerRuntime.lastHostConvId;
        state.hostConvId = reconciledId;
        if (!state.conversations.some((c) => c.id === reconciledId)) {
          try {
            const reRes = await apiFetch(conversationsUrl(reconciledId));
            if (
              reqModeEpoch !== state.modeEpoch ||
              reqSyncEpoch !== drawerRuntime.syncEpoch ||
              state.dataMode !== 'live' ||
              state.userPinnedConv ||
              drawerRuntime.lastHostConvId !== reconciledId
            ) {
              return;
            }
            if (reRes.ok) {
              const reData = await reRes.json();
              if (
                reqModeEpoch !== state.modeEpoch ||
                reqSyncEpoch !== drawerRuntime.syncEpoch ||
                state.dataMode !== 'live' ||
                state.userPinnedConv ||
                drawerRuntime.lastHostConvId !== reconciledId
              ) {
                return;
              }
              syncConversationsPayload(reData);
            }
          } catch {
            // Ignore transient reconcile list fetch error
          }
        }
        if (
          reqModeEpoch !== state.modeEpoch ||
          reqSyncEpoch !== drawerRuntime.syncEpoch ||
          state.dataMode !== 'live' ||
          state.userPinnedConv ||
          drawerRuntime.lastHostConvId !== reconciledId
        ) {
          return;
        }
        await selectConversation(reconciledId);
      }

      await reconcileDrawerHost();
      if (reqModeEpoch !== state.modeEpoch) return;
      startAutoFollow();
      updateLiveStatusHint();
      renderDrawerTopbar();
    } catch (err) {
      if (reqModeEpoch !== state.modeEpoch) return;
      state.lastLiveError = err && err.message ? err.message : '加载失败';
      if (isDrawerMode()) {
        state.activeConvId = '';
        state.activeEtag = '';
        state.isLoadingConv = false;
        state.activeTimeline = null;
        renderLineage();
        renderHud();
        renderDrawerTopbar();
        renderEmptyTimelineState('reconnect', state.lastLiveError);
        startAutoFollow();
        return;
      }
      loadModeData('mock');
    }
  }

  els.convSelect.addEventListener('change', (e) => {
    const nextId = e.target.value;
    if (!nextId) return;
    if (state.dataMode === 'live') {
      state.userPinnedConv = true;
      drawerRuntime.syncEpoch++;
      mcpRuntime.openSource = 'user_select';
    }
    selectConversation(nextId);
  });

  els.toggleFilterDrawerBtn.addEventListener('click', () => {
    state.filterOpen = !state.filterOpen;
    els.filterDrawer.classList.toggle('hidden', !state.filterOpen);
    els.toggleFilterDrawerBtn.classList.toggle('is-active', state.filterOpen);
    els.toggleFilterDrawerBtn.setAttribute('aria-expanded', String(state.filterOpen));
  });

  function setLaneFilter(nextLane) {
    state.laneFilter = nextLane || 'all';
    clearAnimLedgers();
    els.laneFilters.querySelectorAll('[data-lane]').forEach((b) => b.classList.toggle('active', b.dataset.lane === state.laneFilter));
    updateFilterDot();
    renderTimeline();
  }

  function setSearchQuery(nextQuery, sourceEl = null) {
    const raw = String(nextQuery ?? '');
    state.searchRaw = raw;
    state.searchQuery = raw.trim();
    clearAnimLedgers();
    if (
      els.searchInput &&
      sourceEl !== els.searchInput &&
      document.activeElement !== els.searchInput &&
      els.searchInput.value !== raw
    ) {
      els.searchInput.value = raw;
    }
    if (
      els.dspSearchInput &&
      sourceEl !== els.dspSearchInput &&
      document.activeElement !== els.dspSearchInput &&
      els.dspSearchInput.value !== raw
    ) {
      els.dspSearchInput.value = raw;
    }
    updateFilterDot();
    renderTimeline();
  }

  function setShowNoise(nextNoise) {
    state.showNoise = Boolean(nextNoise);
    clearAnimLedgers();
    if (els.toggleNoiseCheck) {
      els.toggleNoiseCheck.checked = state.showNoise;
    }
    updateFilterDot();
    renderTimeline();
  }

  function toggleFoldAll() {
    state.defaultFoldConcurrent = !state.defaultFoldConcurrent;
    state.expandedBundles.clear();
    clearAnimLedgers();
    syncFoldButtonUi();
    renderTimeline();
  }

  function toggleDrawerCollabBar() {
    state.drawerShowCollabBar = !state.drawerShowCollabBar;
    writeStorage('agy_timeline_drawer_collab_bar', state.drawerShowCollabBar ? '1' : '0');
    syncDrawerSettingsUi();
    renderActiveCollabBar();
  }

  function toggleInteractionTone() {
    state.interactionTone = !state.interactionTone;
    writeStorage('agy_timeline_interaction_tone', state.interactionTone ? '1' : '0');
    clearBubbleOverlay();
    state.spineReachedY = 0;
    syncInteractionBtn();
    renderTimeline();
  }

  async function toggleAiCondense() {
    state.aiCondense = !state.aiCondense;
    writeStorage('agy_timeline_ai_condense', state.aiCondense ? '1' : '0');
    state.spineReachedY = 0;
    syncAiCondenseBtn();
    state.activeEtag = '';
    const reqAiEpoch = ++state.aiReqEpoch;
    if (state.dataMode !== 'live' || !state.activeConvId) {
      renderTimeline();
      return;
    }
    const targetConvId = state.activeConvId;
    const reqModeEpoch = state.modeEpoch;
    const reqConvEpoch = state.convEpoch;
    try {
      const res = await apiFetch(`/api/timeline?id=${encodeURIComponent(targetConvId)}&ai=${state.aiCondense ? '1' : '0'}`);
      if (reqAiEpoch !== state.aiReqEpoch || reqModeEpoch !== state.modeEpoch || reqConvEpoch !== state.convEpoch || state.activeConvId !== targetConvId) return;
      if (!res.ok) {
        renderTimeline();
        return;
      }
      const nextEtag = res.headers.get('ETag') || '';
      const data = await res.json();
      if (reqAiEpoch !== state.aiReqEpoch || reqModeEpoch !== state.modeEpoch || reqConvEpoch !== state.convEpoch || state.activeConvId !== targetConvId) return;
      if (data && data.timeline) {
        state.activeEtag = nextEtag;
        syncSeenBaseline(data.timeline, targetConvId);
        state.activeTimeline = data.timeline;
        renderLineage();
        renderHud();
        renderTimeline();
        renderDrawerTopbar();
      }
    } catch {
      renderTimeline();
    }
  }

  async function refreshLiveNow(opts = {}) {
    if (state.dataMode !== 'live') return;
    const selectOpts = opts?.forceBottom ? { forceBottom: true } : {};
    const reqModeEpoch = state.modeEpoch;
    const reqConvEpoch = state.convEpoch;
    let latestHint = null;
    try {
      const res = await apiFetch(conversationsUrl(state.activeConvId || getEffectiveHostConvId()));
      if (reqModeEpoch !== state.modeEpoch || state.dataMode !== 'live' || reqConvEpoch !== state.convEpoch) return;
      if (res.ok) {
        const data = await res.json();
        if (reqModeEpoch !== state.modeEpoch || state.dataMode !== 'live' || reqConvEpoch !== state.convEpoch) return;
        latestHint = syncConversationsPayload(data);
      }
    } catch {
      // Fallback to refreshing current conversation
    }
    if (reqModeEpoch !== state.modeEpoch || state.dataMode !== 'live' || reqConvEpoch !== state.convEpoch) return;
    if (state.activeConvId) {
      await selectConversation(state.activeConvId, selectOpts);
      return;
    }
    const effectiveId = getEffectiveHostConvId();
    if (isDrawerMode() && effectiveId && VALID_CONV_ID_RE.test(effectiveId)) {
      await selectConversation(effectiveId, selectOpts);
      return;
    }
    const fallback = pickInitialConversation(state.conversations, latestHint);
    if (fallback) {
      await selectConversation(fallback.id, selectOpts);
    }
  }

  els.laneFilters.querySelectorAll('[data-lane]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setLaneFilter(btn.dataset.lane);
    });
  });

  els.searchInput.addEventListener('input', (e) => {
    setSearchQuery(e.target.value, e.target);
  });

  els.toggleNoiseCheck.addEventListener('change', (e) => {
    setShowNoise(Boolean(e.target.checked));
  });

  function syncFoldButtonUi() {
    els.toggleAllFoldBtn.classList.toggle('is-active', !state.defaultFoldConcurrent);
    els.toggleAllFoldLabel.textContent = state.defaultFoldConcurrent ? '+N 折叠' : '已全展开';
    syncDrawerSettingsUi();
  }

  els.toggleAllFoldBtn.addEventListener('click', toggleFoldAll);

  els.toggleAutoFollowBtn.addEventListener('click', () => {
    state.autoFollow = !state.autoFollow;
    if (state.autoFollow) {
      startAutoFollow();
      pollIncrementalTimeline();
    } else {
      stopAutoFollow();
      updateAutoFollowBtn();
    }
  });

  function syncAiCondenseBtn() {
    if (!els.toggleAiCondenseBtn) return;
    els.toggleAiCondenseBtn.classList.toggle('is-active', state.aiCondense);
    els.toggleAiCondenseBtn.setAttribute('aria-pressed', String(state.aiCondense));
    syncDrawerSettingsUi();
  }

  function syncInteractionBtn() {
    if (!els.toggleInteractionBtn) return;
    els.toggleInteractionBtn.classList.toggle('is-active', state.interactionTone);
    els.toggleInteractionBtn.setAttribute('aria-pressed', String(state.interactionTone));
    syncDrawerSettingsUi();
  }

  if (els.toggleInteractionBtn) {
    els.toggleInteractionBtn.addEventListener('click', toggleInteractionTone);
  }

  if (els.toggleAiCondenseBtn) {
    els.toggleAiCondenseBtn.addEventListener('click', toggleAiCondense);
  }

  if (els.drawerFollowPill) {
    els.drawerFollowPill.addEventListener('click', async () => {
      const hostId = drawerRuntime.lastHostConvId || '';
      const isLocked = Boolean(
        state.userPinnedConv &&
        hostId &&
        state.activeConvId &&
        state.activeConvId !== hostId
      );
      if (isLocked) {
        state.userPinnedConv = false;
        state.autoFollow = true;
        startAutoFollow();
        renderDrawerTopbar();
        await selectConversation(hostId, { forceBottom: true });
        flashStatusHint('已切回跟随主窗口对话');
        return;
      }
      state.userPinnedConv = false;
      state.autoFollow = true;
      startAutoFollow();
      await refreshLiveNow({ forceBottom: true });
      flashStatusHint('已同步当前对话');
    });
  }

  if (els.drawerSettingsBtn && els.drawerSettingsPopover) {
    els.drawerSettingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setDrawerSettingsOpen(!drawerRuntime.settingsOpen);
    });
    document.addEventListener('pointerdown', (e) => {
      if (!drawerRuntime.settingsOpen) return;
      if (els.drawerSettingsPopover.contains(e.target) || els.drawerSettingsBtn.contains(e.target)) return;
      setDrawerSettingsOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && drawerRuntime.settingsOpen) {
        setDrawerSettingsOpen(false);
      }
    });
  }

  if (els.drawerLineagePopover) {
    document.addEventListener('pointerdown', (e) => {
      if (!drawerRuntime.lineageOpen) return;
      if (els.drawerLineagePopover.contains(e.target) || els.lineageBar?.contains(e.target)) return;
      setDrawerLineageOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && drawerRuntime.lineageOpen) {
        setDrawerLineageOpen(false);
      }
    });
  }

  if (els.toggleHighlightBtn) {
    els.toggleHighlightBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setDrawerHighlightOpen(!drawerRuntime.highlightOpen);
    });
  }
  if (els.dhpResetBtn) {
    els.dhpResetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      resetHighlightFocus();
    });
  }
  if (els.dhpList) {
    els.dhpList.addEventListener('click', (e) => {
      const btn = e.target?.closest?.('[data-hl-key]');
      if (!btn) return;
      e.stopPropagation();
      toggleHighlightKey(btn.dataset.hlKey || '');
    });
  }
  if (els.drawerHighlightPopover) {
    document.addEventListener('pointerdown', (e) => {
      if (!drawerRuntime.highlightOpen) return;
      if (els.drawerHighlightPopover.contains(e.target)) return;
      if (els.toggleHighlightBtn?.contains?.(e.target)) return;
      if (e.target?.closest?.('[data-highlight-trigger], [data-highlight-summary-btn]')) return;
      setDrawerHighlightOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && drawerRuntime.highlightOpen) {
        setDrawerHighlightOpen(false);
      }
    });
  }

  if (els.dspAiCondenseBtn) els.dspAiCondenseBtn.addEventListener('click', toggleAiCondense);
  if (els.dspInteractionBtn) els.dspInteractionBtn.addEventListener('click', toggleInteractionTone);
  if (els.dspFoldAllBtn) els.dspFoldAllBtn.addEventListener('click', toggleFoldAll);
  if (els.dspNoiseBtn) {
    els.dspNoiseBtn.addEventListener('click', () => {
      setShowNoise(!state.showNoise);
    });
  }
  if (els.dspCollabBarBtn) {
    els.dspCollabBarBtn.addEventListener('click', toggleDrawerCollabBar);
  }
  if (els.drawerLockedReturnBtn) {
    els.drawerLockedReturnBtn.addEventListener('click', async () => {
      const hostId = drawerRuntime.lastHostConvId || '';
      state.userPinnedConv = false;
      state.autoFollow = true;
      startAutoFollow();
      renderDrawerTopbar();
      if (hostId && VALID_CONV_ID_RE.test(hostId)) {
        await selectConversation(hostId, { forceBottom: true });
        flashStatusHint('已切回当前对话');
      } else {
        await refreshLiveNow({ forceBottom: true });
      }
    });
  }
  if (els.dspLaneFilters) {
    els.dspLaneFilters.querySelectorAll('[data-lane]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setLaneFilter(btn.dataset.lane);
      });
    });
  }
  if (els.dspSearchInput) {
    els.dspSearchInput.addEventListener('input', (e) => {
      setSearchQuery(e.target.value, e.target);
    });
  }
  if (els.dspRefreshBtn) {
    els.dspRefreshBtn.addEventListener('click', async () => {
      setDrawerSettingsOpen(false);
      await refreshLiveNow();
      flashStatusHint('已手动刷新当前对话');
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      flushPendingScrollIfVisible({ preferInstant: true });
      if (state.dataMode === 'live' && state.autoFollow) {
        pollIncrementalTimeline();
      }
    }
  });

  window.addEventListener('focus', () => {
    if (state.dataMode === 'live' && state.autoFollow) {
      pollIncrementalTimeline();
    }
  });

  els.refreshLiveBtn.addEventListener('click', refreshLiveNow);

  if (els.jumpLatestBtn) {
    els.jumpLatestBtn.addEventListener('click', () => {
      window.AgyTimelineDiag?.markUserInteraction?.('jump', nowMs());
      scrollRuntime.syncEpoch++;
      state.pinnedToBottom = true;
      state.hasUnseenUpdates = false;
      state.pendingRestoreScrollTop = null;
      scrollTimelineToBottom('smooth');
    });
  }

  if (els.timelineScroll) {
    els.timelineScroll.addEventListener('scroll', () => {
      revealScrollbarBriefly(els.timelineScroll);
      const metrics = getTimelineScrollMetrics();
      if (!metrics.canMeasure) return;
      const curTop = metrics.scrollTop;
      const prevTop = scrollRuntime.lastScrollTop;
      scrollRuntime.lastScrollTop = curTop;
    safeDiag(() => window.AgyTimelineDiag?.recordScrollEvent?.(curTop, nowMs()));
      const nearBottom = isWithinStickyBottom(metrics);
      if (scrollRuntime.autoScrolling) {
        if (curTop < prevTop - 2) {
          scrollRuntime.syncEpoch++;
          cancelAutoScroll(true);
          state.pinnedToBottom = nearBottom;
          state.pendingRestoreScrollTop = null;
          if (nearBottom) state.hasUnseenUpdates = false;
          updateJumpLatestBtn();
          return;
        }
        const reachedExactBottom = !metrics.isScrollable || metrics.distanceFromBottom <= 2;
        if (reachedExactBottom) {
          cancelAutoScroll(false);
          state.pinnedToBottom = true;
          state.pendingRestoreScrollTop = null;
          state.hasUnseenUpdates = false;
          updateJumpLatestBtn();
        }
        return;
      }
      if (Date.now() < scrollRuntime.programmaticGuardUntil) {
        updateJumpLatestBtn();
        return;
      }
      state.pinnedToBottom = nearBottom;
      state.pendingRestoreScrollTop = null;
      if (nearBottom) {
        state.hasUnseenUpdates = false;
      }
      updateJumpLatestBtn();
    }, { passive: true });

    els.timelineScroll.addEventListener('scrollend', () => {
      if (!scrollRuntime.autoScrolling || scrollRuntime.scrollAnimRaf) return;
      scrollRuntime.autoScrolling = false;
      scrollRuntime.nativeSmoothActive = false;
      if (scrollRuntime.autoScrollTimer) {
        clearTimeout(scrollRuntime.autoScrollTimer);
        scrollRuntime.autoScrollTimer = 0;
      }
      if (state.pinnedToBottom && isTimelineVisibleForScroll()) {
        const metrics = getTimelineScrollMetrics();
        if (metrics.distanceFromBottom > 2) {
          scrollRuntime.programmaticGuardUntil = Date.now() + PROGRAMMATIC_GUARD_MS;
          els.timelineScroll.scrollTop = metrics.maxScrollTop;
          scrollRuntime.lastScrollTop = metrics.maxScrollTop;
        }
        state.hasUnseenUpdates = false;
      }
      updateJumpLatestBtn();
    }, { passive: true });

    els.timelineScroll.addEventListener('wheel', (e) => {
      window.AgyTimelineDiag?.markUserInteraction?.('wheel', nowMs());
      const dy = Number(e?.deltaY);
      if (dy !== 0) {
        handleUserScrollInterrupt(dy < 0);
      }
    }, { passive: true });

    els.timelineScroll.addEventListener('touchstart', () => {
      window.AgyTimelineDiag?.markUserInteraction?.('touch', nowMs());
      handleUserScrollInterrupt(false);
    }, { passive: true });

    els.timelineScroll.addEventListener('pointerdown', () => {
      window.AgyTimelineDiag?.markUserInteraction?.('pointer', nowMs());
      handleUserScrollInterrupt(false);
    }, { passive: true });
  }

  window.addEventListener('keydown', (e) => {
    if (!e || (e.key !== 'ArrowUp' && e.key !== 'PageUp' && e.key !== 'Home')) return;
    const active = document.activeElement;
    const tag = String(active?.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) return;
    handleUserScrollInterrupt(true);
  });

  if (els.drawerSettingsPopover) {
    els.drawerSettingsPopover.addEventListener('scroll', () => {
      revealScrollbarBriefly(els.drawerSettingsPopover);
    }, { passive: true });
  }
  if (els.timelineCanvas) {
    els.timelineCanvas.addEventListener('scroll', (e) => {
      const target = e?.target;
      if (target && target.classList && target.classList.contains('inline-drawer')) {
        revealScrollbarBriefly(target);
      }
    }, { capture: true, passive: true });
  }
  window.addEventListener('pagehide', () => {
    cancelAutoScroll();
    cancelShiftAnim({ resetDom: false });
    clearChoreoRevealTimer();
    clearBubbleOverlay();
    cleanupDetachedScrollTimers(true);
    cleanupPendingOpenConvRequests();
  });
  window.addEventListener('beforeunload', () => {
    cancelAutoScroll();
    cancelShiftAnim({ resetDom: false });
    clearChoreoRevealTimer();
    clearBubbleOverlay();
    cleanupDetachedScrollTimers(true);
    cleanupPendingOpenConvRequests();
  });

  async function probeLiveServer() {
    if (isLocalFileContext()) {
      return { ok: false, reason: 'local-file' };
    }
    try {
      const apiRes = await apiFetch('/api/health');
      if (apiRes.ok) {
        state.liveAvailable = true;
        state.lastLiveError = '';
        return { ok: true, reason: '' };
      }
      const reason = `HTTP ${apiRes.status}`;
      state.liveAvailable = false;
      state.lastLiveError = reason;
      return { ok: false, reason };
    } catch (err) {
      const reason = err && err.message ? err.message : '无法连接本地服务';
      state.liveAvailable = false;
      state.lastLiveError = reason;
      return { ok: false, reason };
    }
  }

  els.modePill.addEventListener('click', async () => {
    if (state.dataMode === 'live') {
      state.lastLiveError = '';
      loadModeData('mock');
      return;
    }
    if (isLocalFileContext()) {
      setBaseStatusHint('双击打开为纯合成示例；在插件侧栏或本地服务下可切为本机实况');
      return;
    }
    if (!state.liveAvailable) {
      setBaseStatusHint('正在重新检测本地实况服务…');
      const probe = await probeLiveServer();
      if (!probe.ok) {
        setBaseStatusHint(`暂未连上本地实况（${probe.reason}）`);
        return;
      }
    }
    loadModeData('live');
  });

  async function applyMcpTargetConversation(convId) {
    const id = String(convId || '').trim();
    if (!VALID_CONV_ID_RE.test(id)) return;
    mcpRuntime.hostConvId = id;
    state.hostConvId = id;
    state.userPinnedConv = false;
    if (!mcpRuntime.bootstrapped || state.dataMode !== 'live') return;
    if (state.activeConvId !== id) {
      try {
        const convRes = await apiFetch(conversationsUrl(id));
        if (convRes.ok) {
          const convData = await convRes.json();
          syncConversationsPayload(convData);
        }
      } catch {
        // Ignore transient list refresh error
      }
      await selectConversation(id);
    } else {
      await pollIncrementalTimeline();
      updateLiveStatusHint();
    }
  }

  async function sendMcpHeartbeat(opts = {}) {
    if (!mcpRuntime.bridge || !mcpRuntime.bridge.isConnected()) return;
    const normalizedOpts = typeof opts === 'boolean'
      ? { consumePending: opts, consumeSync: true }
      : (opts || {});
    const consumePending = Boolean(normalizedOpts.consumePending);
    const consumeSync = normalizedOpts.consumeSync !== false;
    try {
      const res = await mcpRuntime.bridge.callServerTool('app_heartbeat', {
        clientId: mcpRuntime.clientId,
        visible: document.visibilityState === 'visible',
        activeConvId: state.activeConvId || '',
        consumePending,
        consumeSync
      });
      const sc = res?.structuredContent || {};
      const syncConvId = sc.syncRequest?.forceSwitch ? sc.syncRequest?.conversationId : '';
      if (syncConvId && VALID_CONV_ID_RE.test(String(syncConvId).trim())) {
        mcpRuntime.openSource = 'inline_card_pin';
        await applyMcpTargetConversation(String(syncConvId).trim());
        flashStatusHint('已按聊天区进度卡同步至当前对话');
        return;
      }
      const pendingConvId = sc.pendingOpen?.conversationId;
      if (consumePending && pendingConvId && VALID_CONV_ID_RE.test(String(pendingConvId).trim())) {
        mcpRuntime.openSource = 'pending_open';
        await applyMcpTargetConversation(String(pendingConvId).trim());
      }
    } catch {
      // Ignore transient heartbeat errors
    }
  }

  function startMcpHeartbeat() {
    if (mcpRuntime.heartbeatTimer) {
      clearInterval(mcpRuntime.heartbeatTimer);
      mcpRuntime.heartbeatTimer = null;
    }
    const onVisibility = () => {
      void sendMcpHeartbeat({ consumePending: false, consumeSync: true });
    };
    document.addEventListener('visibilitychange', onVisibility);
    mcpRuntime.heartbeatTimer = setInterval(() => {
      void sendMcpHeartbeat({ consumePending: false, consumeSync: true });
    }, 4000);
    mcpRuntime.bridge?.onTeardown(() => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (mcpRuntime.heartbeatTimer) {
        clearInterval(mcpRuntime.heartbeatTimer);
        mcpRuntime.heartbeatTimer = null;
      }
    });
  }

  function resolveInitialToolWaiters() {
    const resolvers = mcpRuntime.initialResultResolvers.splice(0);
    for (const fn of resolvers) fn();
  }

  function waitForInitialToolResult(timeoutMs = 650) {
    if (mcpRuntime.receivedToolResult || mcpRuntime.hostConvId) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const idx = mcpRuntime.initialResultResolvers.indexOf(finish);
        if (idx !== -1) mcpRuntime.initialResultResolvers.splice(idx, 1);
        resolve();
      };
      const timer = setTimeout(finish, timeoutMs);
      mcpRuntime.initialResultResolvers.push(finish);
    });
  }

  // ═══ §10 应用初始化入口 ═══
  async function init() {
    if (isDrawerMode() && document.body) {
      document.body.classList.add('is-drawer-mode');
      try {
        window.parent.postMessage({ type: 'agy-timeline:drawer-ready' }, getDrawerTargetOrigin());
      } catch {
        // Ignore postMessage failure during early mount
      }
    }
    applyTheme();
    syncFoldButtonUi();
    syncAiCondenseBtn();
    syncInteractionBtn();
    syncHighlightUi();
    updateFilterDot();
    renderDrawerTopbar();

    if (window.AgyTimelineDiag && typeof window.AgyTimelineDiag.attachHost === 'function') {
      window.AgyTimelineDiag.attachHost({
        getSidecarToken,
        resolveApiUrl,
        isMcpAppMode,
        showToast: (msg) => showDrawerToast(msg),
        resetForReplay: (convId) => {
          stopAutoFollow();
          clearAnimLedgers({ clearAnchors: true, reason: 'replay-reset' });
          state.activeConvId = convId || 'replay-conv';
          state.seenConvId = '';
          state.seenBaselineReady = false;
          state.seenNodeIds.clear();
          state.seenBranchIds.clear();
          state.branchStatusMap.clear();
          state.activeTimeline = null;
          state.pinnedToBottom = true;
          state.hasUnseenUpdates = false;
          state.dataMode = 'live';
          state.autoFollow = false;
        },
        applyReplayScroll: (scrollAction) => {
          if (!els.timelineScroll || !scrollAction) return;
          window.AgyTimelineDiag?.markUserInteraction?.('wheel', nowMs());
          if (scrollAction.type === 'scroll-up') {
            state.pinnedToBottom = false;
            const target = Math.max(0, Number(scrollAction.scrollTop) || 0);
            els.timelineScroll.scrollTop = target;
            scrollRuntime.lastScrollTop = target;
            updateJumpLatestBtn();
          } else if (scrollAction.type === 'scroll-bottom') {
            state.pinnedToBottom = true;
            scrollTimelineToBottom('instant');
          }
        },
        applyReplayTimeline: (timeline, meta) => {
          const cid = timeline?.id || state.activeConvId || 'replay-conv';
          if (meta?.isFirst || state.seenConvId !== cid) {
            state.activeConvId = cid;
            state.activeTimeline = timeline;
            syncSeenBaseline(timeline, cid);
            renderTimeline({ scrollMode: 'instant' });
            renderDrawerTopbar();
            return;
          }
          commitLiveTimelineUpdate(timeline, cid);
        },
        onReplayPause: () => {
          if (shiftRuntime.wakeTimer) {
            clearTimeout(shiftRuntime.wakeTimer);
            shiftRuntime.wakeTimer = 0;
          }
          if (shiftRuntime.rafId) {
            cancelAnimationFrame(shiftRuntime.rafId);
            shiftRuntime.rafId = 0;
          }
          clearChoreoRevealTimer();
        },
        onReplayResume: () => {
          scheduleChoreoRevealTimer(nowMs());
          if (shiftRuntime.active && typeof shiftRuntime.resumeFn === 'function') {
            shiftRuntime.resumeFn();
          }
        },
        onReplaySpeedChange: () => {
          scheduleChoreoRevealTimer(nowMs());
          if (shiftRuntime.active && shiftRuntime.wakeTimer && typeof shiftRuntime.resumeFn === 'function') {
            shiftRuntime.resumeFn();
          }
        },
        onReplayEmpty: () => {
          cancelShiftAnim({ resetDom: false });
          clearAnimLedgers({ clearAnchors: true, reason: 'replay-reset' });
          state.activeTimeline = null;
          renderTimeline({ scrollMode: 'instant' });
        }
      });
      if (window.AgyTimelineDiag.isReplayMode()) {
        await window.AgyTimelineDiag.initReplay();
        return;
      }
    }

    if (isMcpAppMode()) {
      const bridgeApi = window.AgyTimelineMcpBridge;
      mcpRuntime.bridge = bridgeApi.createBridge({
        appName: 'AGY Timeline',
        appVersion: window.__AGY_TIMELINE_VERSION__ || '0.3.0',
        onHostContext: (ctx) => {
          const nextTheme = bridgeApi.inferThemeFromContext(ctx);
          if (nextTheme === 'dark' || nextTheme === 'light') {
            state.hostTheme = nextTheme;
            if (state.themeChoice === 'auto') applyTheme();
          }
        },
        onToolInput: (params) => {
          let rawArgs = params?.arguments;
          if (typeof rawArgs === 'string') {
            try {
              rawArgs = JSON.parse(rawArgs);
            } catch {
              rawArgs = null;
            }
          }
          const convId = String(rawArgs?.conversationId || params?.conversationId || '').trim();
          if (VALID_CONV_ID_RE.test(convId)) {
            mcpRuntime.hostConvId = convId;
            mcpRuntime.openSource = 'explicit';
            state.hostConvId = convId;
            resolveInitialToolWaiters();
          }
        },
        onToolResult: (result) => {
          mcpRuntime.receivedToolResult = true;
          resolveInitialToolWaiters();
          const sc = result?.structuredContent || {};
          if (typeof sc.source === 'string' && sc.source) {
            mcpRuntime.openSource = sc.source;
          }
          if (Array.isArray(sc.recentTargets)) {
            mergeRecentPendingOpens(sc.recentTargets);
            renderActiveCollabBar();
          }
          const convId = String(sc.conversationId || '').trim();
          if (VALID_CONV_ID_RE.test(convId)) {
            void applyMcpTargetConversation(convId);
          }
        }
      });

      try {
        await mcpRuntime.bridge.connect();
        await waitForInitialToolResult(650);
        await sendMcpHeartbeat({
          consumePending: !mcpRuntime.hostConvId,
          consumeSync: !mcpRuntime.hostConvId
        });
        startMcpHeartbeat();
        const probe = await probeLiveServer();
        if (probe.ok) {
          await loadModeData('live');
          mcpRuntime.bootstrapped = true;
          if (mcpRuntime.hostConvId && state.activeConvId !== mcpRuntime.hostConvId) {
            await applyMcpTargetConversation(mcpRuntime.hostConvId);
          }
          return;
        }
      } catch (err) {
        state.lastLiveError = err && err.message ? err.message : 'MCP 握手失败';
      }
      mcpRuntime.bootstrapped = true;
      await loadModeData('mock');
      return;
    }

    if (!isLocalFileContext()) {
      const probe = await probeLiveServer();
      if (probe.ok || isDrawerMode()) {
        await loadModeData('live');
        return;
      }
    }
    await loadModeData('mock');
  }

  init();
})();
