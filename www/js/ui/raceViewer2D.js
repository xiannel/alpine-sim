/**
 * alpine-sim — Step 2.4: Downward 2D Canvas Race Debug Viewer
 *
 * Renders a portrait-friendly, high-DPI downward-scrolling view of a Step 1
 * simulateRun() trace:
 *   - Start/uphill at TOP, finish/downhill at BOTTOM
 *   - Skier anchored at ~30% viewport height with ~70% downward look-ahead
 *   - Curvilinear (s, d) piste geometry, off-camber cues, snow zones, jumps, ruts
 *   - Red/blue FIS gates, carving-vs-skidding trail, airborne badge
 *   - Optional Ghost Comparison skier + live interpolated time delta
 *   - Side vertical elevation/progress strip
 */

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function surfaceFillColor(surfaceName = '') {
  const s = String(surfaceName).toLowerCase();
  if (s.includes('ice') || s.includes('icy')) return 'rgba(130, 195, 255, 0.24)';
  if (s.includes('slush') || s.includes('soft') || s.includes('spring') || s.includes('wet')) {
    return 'rgba(245, 190, 110, 0.22)';
  }
  if (s.includes('fresh') || s.includes('powder')) return 'rgba(255, 255, 255, 0.28)';
  return 'rgba(226, 238, 252, 0.10)';
}

function skidTrailColor(skidRatio = 0, airborne = false) {
  if (airborne) return 'rgba(167, 139, 250, 0.92)'; // violet airborne arc
  const r = clamp(skidRatio, 0, 1);
  if (r < 0.22) return '#38bdf8'; // crisp carving cyan
  if (r < 0.48) return '#34d399'; // controlled edge emerald
  if (r < 0.72) return '#fbbf24'; // moderate drift amber
  return '#f87171'; // heavy skid / washout red
}

export class RaceViewer2D {
  constructor(canvas, { onFrame = null } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onFrame = onFrame;

    this.terrain = null;
    this.courseMeta = null;
    this.coursePlan = null;
    this.primary = null; // { simResult, label, color, bibNumber, rutMultiplier }
    this.ghost = null;   // { simResult, label, color }

    this.playing = false;
    this.speedMult = 1.0;
    this.simTime = 0;
    this.maxTime = 1;
    this.rafId = null;
    this.lastWallMs = 0;

    this.elevationSamples = [];
    this.minElev = 0;
    this.maxElev = 1000;
    this.totalLengthS = 1000;

    this._resizeObserver = null;
    this._bindResize();
  }

  _bindResize() {
    const syncSize = () => {
      const rect = this.canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const w = Math.max(260, Math.round(rect.width));
      const h = Math.max(320, Math.round(rect.height));
      if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
        this.canvas.width = Math.round(w * dpr);
        this.canvas.height = Math.round(h * dpr);
      }
      this.viewW = w;
      this.viewH = h;
      this.dpr = dpr;
      this.render();
    };
    syncSize();
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(syncSize);
      this._resizeObserver.observe(this.canvas);
    }
    window.addEventListener('resize', syncSize);
  }

  setRaceData({
    terrain,
    courseMeta,
    coursePlan,
    primaryResult,
    primaryLabel = 'Primary',
    primaryBib = 1,
    rutMultiplier = 1.0,
    ghostResult = null,
    ghostLabel = 'Ghost',
  }) {
    this.pause();
    this.terrain = terrain;
    this.courseMeta = courseMeta || terrain?.course || {};
    this.coursePlan = coursePlan;
    this.primary = {
      simResult: primaryResult,
      trace: primaryResult?.trace || [],
      label: primaryLabel,
      bibNumber: primaryBib,
      rutMultiplier,
    };
    this.ghost = ghostResult
      ? {
          simResult: ghostResult,
          trace: ghostResult?.trace || [],
          label: ghostLabel,
        }
      : null;

    const pEnd = this.primary.trace.length
      ? this.primary.trace[this.primary.trace.length - 1].t
      : primaryResult?.timeSec || 1;
    const gEnd = this.ghost?.trace?.length
      ? this.ghost.trace[this.ghost.trace.length - 1].t
      : 0;
    this.maxTime = Math.max(0.5, pEnd, gEnd);
    this.simTime = 0;

    this.totalLengthS = Math.max(
      100,
      coursePlan?.finishS ||
        this.courseMeta?.waypoints?.[this.courseMeta.waypoints.length - 1]?.s ||
        this.primary.trace[this.primary.trace.length - 1]?.s ||
        1000
    );

    this._precomputeElevationProfile();
    this.render();
    this._emitFrame();
  }

  _sampleTerrainSafe(s, d = 0) {
    if (!this.terrain || typeof this.terrain.sample !== 'function') {
      return { widthLeftM: 22, widthRightM: 22, camberDeg: 0, elevationM: 1000 - s * 0.25, surface: 'hard_packed' };
    }
    const clampedS = clamp(s, 0, this.totalLengthS);
    const raw = this.terrain.sample(clampedS, d) || {};
    return {
      widthLeftM: raw.widthLeftM ?? raw.widthLeft ?? 22,
      widthRightM: raw.widthRightM ?? raw.widthRight ?? 22,
      camberDeg: raw.camberDeg ?? raw.camber ?? 0,
      elevationM: raw.elevationM ?? raw.z ?? 1000,
      surface: raw.surface ?? raw.snowSurface ?? this.courseMeta?.defaultSurface ?? 'hard_packed',
      slopeDeg: raw.slopeDeg ?? 18,
    };
  }

  _precomputeElevationProfile() {
    const N = 80;
    const samples = [];
    let minE = Infinity;
    let maxE = -Infinity;
    for (let i = 0; i <= N; i += 1) {
      const s = (i / N) * this.totalLengthS;
      const smp = this._sampleTerrainSafe(s, 0);
      samples.push({ s, elev: smp.elevationM });
      if (smp.elevationM < minE) minE = smp.elevationM;
      if (smp.elevationM > maxE) maxE = smp.elevationM;
    }
    this.elevationSamples = samples;
    this.minElev = Number.isFinite(minE) ? minE : 0;
    this.maxElev = Number.isFinite(maxE) && maxE > minE ? maxE : this.minElev + 100;
  }

  _sampleTraceAtTime(trace, t) {
    if (!trace || trace.length === 0) return null;
    if (t <= trace[0].t) return { ...trace[0], finished: false };
    const last = trace[trace.length - 1];
    if (t >= last.t) return { ...last, finished: true };

    // Binary search for bracketing frames
    let lo = 0;
    let hi = trace.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (trace[mid].t <= t) lo = mid;
      else hi = mid;
    }
    const a = trace[lo];
    const b = trace[hi];
    const span = Math.max(1e-6, b.t - a.t);
    const u = clamp((t - a.t) / span, 0, 1);

    return {
      t,
      s: lerp(a.s, b.s, u),
      d: lerp(a.d, b.d, u),
      speedMs: lerp(a.speedMs ?? 0, b.speedMs ?? 0, u),
      airborne: Boolean(a.airborne || b.airborne),
      skidRatio: lerp(a.skidRatio ?? 0, b.skidRatio ?? 0, u),
      gLoad: lerp(a.gLoad ?? 1, b.gLoad ?? 1, u),
      stability: lerp(a.stability ?? 1, b.stability ?? 1, u),
      finished: false,
    };
  }

  _interpolateGhostTimeAtS(sTarget) {
    const tr = this.ghost?.trace;
    if (!tr || tr.length < 2) return null;
    if (sTarget < tr[0].s) return tr[0].t;
    const last = tr[tr.length - 1];
    if (sTarget > last.s) return null;
    let lo = 0;
    let hi = tr.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (tr[mid].s <= sTarget) lo = mid;
      else hi = mid;
    }
    const a = tr[lo];
    const b = tr[hi];
    const ds = Math.max(1e-6, b.s - a.s);
    const u = clamp((sTarget - a.s) / ds, 0, 1);
    return lerp(a.t, b.t, u);
  }

  play() {
    if (!this.primary || !this.primary.trace.length) return;
    if (this.simTime >= this.maxTime - 0.02) this.simTime = 0;
    this.playing = true;
    this.lastWallMs = performance.now();
    const tick = (now) => {
      if (!this.playing) return;
      const dt = Math.min(0.08, Math.max(0, (now - this.lastWallMs) / 1000));
      this.lastWallMs = now;
      this.simTime = Math.min(this.maxTime, this.simTime + dt * this.speedMult);
      this.render();
      this._emitFrame();
      if (this.simTime >= this.maxTime) {
        this.playing = false;
        this._emitFrame();
        return;
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  pause() {
    this.playing = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this._emitFrame();
  }

  togglePlay() {
    if (this.playing) this.pause();
    else this.play();
  }

  replay() {
    this.simTime = 0;
    this.play();
  }

  setSpeed(mult) {
    this.speedMult = mult;
  }

  seekFraction(frac) {
    this.simTime = clamp(frac, 0, 1) * this.maxTime;
    this.render();
    this._emitFrame();
  }

  _emitFrame() {
    if (!this.onFrame || !this.primary) return;
    const pState = this._sampleTraceAtTime(this.primary.trace, this.simTime);
    const gState = this.ghost ? this._sampleTraceAtTime(this.ghost.trace, this.simTime) : null;
    let deltaSec = null;
    if (pState && this.ghost) {
      const ghostTAtS = this._interpolateGhostTimeAtS(pState.s);
      if (ghostTAtS !== null) {
        deltaSec = pState.t - ghostTAtS; // negative = primary is ahead (faster!)
      }
    }
    this.onFrame({
      playing: this.playing,
      simTime: this.simTime,
      maxTime: this.maxTime,
      progressFrac: this.maxTime > 0 ? this.simTime / this.maxTime : 0,
      primaryState: pState,
      ghostState: gState,
      ghostDeltaSec: deltaSec,
      primaryFinished: Boolean(pState?.finished),
    });
  }

  render() {
    const ctx = this.ctx;
    if (!ctx) return;
    const W = this.viewW || 360;
    const H = this.viewH || 520;
    ctx.save();
    ctx.scale(this.dpr || 1, this.dpr || 1);

    // Background alpine dusk slate
    ctx.fillStyle = '#09111f';
    ctx.fillRect(0, 0, W, H);

    if (!this.primary || !this.primary.trace.length) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Select a course & tap Simulate Run', W * 0.5, H * 0.5);
      ctx.restore();
      return;
    }

    const pState = this._sampleTraceAtTime(this.primary.trace, this.simTime);
    const gState = this.ghost ? this._sampleTraceAtTime(this.ghost.trace, this.simTime) : null;

    // Reserve right 34px for the slim vertical elevation/progress strip
    const elevStripW = 34;
    const trackW = W - elevStripW;
    const centerX = trackW * 0.5;

    // Dynamic zoom by discipline: SL zoomed tight (5.6 px/m), DH wider look-ahead (2.1 px/m)
    const disc = this.coursePlan?.discipline || 'GS';
    const pxPerMeterS = disc === 'SL' ? 5.6 : disc === 'GS' ? 3.5 : disc === 'SG' ? 2.5 : 2.1;
    const pxPerMeterD = clamp((trackW - 28) / 56, 4.2, 8.2);

    // Anchor skier at ~30% from TOP so ~70% of canvas shows upcoming downhill terrain & gates
    const anchorY = H * 0.30;
    const camS = pState.s;

    const sToY = (s) => anchorY + (s - camS) * pxPerMeterS;
    const dToX = (d) => centerX + d * pxPerMeterD;

    const visMinS = Math.max(0, camS - (anchorY / pxPerMeterS) - 20);
    const visMaxS = Math.min(this.totalLengthS + 30, camS + ((H - anchorY) / pxPerMeterS) + 25);

    // --- 1. Draw Piste Corridor & Off-Piste Trees/Nets ---
    const stepM = disc === 'SL' ? 4 : 8;
    const leftPts = [];
    const rightPts = [];
    const sliceSamples = [];

    for (let s = Math.floor(visMinS / stepM) * stepM; s <= visMaxS; s += stepM) {
      const smp = this._sampleTerrainSafe(s, 0);
      const y = sToY(s);
      const lx = dToX(-smp.widthLeftM);
      const rx = dToX(smp.widthRightM);
      leftPts.push({ x: lx, y, s, smp });
      rightPts.push({ x: rx, y, s, smp });
      sliceSamples.push({ s, y, lx, rx, smp });
    }

    // Snow corridor polygon
    if (leftPts.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(leftPts[0].x, leftPts[0].y);
      for (let i = 1; i < leftPts.length; i += 1) ctx.lineTo(leftPts[i].x, leftPts[i].y);
      for (let i = rightPts.length - 1; i >= 0; i -= 1) ctx.lineTo(rightPts[i].x, rightPts[i].y);
      ctx.closePath();
      const snowGrad = ctx.createLinearGradient(0, 0, trackW, 0);
      snowGrad.addColorStop(0, '#cbd5e1');
      snowGrad.addColorStop(0.5, '#f1f5f9');
      snowGrad.addColorStop(1, '#cbd5e1');
      ctx.fillStyle = snowGrad;
      ctx.fill();

      // Surface patches (injected ice blue tint / soft spring amber tint) + off-camber arrows
      for (let i = 0; i < sliceSamples.length - 1; i += 1) {
        const a = sliceSamples[i];
        const b = sliceSamples[i + 1];
        ctx.beginPath();
        ctx.moveTo(a.lx, a.y);
        ctx.lineTo(a.rx, a.y);
        ctx.lineTo(b.rx, b.y);
        ctx.lineTo(b.lx, b.y);
        ctx.closePath();
        ctx.fillStyle = surfaceFillColor(a.smp.surface);
        ctx.fill();

        // Subtle rut shading along the racing corridor when bibNumber is late
        const rutIntensity = clamp(((this.primary.bibNumber - 1) / 55) * (this.primary.rutMultiplier || 1), 0, 1.2);
        if (rutIntensity > 0.12 && i % 2 === 0) {
          ctx.strokeStyle = `rgba(71, 85, 105, ${0.06 + rutIntensity * 0.14})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(centerX - 18, a.y);
          ctx.lineTo(centerX - 14, b.y);
          ctx.moveTo(centerX + 14, a.y);
          ctx.lineTo(centerX + 18, b.y);
          ctx.stroke();
        }

        // Off-camber slope cues (if camberDeg >= 4 deg)
        if (Math.abs(a.smp.camberDeg) >= 4 && i % 3 === 0) {
          const dir = Math.sign(a.smp.camberDeg);
          const midY = (a.y + b.y) * 0.5;
          ctx.strokeStyle = 'rgba(100, 116, 139, 0.35)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(centerX - dir * 12, midY);
          ctx.lineTo(centerX + dir * 12, midY);
          ctx.lineTo(centerX + dir * 7, midY - 3);
          ctx.stroke();
        }
      }

      // Blue B-net safety fence borders along left/right piste edge
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 4]);
      ctx.beginPath();
      leftPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.beginPath();
      rightPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // --- 2. Distance Markers & Terrain Features (Jumps, Rollers, Compressions) ---
    const firstMark = Math.ceil(visMinS / 100) * 100;
    ctx.font = '600 10px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(51, 65, 85, 0.6)';
    ctx.textAlign = 'left';
    for (let ms = firstMark; ms <= visMaxS; ms += 100) {
      const y = sToY(ms);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(14, y);
      ctx.lineTo(trackW - 14, y);
      ctx.stroke();
      ctx.fillText(`${ms}m`, 16, y - 3);
    }

    const features = this.courseMeta?.features || [];
    for (const feat of features) {
      const sStart = (feat.centerS ?? 0) - (feat.lengthM ?? 20) * 0.5;
      const sEnd = (feat.centerS ?? 0) + (feat.lengthM ?? 20) * 0.5;
      if (sEnd < visMinS || sStart > visMaxS) continue;
      const yTop = sToY(sStart);
      const yBot = sToY(sEnd);
      const smp = this._sampleTerrainSafe(feat.centerS ?? 0, 0);
      const lx = dToX(-smp.widthLeftM + 2);
      const rx = dToX(smp.widthRightM - 2);

      const isJump = feat.type === 'jump';
      ctx.fillStyle = isJump
        ? 'rgba(139, 92, 246, 0.22)'
        : feat.type === 'compression'
          ? 'rgba(249, 115, 22, 0.18)'
          : 'rgba(14, 165, 233, 0.16)';
      ctx.fillRect(lx, yTop, rx - lx, Math.max(8, yBot - yTop));

      ctx.strokeStyle = isJump ? '#7c3aed' : feat.type === 'compression' ? '#ea580c' : '#0284c7';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lx, yBot);
      ctx.lineTo(rx, yBot);
      ctx.stroke();

      ctx.fillStyle = isJump ? '#5b21b6' : '#0f172a';
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        `${isJump ? '▲ JUMP: ' : feat.type === 'compression' ? '▼ COMP: ' : '≈ '}${feat.name || feat.type}`,
        centerX,
        yTop + 12
      );
    }

    // Start & Finish banners
    const startS = this.coursePlan?.startS ?? 0;
    const finishS = this.coursePlan?.finishS ?? this.totalLengthS;
    if (startS >= visMinS && startS <= visMaxS) {
      const y = sToY(startS);
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(dToX(-14), y);
      ctx.lineTo(dToX(14), y);
      ctx.stroke();
      ctx.fillStyle = '#065f46';
      ctx.font = '800 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('START HOUSE', centerX, y - 6);
    }
    if (finishS >= visMinS && finishS <= visMaxS) {
      const y = sToY(finishS);
      // Checkered finish strip
      const cols = 12;
      const bw = 240 / cols;
      for (let c = 0; c < cols; c += 1) {
        ctx.fillStyle = c % 2 === 0 ? '#0f172a' : '#f8fafc';
        ctx.fillRect(centerX - 120 + c * bw, y - 4, bw, 8);
      }
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('FINISH LINE', centerX, y + 18);
    }

    // --- 3. Draw FIS Red / Blue Gates ---
    const gates = this.coursePlan?.gates || [];
    const defaultGateWidth = disc === 'DH' ? 8 : disc === 'SG' ? 6.5 : disc === 'GS' ? 5.5 : 4.2;

    for (let idx = 0; idx < gates.length; idx += 1) {
      const g = gates[idx];
      if (g.s < visMinS || g.s > visMaxS) continue;

      const y = sToY(g.s);
      const innerD = g.d ?? g.innerD ?? g.centerD ?? 0;
      const gw = g.widthM ?? g.gateWidthM ?? defaultGateWidth;
      const isRed = g.color ? String(g.color).toLowerCase() === 'red' : idx % 2 === 0;
      const turnDir = g.turnDir ?? (innerD >= 0 ? -1 : 1);
      // Outer pole placed laterally outward from turning pole
      const outerD = g.outerD != null ? g.outerD : innerD + (turnDir >= 0 ? -gw : gw);

      const ix = dToX(innerD);
      const ox = dToX(outerD);
      const gateColor = isRed ? '#dc2626' : '#2563eb';
      const passed = g.s < camS - 1.5;

      // Subtle gate line connecting inner & outer poles
      ctx.strokeStyle = isRed ? 'rgba(220, 38, 38, 0.28)' : 'rgba(37, 99, 235, 0.28)';
      ctx.lineWidth = passed ? 1.2 : 2.2;
      ctx.beginPath();
      ctx.moveTo(ix, y);
      ctx.lineTo(ox, y);
      ctx.stroke();

      // Turning pole (bold) & outside pole (smaller)
      ctx.fillStyle = gateColor;
      ctx.beginPath();
      ctx.arc(ix, y, disc === 'SL' ? 4.4 : 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Flag panel for DH / SG / GS
      if (disc !== 'SL') {
        ctx.fillStyle = gateColor;
        ctx.fillRect(ix + (ox > ix ? 4 : -13), y - 3.5, 9, 7);
      }

      ctx.fillStyle = gateColor;
      ctx.beginPath();
      ctx.arc(ox, y, 3.0, 0, Math.PI * 2);
      ctx.fill();

      // Gate number label near turning pole
      if (idx % (disc === 'SL' ? 3 : 2) === 0) {
        ctx.fillStyle = passed ? 'rgba(100,116,139,0.55)' : '#1e293b';
        ctx.font = '700 9px ui-monospace, monospace';
        ctx.textAlign = ix < centerX ? 'right' : 'left';
        ctx.fillText(`G${idx + 1}`, ix + (ix < centerX ? -8 : 8), y + 3);
      }
    }

    // --- 4. Ghost Trail & Ghost Skier Marker ---
    if (this.ghost && gState) {
      const gTrace = this.ghost.trace;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.65)';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < gTrace.length; i += 1) {
        const pt = gTrace[i];
        if (pt.t > this.simTime) break;
        if (pt.s < visMinS - 30 || pt.s > visMaxS + 30) continue;
        const x = dToX(pt.d);
        const y = sToY(pt.s);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw ghost skier if inside viewport
      const gy = sToY(gState.s);
      if (gy >= -18 && gy <= H + 18) {
        const gx = dToX(gState.d);
        ctx.fillStyle = 'rgba(100, 116, 139, 0.85)';
        ctx.beginPath();
        ctx.arc(gx, gy, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        ctx.fillStyle = '#334155';
        ctx.font = '700 9px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('GHOST', gx, gy - 10);
      }
    }

    // --- 5. Primary Carving-vs-Skidding Ribbon Trail ---
    const pTrace = this.primary.trace;
    for (let i = 1; i < pTrace.length; i += 1) {
      const prev = pTrace[i - 1];
      const curr = pTrace[i];
      if (curr.t > this.simTime) break;
      if (curr.s < visMinS - 20 || prev.s > visMaxS + 20) continue;

      ctx.strokeStyle = skidTrailColor(curr.skidRatio, curr.airborne);
      ctx.lineWidth = curr.airborne ? 2.2 : 3.4;
      ctx.beginPath();
      ctx.moveTo(dToX(prev.d), sToY(prev.s));
      ctx.lineTo(dToX(curr.d), sToY(curr.s));
      ctx.stroke();
    }

    // --- 6. Primary Skier Icon (with Airborne Shadow & Badge) ---
    const px = dToX(pState.d);
    const py = sToY(pState.s);

    if (pState.airborne) {
      // Ground shadow offset
      ctx.fillStyle = 'rgba(15, 23, 42, 0.30)';
      ctx.beginPath();
      ctx.ellipse(px + 6, py + 9, 9, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Skis orientation indicator (pointing downward)
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(px - 3, py - 9);
    ctx.lineTo(px - 3, py + 10);
    ctx.moveTo(px + 3, py - 9);
    ctx.lineTo(px + 3, py + 10);
    ctx.stroke();

    // Skier helmet dot
    const isDnfStop = this.primary.simResult?.status === 'DNF' && pState.finished;
    ctx.fillStyle = isDnfStop ? '#ef4444' : pState.airborne ? '#8b5cf6' : '#0284c7';
    ctx.beginPath();
    ctx.arc(px, py, pState.airborne ? 9.5 : 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Floating status badge above skier
    if (pState.airborne) {
      ctx.fillStyle = '#7c3aed';
      ctx.fillRect(px - 34, py - 28, 68, 16);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('AIRBORNE', px, py - 17);
    } else if (isDnfStop) {
      const reason = this.primary.simResult?.dnf?.reason || 'DNF';
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(px - 42, py - 28, 84, 16);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`DNF: ${reason.slice(0, 10)}`, px, py - 17);
    }

    // --- 7. Top-Left Mini Legend Overlay (Carve / Skid / Air) ---
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(8, 8, 152, 22);
    ctx.font = '700 9px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('●Carve', 14, 22);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('●Drift', 58, 22);
    ctx.fillStyle = '#f87171';
    ctx.fillText('●Skid', 98, 22);
    ctx.fillStyle = '#a78bfa';
    ctx.fillText('●Air', 132, 22);

    // --- 8. Slim Vertical Elevation & Progress Strip (Right Edge) ---
    const stripX = trackW;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(stripX, 0, elevStripW, H);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(stripX, 0);
    ctx.lineTo(stripX, H);
    ctx.stroke();

    const padY = 18;
    const stripH = H - padY * 2;
    const sToStripY = (s) => padY + clamp(s / this.totalLengthS, 0, 1) * stripH;

    // Elevation profile silhouette inside strip
    if (this.elevationSamples.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(stripX + 4, padY);
      for (const pt of this.elevationSamples) {
        const y = sToStripY(pt.s);
        const normE = (pt.elev - this.minElev) / Math.max(1, this.maxElev - this.minElev);
        const x = stripX + 6 + normE * (elevStripW - 12);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(stripX + 4, padY + stripH);
      ctx.closePath();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Jump ticks on elevation strip
    for (const feat of features) {
      if (feat.type !== 'jump') continue;
      const y = sToStripY(feat.centerS ?? 0);
      ctx.fillStyle = '#a78bfa';
      ctx.fillRect(stripX + 2, y - 1, elevStripW - 4, 2);
    }

    // Ghost progress dot on strip
    if (gState) {
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(stripX + elevStripW * 0.5, sToStripY(gState.s), 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Primary progress dot on strip
    ctx.fillStyle = isDnfStop ? '#ef4444' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(stripX + elevStripW * 0.5, sToStripY(pState.s), 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Start / Finish labels on strip
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 8px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('TOP', stripX + elevStripW * 0.5, 11);
    ctx.fillText('FIN', stripX + elevStripW * 0.5, H - 5);

    ctx.restore();
  }
}
