(() => {
  'use strict';

  const UI_ATTR = 'data-nekonote-ui';
  const GLOBAL_KEY = '__nekonoteObserver';

  // 再貼り付け時は前回のインスタンスをクリーンアップ
  if (window[GLOBAL_KEY] && typeof window[GLOBAL_KEY].destroy === 'function') {
    window[GLOBAL_KEY].destroy();
  }

  const INTERACTIVE_SELECTOR = [
    'button',
    'a[href]',
    'input',
    'select',
    'textarea',
    'label',
    'summary',
    '[role="button"]',
    '[role="option"]',
    '[role="tab"]',
    '[role="combobox"]',
    '[role="gridcell"]',
    '[role="menuitem"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="listbox"]',
    '[role="dialog"]',
    '[role="alert"]',
    '[data-baseweb]'
  ].join(',');

  const TRACKED_ATTRS = new Set([
    'id',
    'name',
    'role',
    'type',
    'class',
    'disabled',
    'hidden',
    'open',
    'checked',
    'selected',
    'readonly',
    'value',
    'placeholder',
    'aria-label',
    'aria-expanded',
    'aria-selected',
    'aria-checked',
    'aria-disabled',
    'aria-hidden',
    'aria-busy',
    'aria-controls',
    'aria-haspopup',
    'aria-current',
    'aria-modal',
    'aria-activedescendant',
    'data-baseweb',
    'data-testid',
    'data-tracking-name',
    'data-state',
    'data-highlighted',
    'data-value'
  ]);

  const SPECIAL_KEYS = new Set([
    'Enter',
    'Escape',
    'Tab',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'Backspace',
    ' '
  ]);

  let recording = false;
  let startTime = 0;
  let logs = [];
  let observer = null;
  let nodeSeq = 0;
  let nodeIds = new WeakMap();
  let lastJsonl = '';

  const isOwnUi = (node) => {
    if (!node) return false;
    const el = node.nodeType === 1 ? node : node.parentElement;
    return !!(el && typeof el.closest === 'function' && el.closest(`[${UI_ATTR}]`));
  };

  const isIgnoredNode = (node) => {
    if (!node) return true;
    if (isOwnUi(node)) return true;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return false;
    const tag = el.tagName ? el.tagName.toLowerCase() : '';
    if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'meta' || tag === 'link') {
      return true;
    }
    // SVG内部の細かい図形要素の変異はノイズになりやすいためスキップ
    if (el.closest && el.closest('svg') && tag !== 'svg') {
      return true;
    }
    return false;
  };

  const clip = (str, max = 120) => {
    if (str == null) return undefined;
    const s = String(str).replace(/\s+/g, ' ').trim();
    if (!s) return undefined;
    return s.length > max ? s.slice(0, max) + '…' : s;
  };

  const getNodeId = (node) => {
    if (!node) return null;
    if (node === document) return 'document';
    let id = nodeIds.get(node);
    if (!id) {
      nodeSeq += 1;
      const prefix =
        node.nodeType === 1
          ? node.tagName.toLowerCase()
          : node.nodeType === 3
            ? 'text'
            : `node${node.nodeType}`;
      id = `${prefix}#${nodeSeq}`;
      nodeIds.set(node, id);
    }
    return id;
  };

  const isVisible = (el) => {
    if (!el || el.nodeType !== 1) return false;
    if (!el.isConnected) return false;
    try {
      if (typeof el.checkVisibility === 'function') {
        return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      }
    } catch (_) {
      // fallback
    }
    try {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    } catch (_) {
      return false;
    }
  };

  const getBasewebChain = (el) => {
    const chain = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 12) {
      const bw = cur.getAttribute('data-baseweb');
      if (bw) chain.unshift(bw);
      cur = cur.parentElement;
      depth += 1;
    }
    return chain.length ? chain : undefined;
  };

  const cssEscape = (v) => {
    if (window.CSS && typeof window.CSS.escape === 'function') {
      return window.CSS.escape(v);
    }
    return String(v).replace(/["\\]/g, '\\$&');
  };

  // Styletronの動的クラスやReact/BaseWebの動的IDに頼りにくいセレクタ候補を生成
  const buildSelectorHint = (el) => {
    if (!el || el.nodeType !== 1) return undefined;
    const tag = el.tagName.toLowerCase();

    const testId = el.getAttribute('data-testid');
    if (testId) return `[data-testid="${cssEscape(testId)}"]`;

    const tracking = el.getAttribute('data-tracking-name');
    if (tracking) return `[data-tracking-name="${cssEscape(tracking)}"]`;

    const name = el.getAttribute('name');
    if (name) return `${tag}[name="${cssEscape(name)}"]`;

    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel && ariaLabel.length <= 80) {
      return `${tag}[aria-label="${cssEscape(ariaLabel)}"]`;
    }

    const bw = el.getAttribute('data-baseweb');
    const role = el.getAttribute('role');
    if (bw && role) return `[data-baseweb="${cssEscape(bw)}"][role="${cssEscape(role)}"]`;
    if (bw) return `${tag}[data-baseweb="${cssEscape(bw)}"]`;
    if (role) return `${tag}[role="${cssEscape(role)}"]`;

    const ph = el.getAttribute('placeholder');
    if (ph && ph.length <= 60) return `${tag}[placeholder="${cssEscape(ph)}"]`;

    const id = el.getAttribute('id');
    // bui123 や :r1: のような動的IDは優先度を下げる
    if (id && !/^(bui\d+|:r[0-9a-z]+:)$/i.test(id)) {
      return `#${cssEscape(id)}`;
    }
    return undefined;
  };

  const serializeElement = (el, opts = {}) => {
    if (!el) return null;
    if (el.nodeType === 3) {
      return { n: getNodeId(el), t: clip(el.textContent, 120) };
    }
    if (el.nodeType !== 1) {
      return { n: getNodeId(el) };
    }

    const tag = el.tagName.toLowerCase();
    const out = { n: getNodeId(el) };

    const id = el.getAttribute('id');
    if (id) out.id = clip(id, 60);

    const name = el.getAttribute('name');
    if (name) out.name = clip(name, 60);

    const role = el.getAttribute('role');
    if (role) out.role = role;

    const aria = {};
    for (const attr of el.attributes) {
      if (attr.name.startsWith('aria-') && attr.value !== '') {
        aria[attr.name.slice(5)] = clip(attr.value, 100);
      }
    }
    if (Object.keys(aria).length) out.aria = aria;

    const data = {};
    for (const attr of el.attributes) {
      if (attr.name.startsWith('data-') && attr.name !== UI_ATTR) {
        data[attr.name.slice(5)] = clip(attr.value, 100) ?? '';
      }
    }
    if (Object.keys(data).length) out.data = data;

    const bw = getBasewebChain(el);
    if (bw) out.bw = bw;

    const selHint = buildSelectorHint(el);
    if (selHint) out.selHint = selHint;

    const cls = typeof el.className === 'string' ? clip(el.className, 80) : undefined;
    if (cls) out.cls = cls;

    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      const type = (el.getAttribute('type') || (tag === 'textarea' ? 'textarea' : tag === 'select' ? 'select' : 'text')).toLowerCase();
      out.type = type;
      if (type === 'password') {
        out.v = 'password';
      } else if (type === 'checkbox' || type === 'radio') {
        out.checked = !!el.checked;
        if (el.value && el.value !== 'on') out.v = clip(el.value, 80);
      } else if (tag === 'select') {
        const selected = Array.from(el.selectedOptions || []).map((o) => clip(o.textContent || o.value, 60));
        out.sel = selected;
        out.v = clip(el.value, 80);
      } else {
        out.v = clip(el.value, 120) ?? '';
      }
      const ph = el.getAttribute('placeholder');
      if (ph) out.ph = clip(ph, 80);
      if (el.labels && el.labels.length) {
        out.ls = Array.from(el.labels)
          .map((lb) => clip(lb.textContent, 80))
          .filter(Boolean);
      }
    }

    if (el.disabled) out.disabled = true;

    const directTexts = [];
    for (const child of el.childNodes) {
      if (child.nodeType === 3) {
        const txt = clip(child.textContent, 80);
        if (txt) directTexts.push(txt);
      }
    }
    if (directTexts.length) {
      out.tx = directTexts;
    } else if (!opts.shallow) {
      const fullText = clip(el.textContent, 120);
      if (fullText) out.t = fullText;
    }

    if (opts.includeVis !== false) {
      out.vis = isVisible(el);
    }

    return out;
  };

  const collectControls = (rootEl, limit = 25) => {
    if (!rootEl || rootEl.nodeType !== 1) return undefined;
    const found = [];
    try {
      const matches = rootEl.querySelectorAll(INTERACTIVE_SELECTOR);
      for (const el of matches) {
        if (isIgnoredNode(el)) continue;
        found.push(serializeElement(el, { shallow: false, includeVis: true }));
        if (found.length >= limit) break;
      }
    } catch (_) {
      return undefined;
    }
    return found.length ? found : undefined;
  };

  const pushLog = (entry) => {
    if (!recording) return;
    entry.ts = Math.round(performance.now() - startTime);
    logs.push(entry);
    updateUi();
  };

  const processMutations = (records) => {
    if (!recording || !records || !records.length) return;

    for (const rec of records) {
      const target = rec.target;
      if (isIgnoredNode(target)) continue;

      if (rec.type === 'attributes') {
        const attr = rec.attributeName;
        if (!attr) continue;
        const isTracked =
          TRACKED_ATTRS.has(attr) || attr.startsWith('aria-') || attr.startsWith('data-');
        if (!isTracked) continue;

        const el = target;
        const val = el.getAttribute(attr);

        // Styletronのclass変化は可視性や重要要素のときだけ意味が大きい
        const entry = {
          m: '@',
          el: serializeElement(el, { shallow: true, includeVis: true }),
          attr,
          val: attr === 'class' ? clip(val, 80) : clip(val, 100) ?? null
        };
        pushLog(entry);
      } else if (rec.type === 'childList') {
        const added = [];
        for (const n of rec.addedNodes) {
          if (isIgnoredNode(n)) continue;
          if (n.nodeType === 1) {
            const info = serializeElement(n, { shallow: false, includeVis: true });
            const controls = collectControls(n, 20);
            if (controls) info.c = controls;
            added.push(info);
          } else if (n.nodeType === 3) {
            const txt = clip(n.textContent, 120);
            if (txt) added.push({ n: getNodeId(n), t: txt });
          }
        }

        const removed = [];
        for (const n of rec.removedNodes) {
          if (isIgnoredNode(n)) continue;
          if (n.nodeType === 1) {
            removed.push(serializeElement(n, { shallow: true, includeVis: false }));
          } else if (n.nodeType === 3) {
            const txt = clip(n.textContent, 80);
            if (txt) removed.push({ n: getNodeId(n), t: txt });
          }
        }

        if (added.length || removed.length) {
          const entry = {
            m: 'c',
            p: serializeElement(target, { shallow: true, includeVis: true })
          };
          if (added.length) entry['+'] = added;
          if (removed.length) entry['-'] = removed;
          pushLog(entry);
        }
      } else if (rec.type === 'characterData') {
        const txt = clip(target.textContent, 120);
        if (!txt) continue;
        pushLog({
          m: 't',
          p: target.parentElement ? serializeElement(target.parentElement, { shallow: true, includeVis: true }) : null,
          x: { n: getNodeId(target), t: txt }
        });
      }
    }
  };

  const flushMutations = () => {
    if (!observer) return;
    const pending = observer.takeRecords();
    if (pending.length) processMutations(pending);
  };

  const isPointerInteresting = (el) => {
    if (!el || el.nodeType !== 1) return false;
    return !!(
      el.closest(
        'input, select, textarea, [role="combobox"], [role="listbox"], [role="option"], [role="gridcell"], [data-baseweb="select"], [data-baseweb="datepicker"], [data-baseweb="input"], [data-baseweb="calendar"], [data-baseweb="popover"]'
      )
    );
  };

  const handleEvent = (ev) => {
    if (!recording) return;
    const rawTarget = ev.target;
    if (isIgnoredNode(rawTarget)) return;

    const el = rawTarget && rawTarget.nodeType === 1 ? rawTarget : rawTarget && rawTarget.parentElement;
    if (!el) return;

    if (ev.type === 'keydown' && !SPECIAL_KEYS.has(ev.key)) {
      return;
    }

    if ((ev.type === 'pointerdown' || ev.type === 'mousedown' || ev.type === 'focus') && !isPointerInteresting(el)) {
      return;
    }

    // 操作直前までのDOM変化を先に記録して因果順序を同期
    flushMutations();

    const control = el.closest ? el.closest(INTERACTIVE_SELECTOR) : null;
    const entry = {
      e: ev.type,
      trusted: !!ev.isTrusted,
      el: serializeElement(el, { shallow: false, includeVis: true })
    };

    if (control && control !== el) {
      entry.c = serializeElement(control, { shallow: false, includeVis: true });
    }

    if (ev.type === 'keydown') {
      entry.key = ev.key;
      if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) {
        entry.mod = [
          ev.ctrlKey ? 'Ctrl' : '',
          ev.metaKey ? 'Meta' : '',
          ev.altKey ? 'Alt' : '',
          ev.shiftKey ? 'Shift' : ''
        ].filter(Boolean);
      }
    }

    if (ev.type === 'focus') {
      entry.focused = document.activeElement === el;
    }

    pushLog(entry);
  };

  const EVENT_TYPES = ['click', 'input', 'change', 'submit', 'keydown', 'pointerdown', 'mousedown', 'focus'];

  const startRecording = () => {
    if (recording) return;
    logs = [];
    nodeSeq = 0;
    nodeIds = new WeakMap();
    startTime = performance.now();
    recording = true;

    logs.push({
      meta: true,
      url: location.origin + location.pathname,
      title: document.title,
      startedAt: new Date().toISOString(),
      ts: 0
    });

    observer = new MutationObserver(processMutations);
    observer.observe(document.body || document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true
    });

    for (const type of EVENT_TYPES) {
      document.addEventListener(type, handleEvent, { capture: true, passive: true });
    }

    setMessage('記録中… 操作が終わったら「終了」を押してください');
    updateUi();
  };

  const copyText = async (text) => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {
      // fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute(UI_ATTR, '1');
      ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (_) {
      return false;
    }
  };

  const downloadJsonl = (text) => {
    const blob = new Blob([text], { type: 'application/x-ndjson;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nekonote-log-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`;
    a.setAttribute(UI_ATTR, '1');
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const stopRecording = async () => {
    if (!recording) return;
    flushMutations();
    recording = false;

    if (observer) {
      observer.disconnect();
      observer = null;
    }
    for (const type of EVENT_TYPES) {
      document.removeEventListener(type, handleEvent, { capture: true });
    }

    lastJsonl = logs.map((row) => JSON.stringify(row)).join('\n');
    window.__nekonoteLog = lastJsonl;

    const copied = await copyText(lastJsonl);
    if (copied) {
      setMessage(`終了: ${logs.length}件をコピーしました`);
    } else {
      setMessage(`コピー失敗 (${logs.length}件) → 「DL」ボタンで保存してください`);
    }
    console.info(`[nekonote] 記録終了: ${logs.length}件 (${lastJsonl.length} chars). window.__nekonoteLog にも保存済み`);
    updateUi();
  };

  // --- 右下フローティングUI ---
  const panel = document.createElement('div');
  panel.setAttribute(UI_ATTR, '1');
  panel.style.cssText = [
    'position:fixed',
    'right:16px',
    'bottom:16px',
    'z-index:2147483647',
    'background:#18181b',
    'color:#f4f4f5',
    'border:1px solid #3f3f46',
    'border-radius:10px',
    'padding:10px 12px',
    'font:12px/1.4 -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif',
    'box-shadow:0 8px 24px rgba(0,0,0,0.35)',
    'min-width:220px',
    'user-select:none'
  ].join(';');

  const header = document.createElement('div');
  header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;';

  const titleEl = document.createElement('span');
  titleEl.style.cssText = 'font-weight:600;display:flex;align-items:center;gap:6px;';

  const dotEl = document.createElement('span');
  dotEl.style.cssText = 'width:8px;height:8px;border-radius:50%;background:#71717a;display:inline-block;';

  const statusTextEl = document.createElement('span');
  statusTextEl.textContent = 'Nekonote Observer';

  titleEl.appendChild(dotEl);
  titleEl.appendChild(statusTextEl);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = '×';
  closeBtn.title = 'パネルを閉じる';
  closeBtn.style.cssText = 'background:transparent;border:none;color:#a1a1aa;cursor:pointer;font-size:15px;line-height:1;padding:0 2px;';

  header.appendChild(titleEl);
  header.appendChild(closeBtn);

  const btnRow = document.createElement('div');
  btnRow.style.cssText = 'display:flex;gap:6px;margin-bottom:6px;';

  const makeBtn = (label, bg) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = `flex:1;padding:6px 10px;border:none;border-radius:6px;background:${bg};color:#fff;font-weight:600;font-size:12px;cursor:pointer;`;
    return b;
  };

  const startBtn = makeBtn('開始', '#16a34a');
  const stopBtn = makeBtn('終了 & コピー', '#dc2626');
  const dlBtn = makeBtn('DL', '#3f3f46');
  dlBtn.style.flex = '0 0 auto';
  dlBtn.title = 'JSONLファイルとして保存';

  btnRow.appendChild(startBtn);
  btnRow.appendChild(stopBtn);
  btnRow.appendChild(dlBtn);

  const msgEl = document.createElement('div');
  msgEl.style.cssText = 'font-size:11px;color:#a1a1aa;word-break:break-all;';
  msgEl.textContent = '「開始」を押して操作を記録します';

  panel.appendChild(header);
  panel.appendChild(btnRow);
  panel.appendChild(msgEl);
  (document.body || document.documentElement).appendChild(panel);

  const setMessage = (text) => {
    msgEl.textContent = text;
  };

  const updateUi = () => {
    dotEl.style.background = recording ? '#ef4444' : '#71717a';
    statusTextEl.textContent = recording ? `記録中 (${logs.length}件)` : `待機中 (${logs.length}件)`;
    startBtn.disabled = recording;
    startBtn.style.opacity = recording ? '0.45' : '1';
    stopBtn.disabled = !recording;
    stopBtn.style.opacity = recording ? '1' : '0.45';
    dlBtn.disabled = !lastJsonl;
    dlBtn.style.opacity = lastJsonl ? '1' : '0.45';
  };

  startBtn.addEventListener('click', () => startRecording());
  stopBtn.addEventListener('click', () => stopRecording());
  dlBtn.addEventListener('click', () => {
    if (lastJsonl) downloadJsonl(lastJsonl);
  });

  const destroy = () => {
    if (recording) {
      recording = false;
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      for (const type of EVENT_TYPES) {
        document.removeEventListener(type, handleEvent, { capture: true });
      }
    }
    panel.remove();
    delete window[GLOBAL_KEY];
  };

  closeBtn.addEventListener('click', destroy);

  window[GLOBAL_KEY] = {
    start: startRecording,
    stop: stopRecording,
    getLog: () => lastJsonl,
    destroy
  };

  updateUi();
  console.info('[nekonote] Observer UI を右下に表示しました。「開始」を押して記録を始めてください。');
})();
