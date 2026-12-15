// Nekonote 軽量DOM操作ランタイム（Base Web / React SPA向け）
// ※ fairy.js の createFairy が読み込まれている場合のみ妖精演出を自動連携します
const createRuntime = (onStatus, config = {}) => {
  let aborted = false;
  const fullSpanMs = typeof config.fullSpanMs === 'number' ? config.fullSpanMs : 3000;

  // --- 基本機能: 誤操作防止の半透明マスク ---
  const mask = document.createElement('div');
  mask.style.cssText =
    'position:fixed;inset:0;z-index:2147483645;background:rgba(10,14,24,0.14);pointer-events:auto;transition:background 0.2s ease;';
  (document.body || document.documentElement).appendChild(mask);

  // --- オプション演出: fairy.js があれば自動有効化 ---
  const fairy =
    typeof createFairy === 'function'
      ? createFairy({ fullSpanMs, isAborted: () => aborted })
      : null;

  // --- 実行中のみ表示する中央ローディング風ステータス & プログレスバー ---
  const createHud = () => {
    const box = document.createElement('div');
    box.style.cssText =
      'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483646;pointer-events:none;background:rgba(15,20,34,0.56);border:1px solid rgba(255,244,180,0.24);border-radius:14px;padding:16px 24px;min-width:290px;max-width:min(500px,86vw);text-align:center;color:#f8fafc;box-shadow:0 8px 28px rgba(0,0,0,0.28);backdrop-filter:blur(3px);font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;';
    const main = document.createElement('div');
    main.style.cssText = 'font-size:16px;font-weight:600;letter-spacing:0.02em;line-height:1.5;color:#fef9c3;';
    const sub = document.createElement('div');
    sub.style.cssText = 'font-size:12px;color:#cbd5e1;margin-top:4px;min-height:1.4em;';
    const track = document.createElement('div');
    track.style.cssText = 'margin-top:12px;height:6px;border-radius:999px;background:rgba(255,255,255,0.14);overflow:hidden;display:none;';
    const bar = document.createElement('div');
    bar.style.cssText = 'height:100%;width:0%;border-radius:999px;background:linear-gradient(90deg,#fde047,#86efac);transition:width 0.35s ease;';
    track.appendChild(bar);
    box.appendChild(main);
    box.appendChild(sub);
    box.appendChild(track);
    (document.body || document.documentElement).appendChild(box);

    return {
      update: (msg, progress) => {
        main.textContent = msg;
        if (progress && typeof progress.ratio === 'number') {
          track.style.display = 'block';
          bar.style.width = `${Math.round(Math.min(1, Math.max(0, progress.ratio)) * 100)}%`;
          sub.textContent = progress.sub || '';
        } else if (progress && progress.sub) {
          sub.textContent = progress.sub;
        }
      },
      setDim: (dim) => {
        box.style.top = dim ? '14%' : '50%';
        box.style.opacity = dim ? '0.88' : '1';
      },
      destroy: () => box.remove()
    };
  };

  const hud = createHud();

  const activeSleeps = new Set();

  const destroy = () => {
    if (fairy) fairy.destroy();
    hud.destroy();
    mask.remove();
  };

  const abort = () => {
    aborted = true;
    for (const cancel of activeSleeps) cancel();
    activeSleeps.clear();
    destroy();
  };

  const setBlocking = (blocking) => {
    mask.style.pointerEvents = blocking ? 'auto' : 'none';
    mask.style.background = blocking ? 'rgba(10,14,24,0.14)' : 'rgba(10,14,24,0.04)';
    hud.setDim(!blocking);
  };

  const checkAbort = () => {
    if (aborted) throw new Error('ユーザーにより中断されました');
  };

  const status = (msg, progress) => {
    hud.update(msg, progress);
    if (typeof onStatus === 'function') onStatus(msg);
  };

  const sleep = (ms) =>
    new Promise((resolve, reject) => {
      if (aborted) {
        reject(new Error('ユーザーにより中断されました'));
        return;
      }
      const cancel = () => {
        clearTimeout(id);
        activeSleeps.delete(cancel);
        reject(new Error('ユーザーにより中断されました'));
      };
      const id = setTimeout(() => {
        activeSleeps.delete(cancel);
        if (aborted) reject(new Error('ユーザーにより中断されました'));
        else resolve();
      }, ms);
      activeSleeps.add(cancel);
    });

  const isVisible = (el) => {
    if (!el || !el.isConnected) return false;
    try {
      if (typeof el.checkVisibility === 'function') {
        return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      }
    } catch (_) {}
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const waitFor = async (fn, { timeout = 15000, interval = 120, desc = '条件' } = {}) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      checkAbort();
      const res = fn();
      if (res) return res;
      await sleep(interval);
    }
    throw new Error(`タイムアウト: ${desc}`);
  };

  const waitGone = async (fn, { timeout = 15000, interval = 120, desc = '要素消失' } = {}) =>
    waitFor(() => !fn(), { timeout, interval, desc });

  const findVisible = (selector, root = document) =>
    Array.from(root.querySelectorAll(selector)).find(isVisible) || null;

  const findByText = (selector, text, { root = document, exact = true, visibleOnly = true } = {}) => {
    const target = text.trim();
    return (
      Array.from(root.querySelectorAll(selector)).find((el) => {
        if (visibleOnly && !isVisible(el)) return false;
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        return exact ? t === target : t.includes(target);
      }) || null
    );
  };

  const findScrollParent = (el) => {
    let cur = el.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const s = getComputedStyle(cur);
      if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight + 2) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  };

  const smoothScrollToElement = async (el) => {
    const scrollParent = findScrollParent(el);
    if (scrollParent) {
      const pRect = scrollParent.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      if (eRect.top < pRect.top + 8 || eRect.bottom > pRect.bottom - 8) {
        const startTop = scrollParent.scrollTop;
        const maxTop = scrollParent.scrollHeight - scrollParent.clientHeight;
        const desiredTop = startTop + (eRect.top - pRect.top) - (pRect.height - eRect.height) / 2;
        const targetTop = Math.min(maxTop, Math.max(0, desiredTop));
        const delta = targetTop - startTop;
        if (Math.abs(delta) >= 2) {
          const duration = Math.min(800, Math.max(350, Math.abs(delta) * 1.4));
          const startTime = performance.now();
          await new Promise((resolve) => {
            const tick = (now) => {
              if (aborted) return resolve();
              const p = Math.min(1, (now - startTime) / duration);
              const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
              scrollParent.scrollTop = startTop + delta * e;
              if (p < 1) requestAnimationFrame(tick);
              else resolve();
            };
            requestAnimationFrame(tick);
          });
          checkAbort();
        }
      }
      return;
    }

    const preRect = el.getBoundingClientRect();
    if (preRect.top >= 36 && preRect.bottom <= window.innerHeight - 36) return;

    const maxScrollY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    if (maxScrollY > 0) {
      const startY = window.scrollY;
      const desiredY = startY + preRect.top - (window.innerHeight - preRect.height) / 2;
      const targetY = Math.min(maxScrollY, Math.max(0, desiredY));
      const delta = targetY - startY;
      if (Math.abs(delta) >= 4) {
        const duration = Math.min(1800, Math.max(700, Math.abs(delta) * 2.4));
        const startTime = performance.now();
        await new Promise((resolve) => {
          const tick = (now) => {
            if (aborted) return resolve();
            const p = Math.min(1, (now - startTime) / duration);
            const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
            window.scrollTo(window.scrollX, startY + delta * e);
            if (p < 1) requestAnimationFrame(tick);
            else resolve();
          };
          requestAnimationFrame(tick);
        });
        checkAbort();
      }
    }
  };

  const scan = async (el) => {
    checkAbort();
    if (!fairy || !el || !el.isConnected) return;
    await smoothScrollToElement(el);
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const pad = Math.min(24, rect.width * 0.1);
    const leftX = Math.max(24, rect.left + pad);
    const rightX = Math.min(window.innerWidth - 24, rect.right - pad);
    const midY = Math.min(window.innerHeight - 24, Math.max(24, rect.top + rect.height / 2));
    await fairy.sweep(leftX, rightX, midY);
  };

  const hover = async (el) => {
    checkAbort();
    if (!fairy) return;
    if (!el || !el.isConnected) {
      fairy.setHovering(true);
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const tx = Math.min(window.innerWidth - 28, Math.max(28, rect.left + rect.width / 2));
      const ty = Math.min(window.innerHeight - 28, Math.max(28, rect.top + rect.height / 2));
      await fairy.flyTo(tx, ty);
    }
    fairy.setHovering(true);
  };

  const click = async (el, { waitAfter = 280 } = {}) => {
    checkAbort();
    if (!el || !el.isConnected) throw new Error('クリック対象が見つかりません');

    await smoothScrollToElement(el);

    if (fairy) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const tx = rect.left + rect.width / 2;
        const ty = rect.top + rect.height / 2;
        await fairy.flyTo(tx, ty);
        checkAbort();
        fairy.tap(tx, ty);
        await sleep(140);
      }
    }

    const opts = { bubbles: true, cancelable: true, composed: true, view: window };
    el.dispatchEvent(new MouseEvent('mouseover', opts));
    el.dispatchEvent(new MouseEvent('mouseenter', { ...opts, bubbles: false }));
    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    }
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    if (typeof el.focus === 'function') {
      try {
        el.focus({ preventScroll: true });
      } catch (_) {}
    }
    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    }
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    if (typeof el.click === 'function') {
      el.click();
    } else {
      el.dispatchEvent(new MouseEvent('click', opts));
    }
    if (waitAfter > 0) await sleep(waitAfter);
  };

  return {
    abort,
    destroy,
    setBlocking,
    isAborted: () => aborted,
    status,
    sleep,
    isVisible,
    waitFor,
    waitGone,
    findVisible,
    findByText,
    scan,
    hover,
    click
  };
};
