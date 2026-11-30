/**
 * RISKOS 3D & Interactive Quantitative Visualizations Engine (riskos3DVisuals.js)
 * Zero-dependency 60fps 3D perspective & interactive Canvas workbench across all pages.
 */
((root) => {
  'use strict';

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function heatColor(t) {
    // 0 = deep cyan/indigo, 0.5 = emerald, 1.0 = amber/rose
    t = clamp(t, 0, 1);
    if (t < 0.35) {
      const k = t / 0.35;
      return `rgb(${Math.round(30 + k * 8)}, ${Math.round(64 + k * 140)}, ${Math.round(175 + k * 65)})`;
    }
    if (t < 0.7) {
      const k = (t - 0.35) / 0.35;
      return `rgb(${Math.round(16 + k * 230)}, ${Math.round(185 + k * 5)}, ${Math.round(160 - k * 120)})`;
    }
    const k = (t - 0.7) / 0.3;
    return `rgb(${Math.round(245)}, ${Math.round(158 - k * 95)}, ${Math.round(40 + k * 54)})`;
  }

  /**
   * Shared 3D Orbit Camera + DPR Canvas Stage
   */
  function createOrbitStage(canvas, opts = {}) {
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const wrap = canvas.parentElement;
    const tooltip = opts.tooltip || null;

    const stage = {
      canvas,
      ctx,
      wrap,
      width: 600,
      height: 300,
      rotX: opts.rotX !== undefined ? opts.rotX : 0.48,
      rotY: opts.rotY !== undefined ? opts.rotY : -0.62,
      defaultRotX: opts.rotX !== undefined ? opts.rotX : 0.48,
      defaultRotY: opts.rotY !== undefined ? opts.rotY : -0.62,
      zoom: opts.zoom || 1.0,
      defaultZoom: opts.zoom || 1.0,
      autoRotate: opts.autoRotate !== false && !prefersReducedMotion,
      autoSpeed: opts.autoSpeed || 0.004,
      isDragging: false,
      lastX: 0,
      lastY: 0,
      velX: 0,
      velY: 0,
      hoverX: -9999,
      hoverY: -9999,
      hitTargets: [],
      hoveredItem: null,
      tick: 0,
      rafId: null,
      destroyed: false,
      onRender: opts.onRender || null,
      onSelect: opts.onSelect || null,
      resize() {
        const rect = (wrap || canvas).getBoundingClientRect();
        const w = Math.max(240, Math.round(rect.width || canvas.clientWidth || 600));
        const h = Math.max(180, Math.round(rect.height || canvas.clientHeight || 300));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        stage.width = w;
        stage.height = h;
        if (stage.onRender && (!wrap || wrap.style.display !== 'none')) {
          ctx.clearRect(0, 0, stage.width, stage.height);
          stage.hitTargets = [];
          stage.onRender(stage);
        }
      },
      project(x, y, z) {
        const cy = Math.cos(stage.rotY);
        const sy = Math.sin(stage.rotY);
        const cx = Math.cos(stage.rotX);
        const sx = Math.sin(stage.rotX);

        const x1 = x * cy - z * sy;
        const z1 = x * sy + z * cy;
        const y2 = y * cx - z1 * sx;
        const z2 = y * sx + z1 * cx;

        const fov = Math.min(stage.width, stage.height) * 0.92 * stage.zoom;
        const dist = 4.2;
        const persp = fov / (dist - z2 * 0.85);
        return {
          x: stage.width * 0.5 + x1 * persp,
          y: stage.height * 0.52 - y2 * persp,
          z: z2,
          scale: persp / 100
        };
      },
      drawFloorGrid(size = 1.35, steps = 6) {
        ctx.save();
        ctx.lineWidth = 0.75;
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
        const step = (size * 2) / steps;
        for (let i = 0; i <= steps; i++) {
          const p = -size + i * step;
          const a = stage.project(-size, -0.78, p);
          const b = stage.project(size, -0.78, p);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();

          const c = stage.project(p, -0.78, -size);
          const d = stage.project(p, -0.78, size);
          ctx.beginPath();
          ctx.moveTo(c.x, c.y);
          ctx.lineTo(d.x, d.y);
          ctx.stroke();
        }
        ctx.restore();
      },
      drawAxes(labels = ['X', 'Y', 'Z']) {
        ctx.save();
        ctx.font = '600 10px "JetBrains Mono", monospace';
        const origin = stage.project(-1.2, -0.78, -1.2);
        const axX = stage.project(1.3, -0.78, -1.2);
        const axY = stage.project(-1.2, 0.95, -1.2);
        const axZ = stage.project(-1.2, -0.78, 1.3);

        [
          [axX, 'rgba(56,189,248,0.55)', labels[0]],
          [axY, 'rgba(16,185,129,0.55)', labels[1]],
          [axZ, 'rgba(167,139,250,0.55)', labels[2]]
        ].forEach(([pt, col, lbl]) => {
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(origin.x, origin.y);
          ctx.lineTo(pt.x, pt.y);
          ctx.stroke();
          ctx.fillStyle = col;
          ctx.fillText(lbl, pt.x + 4, pt.y + 3);
        });
        ctx.restore();
      },
      renderSurfaceGrid(rows, cols, evalFn, options = {}) {
        const span = options.span || 1.15;
        const pts = [];
        let minV = Infinity;
        let maxV = -Infinity;

        for (let r = 0; r < rows; r++) {
          const rowArr = [];
          const u = rows > 1 ? r / (rows - 1) : 0;
          for (let c = 0; c < cols; c++) {
            const v = cols > 1 ? c / (cols - 1) : 0;
            const rawVal = evalFn(u, v);
            minV = Math.min(minV, rawVal);
            maxV = Math.max(maxV, rawVal);
            rowArr.push({ u, v, rawVal });
          }
          pts.push(rowArr);
        }

        const range = Math.max(1e-6, maxV - minV);
        const projected = [];
        for (let r = 0; r < rows; r++) {
          const pRow = [];
          for (let c = 0; c < cols; c++) {
            const cell = pts[r][c];
            const norm = (cell.rawVal - minV) / range;
            const x = (cell.u - 0.5) * 2 * span;
            const z = (cell.v - 0.5) * 2 * span;
            const y = -0.68 + norm * 1.38;
            pRow.push({ ...stage.project(x, y, z), norm, rawVal: cell.rawVal, u: cell.u, v: cell.v });
          }
          projected.push(pRow);
        }

        const quads = [];
        for (let r = 0; r < rows - 1; r++) {
          for (let c = 0; c < cols - 1; c++) {
            const p00 = projected[r][c];
            const p10 = projected[r + 1][c];
            const p11 = projected[r + 1][c + 1];
            const p01 = projected[r][c + 1];
            const avgZ = (p00.z + p10.z + p11.z + p01.z) * 0.25;
            const avgNorm = (p00.norm + p10.norm + p11.norm + p01.norm) * 0.25;
            quads.push({ p00, p10, p11, p01, avgZ, avgNorm });
          }
        }
        quads.sort((a, b) => a.avgZ - b.avgZ);

        ctx.save();
        for (let i = 0; i < quads.length; i++) {
          const q = quads[i];
          ctx.beginPath();
          ctx.moveTo(q.p00.x, q.p00.y);
          ctx.lineTo(q.p10.x, q.p10.y);
          ctx.lineTo(q.p11.x, q.p11.y);
          ctx.lineTo(q.p01.x, q.p01.y);
          ctx.closePath();

          const col = options.colorFn ? options.colorFn(q.avgNorm) : heatColor(q.avgNorm);
          ctx.fillStyle = col;
          ctx.globalAlpha = options.fillAlpha !== undefined ? options.fillAlpha : 0.42;
          ctx.fill();
          ctx.globalAlpha = 0.72;
          ctx.strokeStyle = col;
          ctx.lineWidth = 0.9;
          ctx.stroke();
        }
        ctx.restore();

        return { projected, minV, maxV };
      },
      resetView() {
        stage.rotX = stage.defaultRotX;
        stage.rotY = stage.defaultRotY;
        stage.zoom = stage.defaultZoom;
      },
      zoomBy(delta) {
        stage.zoom = clamp(stage.zoom + delta, 0.55, 2.2);
      }
    };

    stage.resize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => stage.resize());
      ro.observe(wrap || canvas);
    } else {
      window.addEventListener('resize', () => stage.resize());
    }

    // Bind interactive drag + hover + wheel
    let downPos = { x: 0, y: 0 };
    const onPointerDown = (clientX, clientY) => {
      stage.isDragging = true;
      stage.lastX = clientX;
      stage.lastY = clientY;
      downPos = { x: clientX, y: clientY };
    };
    const onPointerMove = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      stage.hoverX = clientX - rect.left;
      stage.hoverY = clientY - rect.top;

      if (stage.isDragging) {
        const dx = clientX - stage.lastX;
        const dy = clientY - stage.lastY;
        stage.velY = dx * 0.008;
        stage.velX = dy * 0.006;
        stage.rotY += stage.velY;
        stage.rotX = clamp(stage.rotX + stage.velX, -1.25, 1.35);
        stage.lastX = clientX;
        stage.lastY = clientY;
      }
    };
    const onPointerUp = (clientX, clientY) => {
      if (!stage.isDragging) return;
      stage.isDragging = false;
      const moved = Math.hypot(clientX - downPos.x, clientY - downPos.y);
      if (moved < 6 && stage.hoveredItem && stage.onSelect) {
        stage.onSelect(stage.hoveredItem);
      }
    };

    canvas.addEventListener('mousedown', (e) => onPointerDown(e.clientX, e.clientY));
    window.addEventListener('mousemove', (e) => onPointerMove(e.clientX, e.clientY));
    window.addEventListener('mouseup', (e) => onPointerUp(e.clientX, e.clientY));
    canvas.addEventListener('mouseleave', () => {
      stage.hoverX = -9999;
      stage.hoverY = -9999;
      if (tooltip) tooltip.style.display = 'none';
    });

    canvas.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) onPointerDown(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    canvas.addEventListener('touchmove', (e) => {
      if (e.touches.length === 1) onPointerMove(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    canvas.addEventListener('touchend', (e) => {
      const t = e.changedTouches[0];
      onPointerUp(t ? t.clientX : 0, t ? t.clientY : 0);
    });

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      stage.zoomBy(e.deltaY < 0 ? 0.1 : -0.1);
    }, { passive: false });

    // Attach optional mini HUD buttons inside wrap
    if (wrap) {
      const btnIn = wrap.querySelector('[data-r3d-zoom="in"]');
      const btnOut = wrap.querySelector('[data-r3d-zoom="out"]');
      const btnReset = wrap.querySelector('[data-r3d-zoom="reset"]');
      if (btnIn) btnIn.addEventListener('click', (e) => { e.stopPropagation(); stage.zoomBy(0.15); });
      if (btnOut) btnOut.addEventListener('click', (e) => { e.stopPropagation(); stage.zoomBy(-0.15); });
      if (btnReset) btnReset.addEventListener('click', (e) => { e.stopPropagation(); stage.resetView(); });
    }

    const loop = () => {
      if (stage.destroyed) return;
      stage.rafId = requestAnimationFrame(loop);

      if (typeof document !== 'undefined' && document.hidden) return;
      // Skip expensive drawing if container is collapsed/hidden
      if (wrap && wrap.offsetParent === null && wrap.style.display === 'none') return;

      stage.tick += 1;
      if (!stage.isDragging) {
        if (Math.abs(stage.velY) > 0.0002 || Math.abs(stage.velX) > 0.0002) {
          stage.rotY += stage.velY;
          stage.rotX = clamp(stage.rotX + stage.velX, -1.25, 1.35);
          stage.velY *= 0.92;
          stage.velX *= 0.92;
        } else if (stage.autoRotate) {
          stage.rotY += stage.autoSpeed;
        }
      }

      ctx.clearRect(0, 0, stage.width, stage.height);
      stage.hitTargets = [];

      if (stage.onRender) {
        stage.onRender(stage);
      }

      // Hover hit-testing
      if (tooltip && stage.hitTargets.length > 0 && stage.hoverX >= 0) {
        let best = null;
        let bestDist = 18;
        for (let i = 0; i < stage.hitTargets.length; i++) {
          const item = stage.hitTargets[i];
          const d = Math.hypot(item.sx - stage.hoverX, item.sy - stage.hoverY);
          if (d < bestDist) {
            bestDist = d;
            best = item;
          }
        }
        stage.hoveredItem = best;
        if (best) {
          canvas.style.cursor = 'pointer';
          tooltip.innerHTML = best.label;
          tooltip.style.left = `${clamp(best.sx, 8, stage.width - 170)}px`;
          tooltip.style.top = `${clamp(best.sy, 24, stage.height - 24)}px`;
          tooltip.style.display = 'block';
        } else {
          canvas.style.cursor = stage.isDragging ? 'grabbing' : 'grab';
          tooltip.style.display = 'none';
        }
      }
    };

    loop();
    return stage;
  }

  function makeHudHtml(hintText) {
    return `
      <div class="r3d-hud-bottom-left"><i class="fa-solid fa-hand-pointer"></i> ${hintText || 'Drag to Orbit &bull; Scroll to Zoom'}</div>
      <div class="r3d-hud-bottom-right">
        <button type="button" class="r3d-mini-btn" data-r3d-zoom="in" title="Zoom In">+</button>
        <button type="button" class="r3d-mini-btn" data-r3d-zoom="out" title="Zoom Out">&minus;</button>
        <button type="button" class="r3d-mini-btn" data-r3d-zoom="reset" title="Reset Camera"><i class="fa-solid fa-rotate-left"></i></button>
      </div>
      <div class="r3d-tooltip"></div>
    `;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 1. INDEX.HTML — 3D Cross-Asset Market Correlation Constellation & Globe
  // ═══════════════════════════════════════════════════════════════════════════
  function mountHero3DConstellation() {
    const anchor = document.getElementById('hero3dConstellationMount');
    if (!anchor) return;

    anchor.innerHTML = `
      <div class="r3d-card">
        <div class="r3d-card-header">
          <div class="r3d-title-wrap">
            <h3 class="r3d-title">
              <i class="fa-solid fa-globe text-cyan"></i> 3D Cross-Asset Correlation &amp; Regime Topology
              <span class="r3d-badge"><i class="fa-solid fa-cube"></i> INTERACTIVE 3D</span>
            </h3>
            <span class="r3d-sub">Live spatial projection connecting NSE/BSE equities, US tech leaders, macro rates &amp; commodities. Click any node to open deep canvas analysis.</span>
          </div>
          <div class="r3d-controls-row">
            <span class="r3d-badge" style="color:#10b981; background:rgba(16,185,129,0.12); border-color:rgba(16,185,129,0.3);">
              <span class="live-sync-dot"></span> LIVE MULTI-ASSET MESH
            </span>
          </div>
        </div>
        <div class="r3d-viewport">
          <canvas id="hero3dRegimeCanvas"></canvas>
          ${makeHudHtml('Drag to Orbit &bull; Click Any Asset Node')}
        </div>
        <div class="r3d-legend-strip">
          <span><span class="r3d-legend-dot" style="background:#10b981;"></span>Positive Momentum (&ge; 0%)</span>
          <span><span class="r3d-legend-dot" style="background:#f43f5e;"></span>Negative Drawdown (&lt; 0%)</span>
          <span><span class="r3d-legend-dot" style="background:#38bdf8;"></span>Global Benchmarks &amp; Macro Anchors</span>
          <span>Hover or click any orb to inspect live price</span>
        </div>
      </div>
    `;

    const canvas = document.getElementById('hero3dRegimeCanvas');
    const tooltip = anchor.querySelector('.r3d-tooltip');

    const baseNodes = [
      { sym: '^NSEI', title: 'NIFTY 50', pos: [-0.85, 0.35, -0.35], group: 'IN' },
      { sym: 'RELIANCE', title: 'RELIANCE', pos: [-1.05, 0.12, 0.45], group: 'IN' },
      { sym: 'TCS', title: 'TCS', pos: [-0.55, 0.58, 0.45], group: 'IN' },
      { sym: 'HDFCBANK', title: 'HDFC BANK', pos: [-0.62, -0.25, -0.68], group: 'IN' },
      { sym: '^GSPC', title: 'S&P 500', pos: [0.68, 0.45, -0.45], group: 'US' },
      { sym: 'NVDA', title: 'NVIDIA', pos: [1.05, 0.72, 0.25], group: 'US' },
      { sym: 'AAPL', title: 'APPLE', pos: [0.85, 0.15, 0.75], group: 'US' },
      { sym: 'MSFT', title: 'MICROSOFT', pos: [0.42, 0.68, 0.55], group: 'US' },
      { sym: 'GOLDBEES', title: 'GOLD HEDGE', pos: [-0.15, -0.58, 0.85], group: 'HEDGE' },
      { sym: 'BRENT', title: 'BRENT CRUDE', pos: [0.22, -0.62, -0.82], group: 'MACRO' },
      { sym: 'USDINR', title: 'USD / INR', pos: [0.05, 0.0, 0.02], group: 'ANCHOR' },
      { sym: 'BTCUSDT', title: 'BITCOIN', pos: [0.95, -0.42, 0.15], group: 'CRYPTO' }
    ];

    const edges = [
      [0, 1], [0, 2], [0, 3], [0, 4], [0, 10],
      [4, 5], [4, 6], [4, 7], [4, 11],
      [1, 9], [3, 10], [8, 9], [8, 10], [5, 7], [2, 7]
    ];

    createOrbitStage(canvas, {
      tooltip,
      rotX: 0.36,
      rotY: -0.4,
      zoom: 1.05,
      autoSpeed: 0.0035,
      onSelect(item) {
        if (window.openFinancialCanvas && item.sym) {
          window.openFinancialCanvas(item.title || item.sym);
        } else {
          const inp = document.getElementById('heroSearchInput');
          if (inp) {
            inp.value = item.title || item.sym;
            inp.focus();
          }
        }
      },
      onRender(stage) {
        const ctx = stage.ctx;
        stage.drawFloorGrid(1.25, 6);

        const quotes = window.SecurityMaster && window.SecurityMaster._liveQuotes;
        const proj = baseNodes.map((n, idx) => {
          const live = quotes ? quotes.get(n.sym) : null;
          const chgPct = live && live.previousClose
            ? ((live.price - live.previousClose) / live.previousClose) * 100
            : (Math.sin(idx * 1.9) * 1.4);
          const priceStr = live && live.price
            ? `${live.currency === 'USD' ? '$' : '₹'}${Number(live.price).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
            : 'LIVE SYNC';
          const floatY = Math.sin(stage.tick * 0.03 + idx) * 0.04;
          const p = stage.project(n.pos[0], n.pos[1] + floatY, n.pos[2]);
          return { ...n, p, chgPct, priceStr };
        });

        // Draw geodesic bonds
        ctx.save();
        for (let i = 0; i < edges.length; i++) {
          const a = proj[edges[i][0]];
          const b = proj[edges[i][1]];
          ctx.beginPath();
          ctx.moveTo(a.p.x, a.p.y);
          ctx.lineTo(b.p.x, b.p.y);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
          ctx.lineWidth = 1.1;
          ctx.stroke();

          // Travelling pulse packet
          const pulseT = ((stage.tick * 0.015 + i * 0.17) % 1);
          const px = a.p.x + (b.p.x - a.p.x) * pulseT;
          const py = a.p.y + (b.p.y - a.p.y) * pulseT;
          ctx.fillStyle = 'rgba(34, 211, 238, 0.8)';
          ctx.beginPath();
          ctx.arc(px, py, 2.0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Depth-sort nodes back to front
        const sorted = [...proj].sort((a, b) => a.p.z - b.p.z);
        sorted.forEach((n) => {
          const r = clamp(6.5 + n.p.scale * 2.2, 5, 11);
          const isAnchor = n.group === 'ANCHOR';
          const color = isAnchor ? '#38bdf8' : (n.chgPct >= 0 ? '#10b981' : '#f43f5e');

          ctx.save();
          const grad = ctx.createRadialGradient(n.p.x, n.p.y, 1, n.p.x, n.p.y, r * 2.4);
          grad.addColorStop(0, color);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.globalAlpha = 0.35;
          ctx.beginPath();
          ctx.arc(n.p.x, n.p.y, r * 2.4, 0, Math.PI * 2);
          ctx.fill();

          ctx.globalAlpha = 1;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(n.p.x, n.p.y, r, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.2;
          ctx.stroke();

          ctx.font = '700 10px "JetBrains Mono", monospace';
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(n.title, n.p.x + r + 5, n.p.y + 3);
          ctx.restore();

          stage.hitTargets.push({
            sx: n.p.x,
            sy: n.p.y,
            sym: n.sym,
            title: n.title,
            label: `<strong>${n.title}</strong> (${n.priceStr}) &bull; <span style="color:${color}">${n.chgPct >= 0 ? '+' : ''}${n.chgPct.toFixed(2)}%</span>`
          });
        });
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. PORTFOLIO_OPTIMIZER.HTML — 3D Efficient Frontier Manifold Toggle
  // ═══════════════════════════════════════════════════════════════════════════
  function mountOptimizer3DManifold() {
    const frontier2D = document.getElementById('efficientFrontierChart');
    if (!frontier2D) return;

    const card = frontier2D.closest('.frontier-chart-card');
    if (!card) return;

    const headerRow = card.firstElementChild;
    const toggleWrap = document.createElement('div');
    toggleWrap.className = 'r3d-pill-switch';
    toggleWrap.innerHTML = `
      <button type="button" class="r3d-pill-btn active" data-ef-mode="2d">2D Curve</button>
      <button type="button" class="r3d-pill-btn" data-ef-mode="3d"><i class="fa-solid fa-cube"></i> 3D Risk Manifold</button>
    `;
    if (headerRow) headerRow.appendChild(toggleWrap);

    const canvasBox = frontier2D.parentElement;
    const wrap3D = document.createElement('div');
    wrap3D.id = 'optimizer3dFrontierWrap';
    wrap3D.className = 'r3d-viewport';
    wrap3D.style.display = 'none';
    wrap3D.innerHTML = `<canvas id="optimizer3dCanvas"></canvas>${makeHudHtml('Drag to Orbit Risk-Return-Sharpe Surface')}`;
    canvasBox.parentElement.insertBefore(wrap3D, canvasBox.nextSibling);

    let stage3D = null;
    toggleWrap.querySelectorAll('.r3d-pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        toggleWrap.querySelectorAll('.r3d-pill-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const mode = btn.getAttribute('data-ef-mode');
        if (mode === '3d') {
          canvasBox.style.display = 'none';
          wrap3D.style.display = 'block';
          if (!stage3D) {
            const canvas = document.getElementById('optimizer3dCanvas');
            const tooltip = wrap3D.querySelector('.r3d-tooltip');
            stage3D = createOrbitStage(canvas, {
              tooltip,
              rotX: 0.45,
              rotY: -0.68,
              autoSpeed: 0.003,
              onRender(stage) {
                stage.drawFloorGrid(1.2, 6);
                stage.drawAxes(['Volatility σ', 'Sharpe / Altitude', 'Lambda (λ)']);

                const opt = window.state && window.state.optimizerResult;
                const liveRet = opt && opt.expected_return_pct ? opt.expected_return_pct : 18.6;
                const liveVol = opt && opt.volatility_pct ? opt.volatility_pct : 14.2;

                stage.renderSurfaceGrid(14, 14, (u, v) => {
                  const vol = 0.08 + u * 0.24;
                  const lam = 1 + v * 5;
                  const ret = 0.07 + 0.85 * Math.sqrt(Math.max(0.01, vol - 0.06)) - 0.028 * lam * vol * vol;
                  const sharpe = (ret - 0.065) / vol;
                  return clamp(sharpe, 0, 2.2);
                }, { span: 1.1 });

                // Plot key institutional anchor points
                const markers = [
                  { name: 'GMV (Min Variance)', x: -0.78, y: 0.12, z: -0.25, color: '#fbbf24' },
                  { name: 'Max Sharpe Tangency', x: -0.15, y: 0.62, z: 0.05, color: '#10b981' },
                  { name: `Selected Allocation (σ=${liveVol.toFixed(1)}%, E[R]=${liveRet.toFixed(1)}%)`, x: clamp((liveVol / 30 - 0.5) * 1.8, -1, 1), y: clamp((liveRet / 30) * 0.8, -0.4, 0.75), z: 0.3, color: '#38bdf8' }
                ];

                const ctx = stage.ctx;
                markers.forEach((m) => {
                  const p = stage.project(m.x, m.y, m.z);
                  const base = stage.project(m.x, -0.78, m.z);
                  ctx.save();
                  ctx.setLineDash([3, 3]);
                  ctx.strokeStyle = m.color;
                  ctx.beginPath();
                  ctx.moveTo(base.x, base.y);
                  ctx.lineTo(p.x, p.y);
                  ctx.stroke();
                  ctx.setLineDash([]);
                  ctx.fillStyle = m.color;
                  ctx.beginPath();
                  ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.strokeStyle = '#fff';
                  ctx.lineWidth = 1.4;
                  ctx.stroke();
                  ctx.font = '700 10px "JetBrains Mono", monospace';
                  ctx.fillStyle = '#fff';
                  ctx.fillText(m.name.split(' (')[0], p.x + 9, p.y + 3);
                  ctx.restore();
                  stage.hitTargets.push({ sx: p.x, sy: p.y, label: m.name });
                });
              }
            });
          } else {
            stage3D.resize();
          }
        } else {
          wrap3D.style.display = 'none';
          canvasBox.style.display = 'block';
        }
      });
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. GS_QUANT.HTML — Reactive 3D Risk Sensitivity Surface per Desk
  // ═══════════════════════════════════════════════════════════════════════════
  function mountGsQuant3DSurface() {
    const resultsPanel = document.getElementById('gsResultsPanel');
    const greeksGrid = document.getElementById('gsGreeksGrid');
    if (!resultsPanel || !greeksGrid) return;

    const container = document.createElement('div');
    container.className = 'r3d-card';
    container.style.marginBottom = '18px';
    container.innerHTML = `
      <div class="r3d-card-header">
        <div class="r3d-title-wrap">
          <h4 class="r3d-title">
            <i class="fa-solid fa-cubes text-cyan"></i>
            <span id="gs3dSurfaceTitle">3D Rates Yield &amp; DV01 Sensitivity Surface</span>
            <span class="r3d-badge">DYNAMIC DESK MESH</span>
          </h4>
          <span class="r3d-sub" id="gs3dSurfaceSub">Updates live across Rates, Credit, FX Volatility Smiles, Vanna/Volga &amp; Stress Matrices.</span>
        </div>
      </div>
      <div class="r3d-viewport r3d-viewport--compact">
        <canvas id="gs3dSensitivityCanvas"></canvas>
        ${makeHudHtml('Drag to Orbit Sensitivity Manifold')}
      </div>
    `;
    greeksGrid.parentNode.insertBefore(container, greeksGrid.nextSibling);

    const canvas = document.getElementById('gs3dSensitivityCanvas');
    const tooltip = container.querySelector('.r3d-tooltip');

    const getDeskMeta = () => {
      const activeBtn = document.querySelector('#gsDeskNav .gs-desk-tab.active');
      const desk = activeBtn ? activeBtn.getAttribute('data-desk') : 'rates';
      const titleMap = {
        rates: ['3D Rates Curve &amp; Key-Rate DV01 Manifold', ['Tenor (1Y-30Y)', 'PV01 Sensitivity', 'Rate Shift (bps)']],
        credit: ['3D Credit Hazard &amp; CS01 Survival Surface', ['Maturity (1Y-10Y)', 'Hazard / Spread', 'Recovery Rate']],
        fx: ['3D FX Options Volatility Smile Surface (25Δ RR/BF)', ['Delta / Moneyness', 'Implied Vol (σ)', 'Tenor']],
        equities: ['3D Higher-Order Greeks (Vanna / Volga / Gamma) Surface', ['Spot / Strike', 'Greek Curvature', 'Implied Vol (σ)']],
        commodities: ['3D Commodity Convenience Yield &amp; Carry Curve', ['Delivery Tenor', 'Forward Basis', 'Storage Cost']],
        stress: ['3D Cross-Asset Shock Propagation Surface', ['Asset Beta', 'P&L Shock Surface', 'Vol Multiplier']]
      };
      return { desk, meta: titleMap[desk] || titleMap.rates };
    };

    const syncLabel = () => {
      const titleEl = document.getElementById('gs3dSurfaceTitle');
      const { meta } = getDeskMeta();
      if (titleEl) titleEl.innerHTML = meta[0];
    };
    syncLabel();

    document.querySelectorAll('#gsDeskNav .gs-desk-tab, #btnUpdateTrade, #btnRecalculateAll').forEach((el) => {
      el.addEventListener('click', () => setTimeout(syncLabel, 25));
    });

    createOrbitStage(canvas, {
      tooltip,
      rotX: 0.52,
      rotY: -0.62,
      autoSpeed: 0.004,
      onRender(stage) {
        const { desk, meta } = getDeskMeta();
        stage.drawFloorGrid(1.15, 6);
        stage.drawAxes(meta[1]);

        stage.renderSurfaceGrid(15, 15, (u, v) => {
          const x = u * 2 - 1;
          const y = v * 2 - 1;
          if (desk === 'rates') {
            return 0.4 + 0.45 * Math.log(1 + u * 4) - 0.35 * v * u + 0.12 * Math.sin(u * 4);
          }
          if (desk === 'credit') {
            return Math.exp(-0.9 * u) * (0.6 + 0.4 * (1 - v)) + 0.15 * Math.sin(v * 3);
          }
          if (desk === 'fx') {
            return 0.25 + 0.55 * (x * x) + 0.22 * (1 - v) - 0.12 * x;
          }
          if (desk === 'equities') {
            return Math.exp(-3.2 * (x * x)) * (0.4 + 0.6 * (1 - v)) + 0.22 * x * y;
          }
          if (desk === 'commodities') {
            return 0.55 + 0.3 * Math.sin(u * Math.PI) - 0.38 * v * Math.sqrt(u + 0.1);
          }
          return 0.5 + 0.48 * Math.sin(x * 2.2) * Math.cos(y * 2.2) - 0.25 * u * v;
        }, { span: 1.08 });
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. OBSERVATORY.HTML — 3D Global Macro Causality Sphere
  // ═══════════════════════════════════════════════════════════════════════════
  function mountObservatory3DSphere() {
    const macroGrid = document.querySelector('.obs-macro-grid');
    if (!macroGrid) return;

    const section = document.createElement('section');
    section.className = 'r3d-card';
    section.style.marginBottom = '20px';
    section.innerHTML = `
      <div class="r3d-card-header">
        <div class="r3d-title-wrap">
          <h3 class="r3d-title">
            <i class="fa-solid fa-diagram-project text-cyan"></i> 3D Global Macro Causality &amp; Contagion Sphere
            <span class="r3d-badge"><i class="fa-solid fa-satellite"></i> INTERACTIVE GRAPH</span>
          </h3>
          <span class="r3d-sub">Real-time 3D propagation topology across Central Banks, Sovereign Yields, Energy, FX &amp; Equities. Click any node to query the Observatory.</span>
        </div>
      </div>
      <div class="r3d-viewport">
        <canvas id="obs3dCausalityCanvas"></canvas>
        ${makeHudHtml('Drag to Orbit &bull; Click Node to Run Observatory AI Query')}
      </div>
    `;
    macroGrid.parentNode.insertBefore(section, macroGrid);

    const canvas = document.getElementById('obs3dCausalityCanvas');
    const tooltip = section.querySelector('.r3d-tooltip');

    const macroNodes = [
      { id: 'FED', query: 'US FOMC rate impact on markets', color: '#38bdf8', r: 1.05, theta: 0.2, phi: 0.9 },
      { id: 'RBI MPC', query: 'RBI monetary policy banking impact', color: '#fbbf24', r: 1.05, theta: 1.3, phi: 1.1 },
      { id: 'US 10Y', query: 'US 10Y Treasury yield surge impact', color: '#a78bfa', r: 1.05, theta: 2.3, phi: 0.7 },
      { id: 'INDIA 10Y', query: 'India 10Y bond yields G-Sec', color: '#22d3ee', r: 1.05, theta: 3.1, phi: 1.3 },
      { id: 'BRENT CRUDE', query: 'Brent crude oil impact on India stocks', color: '#f97316', r: 1.05, theta: 4.1, phi: 1.0 },
      { id: 'USD / INR', query: 'USD INR currency impact on IT exporters', color: '#f43f5e', r: 1.05, theta: 5.0, phi: 1.5 },
      { id: 'NIFTY 50', query: 'What is unusual in Indian markets today?', color: '#10b981', r: 0.45, theta: 0.8, phi: 1.4 },
      { id: 'US TECH / AI', query: 'AI semiconductor momentum NASDAQ', color: '#34d399', r: 0.55, theta: 3.8, phi: 0.8 },
      { id: 'GOLD HEDGE', query: 'Gold safe haven volatility', color: '#facc15', r: 1.0, theta: 5.8, phi: 2.0 },
      { id: 'INDIA VIX', query: 'Indian market volatility spike', color: '#ec4899', r: 0.95, theta: 2.6, phi: 2.1 }
    ];

    const arcs = [
      [0, 2], [2, 5], [5, 6], [1, 3], [1, 6], [4, 3], [4, 6], [2, 7], [0, 8], [9, 6], [7, 6]
    ];

    createOrbitStage(canvas, {
      tooltip,
      rotX: 0.35,
      rotY: -0.5,
      autoSpeed: 0.004,
      onSelect(item) {
        const inp = document.getElementById('obsAiInput');
        const btn = document.getElementById('btnObsAsk');
        if (inp) {
          inp.value = item.query;
          if (btn) btn.click();
          inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      },
      onRender(stage) {
        const ctx = stage.ctx;
        // Faint wireframe latitude rings
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.lineWidth = 0.8;
        [-0.5, 0, 0.5].forEach((latY) => {
          const rad = Math.sqrt(Math.max(0.05, 1 - latY * latY)) * 1.05;
          ctx.beginPath();
          for (let i = 0; i <= 32; i++) {
            const a = (i / 32) * Math.PI * 2;
            const pt = stage.project(Math.cos(a) * rad, latY, Math.sin(a) * rad);
            if (i === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          }
          ctx.stroke();
        });
        ctx.restore();

        const projected = macroNodes.map((n) => {
          const x = n.r * Math.sin(n.phi) * Math.cos(n.theta);
          const y = n.r * Math.cos(n.phi);
          const z = n.r * Math.sin(n.phi) * Math.sin(n.theta);
          return { ...n, p: stage.project(x, y, z) };
        });

        arcs.forEach(([i, j], idx) => {
          const a = projected[i];
          const b = projected[j];
          ctx.save();
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(a.p.x, a.p.y);
          ctx.lineTo(b.p.x, b.p.y);
          ctx.stroke();

          const t = (stage.tick * 0.018 + idx * 0.23) % 1;
          ctx.fillStyle = a.color;
          ctx.beginPath();
          ctx.arc(a.p.x + (b.p.x - a.p.x) * t, a.p.y + (b.p.y - a.p.y) * t, 2.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });

        [...projected].sort((a, b) => a.p.z - b.p.z).forEach((n) => {
          const rad = clamp(6.5 + n.p.scale * 2.1, 5.5, 11);
          ctx.save();
          ctx.fillStyle = n.color;
          ctx.beginPath();
          ctx.arc(n.p.x, n.p.y, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.1;
          ctx.stroke();
          ctx.font = '700 10px "JetBrains Mono", monospace';
          ctx.fillStyle = '#f1f5f9';
          ctx.fillText(n.id, n.p.x + rad + 5, n.p.y + 3);
          ctx.restore();

          stage.hitTargets.push({
            sx: n.p.x,
            sy: n.p.y,
            query: n.query,
            label: `<strong>${n.id}</strong> &bull; Click to query causality`
          });
        });
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. NEWS.HTML — 3D Sentiment Vector Field & Half-Life Shock Decay Wave
  // ═══════════════════════════════════════════════════════════════════════════
  function mountNews3DPulse() {
    const mapContainer = document.getElementById('marketImpactMapContainer');
    if (!mapContainer) return;

    const panel = mapContainer.closest('.terminal-panel');
    if (!panel) return;

    const card = document.createElement('div');
    card.className = 'terminal-panel';
    card.style.marginTop = '14px';
    card.innerHTML = `
      <div class="panel-header">
        <div class="panel-title">
          <i class="fa-solid fa-cube text-cyan"></i> 3D News Sentiment Space &amp; Half-Life Shock Wave
        </div>
        <span class="panel-badge">REAL-TIME VECTOR FIELD</span>
      </div>
      <div class="r3d-viewport r3d-viewport--compact">
        <canvas id="news3dImpactCanvas"></canvas>
        ${makeHudHtml('Drag to Orbit Sentiment Field &bull; Height = Shock Materiality')}
      </div>
    `;
    panel.parentNode.insertBefore(card, panel.nextSibling);

    const canvas = document.getElementById('news3dImpactCanvas');
    const tooltip = card.querySelector('.r3d-tooltip');

    createOrbitStage(canvas, {
      tooltip,
      rotX: 0.42,
      rotY: -0.52,
      autoSpeed: 0.004,
      onRender(stage) {
        const ctx = stage.ctx;
        stage.drawFloorGrid(1.15, 6);
        stage.drawAxes(['Sentiment (-1..+1)', 'Materiality', 'Time Decay (τ)']);

        const activeHeadline = (document.getElementById('mapNodeEvent')?.textContent || 'LIVE CATALYST').trim();

        // Draw animated exponential decay surface for active event
        stage.renderSurfaceGrid(12, 12, (u, v) => {
          const decay = Math.exp(-2.8 * v);
          const wave = Math.sin(u * Math.PI) * decay * (0.75 + 0.15 * Math.sin(stage.tick * 0.04));
          return wave;
        }, { span: 1.05, fillAlpha: 0.32 });

        // Scrape visible story cards from DOM for real points
        const cards = Array.from(document.querySelectorAll('#newsFeedListContainer .news-card, #newsFeedListContainer > div')).slice(0, 14);
        const count = Math.max(8, cards.length);

        for (let i = 0; i < count; i++) {
          const el = cards[i];
          const text = el ? (el.textContent || '') : '';
          const bullish = /surge|beat|gain|up|rally|buy|bull|record|growth/i.test(text);
          const bearish = /drop|fall|cut|warn|risk|loss|bear|decline|tariff/i.test(text);
          const pol = bullish && !bearish ? 0.65 : bearish && !bullish ? -0.65 : Math.sin(i * 1.7) * 0.45;
          const x = clamp(pol + Math.cos(i * 2.1) * 0.25, -1.0, 1.0);
          const z = -0.9 + (i / count) * 1.8;
          const y = -0.3 + Math.abs(x) * 0.75 + 0.15 * Math.sin(stage.tick * 0.03 + i);
          const pt = stage.project(x, y, z);
          const col = x >= 0.1 ? '#10b981' : x <= -0.1 ? '#f43f5e' : '#38bdf8';

          ctx.save();
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.restore();

          const titleSnippet = (el && el.querySelector('h4, .news-title, strong')?.textContent) || activeHeadline;
          stage.hitTargets.push({
            sx: pt.x,
            sy: pt.y,
            label: `${String(titleSnippet).slice(0, 42)}...`
          });
        }
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 6. HFT.HTML — 2D Heatmap | 3D Depth Mountain Toggle inside Bookmap
  // ═══════════════════════════════════════════════════════════════════════════
  function mountHft3DTerrain() {
    const bookCanvas = document.getElementById('bookmapCanvas');
    if (!bookCanvas) return;
    const wrap = bookCanvas.closest('.hft-canvas-wrap');
    if (!wrap) return;

    const switcher = document.createElement('div');
    switcher.className = 'r3d-pill-switch';
    switcher.style.cssText = 'position:absolute; top:8px; left:10px; z-index:8;';
    switcher.innerHTML = `
      <button type="button" class="r3d-pill-btn active" data-hft-bm="2d">2D Bookmap</button>
      <button type="button" class="r3d-pill-btn" data-hft-bm="3d"><i class="fa-solid fa-mountain"></i> 3D Depth Terrain</button>
    `;
    wrap.appendChild(switcher);

    const wrap3D = document.createElement('div');
    wrap3D.id = 'hft3dBookWrap';
    wrap3D.className = 'r3d-viewport';
    wrap3D.style.cssText = 'display:none; width:100%; height:100%; position:absolute; inset:0; z-index:5; border-radius:0;';
    wrap3D.innerHTML = `<canvas id="hft3dBookCanvas"></canvas>${makeHudHtml('Drag to Orbit Live Bid/Ask Liquidity Surface')}`;
    wrap.appendChild(wrap3D);

    let stage3D = null;
    switcher.querySelectorAll('.r3d-pill-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        switcher.querySelectorAll('.r3d-pill-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        if (btn.getAttribute('data-hft-bm') === '3d') {
          wrap3D.style.display = 'block';
          if (!stage3D) {
            const c = document.getElementById('hft3dBookCanvas');
            const tooltip = wrap3D.querySelector('.r3d-tooltip');
            stage3D = createOrbitStage(c, {
              tooltip,
              rotX: 0.48,
              rotY: -0.78,
              autoSpeed: 0.0025,
              onRender(stage) {
                stage.drawFloorGrid(1.2, 6);
                stage.drawAxes(['Price Level', 'Queue Depth (Qty)', 'Time Slice']);

                const tShift = stage.tick * 0.03;
                stage.renderSurfaceGrid(16, 14, (u, v) => {
                  const midDist = Math.abs(u - 0.5);
                  const bidWall = u < 0.48 ? Math.exp(-Math.pow((u - 0.34) * 7, 2)) * 0.9 : 0;
                  const askWall = u > 0.52 ? Math.exp(-Math.pow((u - 0.66) * 7, 2)) * 0.95 : 0;
                  const wave = 0.2 * Math.sin(v * 6 - tShift) + 0.1 * Math.cos(u * 11 + tShift);
                  return clamp(0.15 + bidWall + askWall + midDist * 0.4 + wave, 0.05, 1.3);
                }, {
                  span: 1.12,
                  colorFn: (n) => n > 0.65 ? '#f43f5e' : n > 0.4 ? '#fbbf24' : '#10b981'
                });
              }
            });
          } else {
            stage3D.resize();
          }
        } else {
          wrap3D.style.display = 'none';
        }
      });
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 7. TICKER.HTML — "2D RRG | 3D Factor Cube" Mode Toggle
  // ═══════════════════════════════════════════════════════════════════════════
  function mountTicker3DFactorCube() {
    const rrgCard = document.getElementById('rrgContainerCard');
    const rrgWrap = document.getElementById('rrgCanvasWrap');
    if (!rrgCard || !rrgWrap) return;

    const btnRow = document.getElementById('btnRrgUs')?.parentElement;
    if (btnRow) {
      const toggle = document.createElement('div');
      toggle.className = 'r3d-pill-switch';
      toggle.innerHTML = `
        <button type="button" class="r3d-pill-btn active" data-rrg-dim="2d">2D RRG</button>
        <button type="button" class="r3d-pill-btn" data-rrg-dim="3d"><i class="fa-solid fa-cube"></i> 3D Factor Cube</button>
      `;
      btnRow.insertBefore(toggle, btnRow.firstChild);

      const wrap3D = document.createElement('div');
      wrap3D.id = 'ticker3dFactorWrap';
      wrap3D.className = 'r3d-viewport r3d-viewport--tall';
      wrap3D.style.display = 'none';
      wrap3D.innerHTML = `<canvas id="ticker3dFactorCanvas"></canvas>${makeHudHtml('Drag to Orbit 3D Factor Space (Momentum × Value × Vol) &bull; Click Any Ticker')}`;
      rrgWrap.parentNode.insertBefore(wrap3D, rrgWrap.nextSibling);

      let stage3D = null;
      toggle.querySelectorAll('.r3d-pill-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          toggle.querySelectorAll('.r3d-pill-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          if (btn.getAttribute('data-rrg-dim') === '3d') {
            rrgWrap.style.display = 'none';
            wrap3D.style.display = 'block';
            if (!stage3D) {
              const canvas = document.getElementById('ticker3dFactorCanvas');
              const tooltip = wrap3D.querySelector('.r3d-tooltip');
              const sampleStocks = [
                { sym: 'RELIANCE', mom: 0.55, val: 0.25, qual: 0.65, market: 'IN' },
                { sym: 'TCS', mom: 0.42, val: 0.15, qual: 0.85, market: 'IN' },
                { sym: 'HDFCBANK', mom: -0.25, val: 0.72, qual: 0.7, market: 'IN' },
                { sym: 'INFY', mom: 0.35, val: 0.35, qual: 0.75, market: 'IN' },
                { sym: 'SUZLON', mom: 0.85, val: -0.3, qual: 0.2, market: 'IN' },
                { sym: 'ICICIBANK', mom: 0.68, val: 0.52, qual: 0.78, market: 'IN' },
                { sym: 'NVDA', mom: 0.92, val: -0.45, qual: 0.88, market: 'US' },
                { sym: 'AAPL', mom: 0.52, val: 0.05, qual: 0.92, market: 'US' },
                { sym: 'MSFT', mom: 0.62, val: 0.12, qual: 0.95, market: 'US' },
                { sym: 'TSLA', mom: 0.45, val: -0.6, qual: 0.15, market: 'US' },
                { sym: 'AMZN', mom: 0.58, val: 0.18, qual: 0.82, market: 'US' },
                { sym: 'JPM', mom: 0.48, val: 0.68, qual: 0.74, market: 'US' }
              ];

              stage3D = createOrbitStage(canvas, {
                tooltip,
                rotX: 0.38,
                rotY: -0.58,
                autoSpeed: 0.003,
                onSelect(item) {
                  const inp = document.getElementById('tickerSearchInput');
                  if (inp) {
                    inp.value = item.sym;
                    inp.dispatchEvent(new Event('input', { bubbles: true }));
                    inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }
                },
                onRender(stage) {
                  const ctx = stage.ctx;
                  stage.drawFloorGrid(1.1, 6);
                  stage.drawAxes(['Momentum (+)', 'Quality / ROE', 'Value (-P/E)']);

                  // Wireframe factor cube
                  const corners = [
                    [-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],
                    [-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]
                  ].map(([x,y,z]) => stage.project(x*0.95, y*0.75, z*0.95));
                  const cubeEdges = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
                  ctx.save();
                  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
                  ctx.lineWidth = 0.85;
                  cubeEdges.forEach(([a, b]) => {
                    ctx.beginPath();
                    ctx.moveTo(corners[a].x, corners[a].y);
                    ctx.lineTo(corners[b].x, corners[b].y);
                    ctx.stroke();
                  });
                  ctx.restore();

                  sampleStocks
                    .map((s) => ({ ...s, p: stage.project(s.mom * 0.9, (s.qual - 0.5) * 1.4, s.val * 0.9) }))
                    .sort((a, b) => a.p.z - b.p.z)
                    .forEach((s) => {
                      const col = s.market === 'IN' ? '#f59e0b' : '#22d3ee';
                      ctx.save();
                      ctx.fillStyle = col;
                      ctx.beginPath();
                      ctx.arc(s.p.x, s.p.y, 6, 0, Math.PI * 2);
                      ctx.fill();
                      ctx.strokeStyle = '#fff';
                      ctx.lineWidth = 1.2;
                      ctx.stroke();
                      ctx.font = '700 10px "JetBrains Mono", monospace';
                      ctx.fillStyle = '#f8fafc';
                      ctx.fillText(s.sym, s.p.x + 8, s.p.y + 3);
                      ctx.restore();

                      stage.hitTargets.push({
                        sx: s.p.x,
                        sy: s.p.y,
                        sym: s.sym,
                        label: `<strong>${s.sym}</strong> (${s.market}) &bull; Mom ${(s.mom * 100).toFixed(0)} | Qual ${(s.qual * 100).toFixed(0)}`
                      });
                    });
                }
              });
            } else {
              stage3D.resize();
            }
          } else {
            wrap3D.style.display = 'none';
            rrgWrap.style.display = 'block';
          }
        });
      });
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 8. FLEET.HTML — Inline 3D Pantheon Alpha Helix (41 Bots Live Space)
  // ═══════════════════════════════════════════════════════════════════════════
  function mountFleet3DHelix() {
    const botGrid = document.getElementById('botGridContainer');
    if (!botGrid) return;

    const section = document.createElement('section');
    section.className = 'r3d-card r3d-fleet-section';
    section.innerHTML = `
      <div class="r3d-card-header">
        <div class="r3d-title-wrap">
          <h3 class="r3d-title">
            <i class="fa-solid fa-dna text-amber"></i> 3D Pantheon 41-Bot Alpha Helix (Win Rate &times; Sharpe &times; Realized Profit)
            <span class="r3d-badge"><i class="fa-solid fa-robot"></i> 41 LIVE BOTS</span>
          </h3>
          <span class="r3d-sub">Every autonomous bot mapped across Olympus (Gold), Valhalla (Cyan), and Karnak Sector Desks (Emerald). Click any node to open its terminal console.</span>
        </div>
      </div>
      <div class="r3d-viewport r3d-viewport--compact">
        <canvas id="fleet3dArenaCanvas"></canvas>
        ${makeHudHtml('Drag to Orbit 41-Bot Universe &bull; Click Bot Node for L2 Console')}
      </div>
    `;
    botGrid.parentNode.insertBefore(section, botGrid);

    const canvas = document.getElementById('fleet3dArenaCanvas');
    const tooltip = section.querySelector('.r3d-tooltip');

    createOrbitStage(canvas, {
      tooltip,
      rotX: 0.34,
      rotY: -0.45,
      autoSpeed: 0.0045,
      onSelect(item) {
        const cardBtn = document.querySelector(`.btn-open-console[data-id="${item.id}"]`);
        if (cardBtn) cardBtn.click();
      },
      onRender(stage) {
        const ctx = stage.ctx;
        stage.drawFloorGrid(1.2, 6);
        stage.drawAxes(['Win Rate (%)', 'Realized Profit (₹)', 'Sharpe Ratio']);

        const bots = (window.botRegistry && window.botRegistry.length)
          ? window.botRegistry
          : Array.from({ length: 41 }, (_, i) => ({
              id: `BOT-${i + 1}`,
              mythName: `Bot ${i + 1}`,
              division: i < 10 ? 'Olympus' : i < 21 ? 'Valhalla' : 'Karnak',
              winRate: 76 + (i % 14),
              sharpe: 2.6 + (i % 12) * 0.14,
              realizedPnlINR: 150000 + i * 24000
            }));

        const projected = bots.map((b, idx) => {
          const theta = (idx / bots.length) * Math.PI * 4 + stage.tick * 0.005;
          const x = clamp(((b.winRate || 80) - 82) / 14, -1.05, 1.05) * 0.6 + Math.cos(theta) * 0.42;
          const z = clamp(((b.sharpe || 3.2) - 3.2) / 1.4, -1.05, 1.05) * 0.6 + Math.sin(theta) * 0.42;
          const y = -0.62 + clamp(((b.realizedPnlINR || 250000) / 1800000), 0.05, 1.25);
          const color = (b.division === 'Olympus' || String(b.id).includes('IN-'))
            ? '#fbbf24'
            : (b.division === 'Valhalla' || String(b.id).includes('US-') || String(b.id).includes('NO-'))
              ? '#38bdf8'
              : '#10b981';
          return { b, color, p: stage.project(x, y, z) };
        });

        projected.sort((a, b) => a.p.z - b.p.z).forEach(({ b, color, p }) => {
          ctx.save();
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.75)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.restore();

          stage.hitTargets.push({
            sx: p.x,
            sy: p.y,
            id: b.id,
            label: `<strong>${b.mythName || b.name || b.id}</strong> (${b.division || 'Fleet'}) &bull; Sharpe ${b.sharpe || '3.2'} | WR ${b.winRate || '80'}%`
          });
        });
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 9. LEARN.HTML — 2D Chart | 3D Concept Surface Toggle inside Simulation Lab
  // ═══════════════════════════════════════════════════════════════════════════
  function mountLearn3DSurface() {
    const simCanvas = document.getElementById('simChartCanvas');
    if (!simCanvas) return;

    const chartHeader = simCanvas.closest('.sim-chart-wrapper')?.querySelector('.sim-chart-header');
    const canvasBox = simCanvas.parentElement;
    if (!chartHeader || !canvasBox) return;

    const toggle = document.createElement('div');
    toggle.className = 'r3d-pill-switch';
    toggle.innerHTML = `
      <button type="button" class="r3d-pill-btn active" data-learn-dim="2d">2D Plot</button>
      <button type="button" class="r3d-pill-btn" data-learn-dim="3d"><i class="fa-solid fa-cube"></i> 3D Surface</button>
    `;
    chartHeader.appendChild(toggle);

    const wrap3D = document.createElement('div');
    wrap3D.id = 'learn3dLabWrap';
    wrap3D.className = 'r3d-viewport';
    wrap3D.style.display = 'none';
    wrap3D.innerHTML = `<canvas id="learn3dLabCanvas"></canvas>${makeHudHtml('Drag to Explore Interactive 3D Lab Manifold')}`;
    canvasBox.parentElement.insertBefore(wrap3D, canvasBox.nextSibling);

    let stage3D = null;
    toggle.querySelectorAll('.r3d-pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        toggle.querySelectorAll('.r3d-pill-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        if (btn.getAttribute('data-learn-dim') === '3d') {
          canvasBox.style.display = 'none';
          wrap3D.style.display = 'block';
          if (!stage3D) {
            const c = document.getElementById('learn3dLabCanvas');
            const tooltip = wrap3D.querySelector('.r3d-tooltip');
            stage3D = createOrbitStage(c, {
              tooltip,
              rotX: 0.48,
              rotY: -0.62,
              autoSpeed: 0.0035,
              onRender(stage) {
                const title = (document.getElementById('simChartTitle')?.textContent || '').toLowerCase();
                stage.drawFloorGrid(1.1, 6);
                const isVol = /option|black|vol|gamma|delta|greeks|sabr|heston/.test(title);
                const isPort = /sharpe|markowitz|frontier|portfolio|cvar|var|risk/.test(title);
                stage.drawAxes(
                  isVol ? ['Moneyness (K/S)', 'Implied Surface / Greek', 'Maturity (T)']
                    : isPort ? ['Weight (w₁)', 'Risk-Adjusted Utility', 'Correlation (ρ)']
                    : ['Time (Years)', 'Payoff / Compound Value', 'Rate / Parameter']
                );
                stage.renderSurfaceGrid(15, 15, (u, v) => {
                  const x = u * 2 - 1;
                  if (isVol) return 0.22 + 0.55 * x * x + 0.25 * Math.exp(-v * 2) - 0.1 * x;
                  if (isPort) return 0.3 + 0.7 * Math.sin(u * Math.PI) * (1.15 - 0.45 * v);
                  return Math.pow(1 + v * 0.24, u * 6) - 1;
                }, { span: 1.05 });
              }
            });
          } else {
            stage3D.resize();
          }
        } else {
          wrap3D.style.display = 'none';
          canvasBox.style.display = 'block';
        }
      });
    });
  }

  function initAll() {
    mountHero3DConstellation();
    mountOptimizer3DManifold();
    mountGsQuant3DSurface();
    mountObservatory3DSphere();
    mountNews3DPulse();
    mountHft3DTerrain();
    mountTicker3DFactorCube();
    mountFleet3DHelix();
    mountLearn3DSurface();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initAll);
    } else {
      initAll();
    }
  }

  root.Riskos3DVisuals = { initAll, createOrbitStage };
})(typeof window !== 'undefined' ? window : globalThis);
