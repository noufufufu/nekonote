// Nekonote オプション演出: ホタル妖精 Canvas オーバーレイ
// runtime.js と組み合わせると自動で有効化されます（単体では何も実行しません）
const createFairy = ({ fullSpanMs = 3000, isAborted = () => false } = {}) => {
  const canvas = document.createElement('canvas');
  canvas.style.cssText =
    'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483646;pointer-events:none;display:block;';
  const ctx = canvas.getContext('2d');
  let dpr = 1;
  let w = window.innerWidth;
  let h = window.innerHeight;

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize);
  (document.body || document.documentElement).appendChild(canvas);

  let x = w - 140;
  let y = h - 100;
  let alive = true;
  let flying = false;
  let hovering = false;
  let rafId = 0;
  let lastScrollX = window.scrollX;
  let lastScrollY = window.scrollY;
  const sparks = [];
  const ripples = [];

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

  // スクロール時に背景と一緒に自然についてくる（ワープ感の解消）
  const onScroll = () => {
    const dx = window.scrollX - lastScrollX;
    const dy = window.scrollY - lastScrollY;
    lastScrollX = window.scrollX;
    lastScrollY = window.scrollY;
    if (!flying) {
      x = clamp(x - dx, 20, w - 20);
      y = clamp(y - dy, 20, h - 20);
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });

  const spawnSpark = (sx, sy, speed = 0.6) => {
    const a = Math.random() * Math.PI * 2;
    const v = (0.2 + Math.random() * 0.8) * speed;
    sparks.push({
      x: sx + (Math.random() - 0.5) * 4,
      y: sy + (Math.random() - 0.5) * 4,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - 0.15,
      r: 1 + Math.random() * 1.6,
      life: 1,
      decay: 0.025 + Math.random() * 0.022
    });
  };

  const render = (t) => {
    if (!alive) return;
    ctx.clearRect(0, 0, w, h);

    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.r += 1.35;
      rp.a *= 0.89;
      if (rp.a < 0.02) {
        ripples.splice(i, 1);
        continue;
      }
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 244, 180, ${rp.a})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.x += p.vx;
      p.y += p.vy;
      p.life -= p.decay;
      if (p.life <= 0) {
        sparks.splice(i, 1);
        continue;
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 248, 200, ${p.life * 0.85})`;
      ctx.fill();
    }

    const ampX = flying ? 1.5 : hovering ? 15 : 4;
    const ampY = flying ? 1.5 : hovering ? 10 : 3.5;
    const fx = x + Math.sin(t * 0.0022) * ampX;
    const fy = y + Math.sin(t * 0.0044) * ampY;
    const pulse = 0.8 + 0.2 * Math.sin(t * 0.007);

    const g = ctx.createRadialGradient(fx, fy, 0.5, fx, fy, 15 * pulse);
    g.addColorStop(0, 'rgba(255, 255, 245, 0.98)');
    g.addColorStop(0.3, 'rgba(255, 242, 166, 0.72)');
    g.addColorStop(0.65, 'rgba(180, 245, 210, 0.22)');
    g.addColorStop(1, 'rgba(180, 245, 210, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(fx, fy, 15 * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(fx, fy, 2.3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    if (Math.random() < (hovering ? 0.28 : 0.16)) spawnSpark(fx, fy, 0.3);
    rafId = requestAnimationFrame(render);
  };
  rafId = requestAnimationFrame(render);

  // 大きめ＆ランダムな3次ベジェ曲線でふわ〜っと移動
  const flyTo = (tx, ty, { durationOverride } = {}) =>
    new Promise((resolve) => {
      if (!alive) return resolve();
      hovering = false;
      const sx = x;
      const sy = y;
      const dx = tx - sx;
      const dy = ty - sy;
      const dist = Math.hypot(dx, dy);
      if (dist < 4) {
        x = tx;
        y = ty;
        return resolve();
      }

      const span = Math.max(w, 800);
      const duration =
        durationOverride || Math.min(fullSpanMs * 1.15, Math.max(500, (dist / span) * fullSpanMs));

      const nx = -dy / dist;
      const ny = dx / dist;
      const sCurve = Math.random() < 0.55 ? -1 : 1;
      const dir = Math.random() < 0.5 ? 1 : -1;
      const spread1 = Math.min(260, Math.max(70, dist * (0.3 + Math.random() * 0.32))) * dir;
      const spread2 = Math.min(240, Math.max(60, dist * (0.25 + Math.random() * 0.32))) * dir * sCurve;

      const c1x = clamp(sx + dx * 0.32 + nx * spread1, 24, w - 24);
      const c1y = clamp(sy + dy * 0.32 + ny * spread1, 24, h - 24);
      const c2x = clamp(sx + dx * 0.7 + nx * spread2, 24, w - 24);
      const c2y = clamp(sy + dy * 0.7 + ny * spread2, 24, h - 24);

      const start = performance.now();
      flying = true;

      const step = (now) => {
        if (!alive || isAborted()) {
          flying = false;
          return resolve();
        }
        const p = Math.min(1, (now - start) / duration);
        const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        const inv = 1 - e;
        x = inv * inv * inv * sx + 3 * inv * inv * e * c1x + 3 * inv * e * e * c2x + e * e * e * tx;
        y = inv * inv * inv * sy + 3 * inv * inv * e * c1y + 3 * inv * e * e * c2y + e * e * e * ty;
        if (Math.random() < 0.5) spawnSpark(x, y, 0.45);
        if (p < 1) requestAnimationFrame(step);
        else {
          flying = false;
          resolve();
        }
      };
      requestAnimationFrame(step);
    });

  // 読み取り対象を左端から右端へさーっと波打ちながら横切る
  const sweep = async (leftX, rightX, midY) => {
    if (!alive || isAborted()) return;
    await flyTo(leftX, midY, { durationOverride: Math.min(1400, Math.max(450, fullSpanMs * 0.4)) });
    if (!alive || isAborted()) return;

    const dist = Math.max(40, Math.abs(rightX - leftX));
    const duration = Math.min(1300, Math.max(480, (dist / Math.max(w, 800)) * fullSpanMs * 0.65));
    const waveAmp = 7 + Math.random() * 6;
    const start = performance.now();
    flying = true;

    await new Promise((resolve) => {
      const step = (now) => {
        if (!alive || isAborted()) {
          flying = false;
          return resolve();
        }
        const p = Math.min(1, (now - start) / duration);
        const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        x = leftX + (rightX - leftX) * e;
        y = midY + Math.sin(p * Math.PI * 3) * waveAmp;
        if (Math.random() < 0.72) spawnSpark(x, y, 0.55);
        if (p < 1) requestAnimationFrame(step);
        else {
          flying = false;
          resolve();
        }
      };
      requestAnimationFrame(step);
    });
  };

  const setHovering = (flag) => {
    hovering = !!flag;
  };

  const tap = (tx, ty) => {
    if (!alive) return;
    x = tx;
    y = ty;
    ripples.push({ x: tx, y: ty, r: 3, a: 0.9 });
    for (let i = 0; i < 8; i++) spawnSpark(tx, ty, 1.35);
  };

  const destroy = () => {
    if (!alive) return;
    alive = false;
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', resize);
    window.removeEventListener('scroll', onScroll);
    sparks.length = 0;
    ripples.length = 0;
    canvas.remove();
  };

  return { flyTo, sweep, setHovering, tap, destroy };
};
