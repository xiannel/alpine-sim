/**
 * Authentic FIS / Swiss Timing 2D Live Course SVG Renderer.
 * Pure geometric SVG (zero emojis/unicode symbols).
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function sampleWorld(terrain, s, d = 0) {
  if (terrain && typeof terrain.trackToWorld === 'function') {
    const p = terrain.trackToWorld(s, d);
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      return { x: p.x, y: p.y, z: Number.isFinite(p.z) ? p.z : 1500 - s * 0.25 };
    }
  }
  if (terrain && typeof terrain.sample === 'function') {
    const p = terrain.sample(s, 0);
    if (p) return { x: (p.x ?? 0) + d, y: p.y ?? s, z: p.z ?? 1500 - s * 0.25 };
  }
  return { x: d, y: s, z: 1500 - s * 0.25 };
}

function sampleWidth(terrain, s) {
  if (terrain && typeof terrain.sample === 'function') {
    const p = terrain.sample(s, 0);
    if (p) {
      return {
        left: Number.isFinite(p.widthLeftM) ? p.widthLeftM : 16,
        right: Number.isFinite(p.widthRightM) ? p.widthRightM : 16,
      };
    }
  }
  return { left: 16, right: 16 };
}

export class FisCourseSvg {
  constructor(hostEl) {
    this.hostEl = hostEl;
    this.vbW = 640;
    this.vbH = 340;
    this.proj = null;
    this.svg = null;
    this.trailLayer = null;
    this.ghostDot = null;
    this.skierHalo = null;
    this.skierDot = null;
    this.dnfMark = null;
    this.lastTrailCount = 0;
  }

  setCourse({ terrain, coursePlan, discipline = 'GS', splits = [] }) {
    this.hostEl.innerHTML = '';
    const finishS = Math.max(
      120,
      coursePlan?.finishS ?? terrain?.course?.lengthM ?? terrain?.totalLengthM ?? 1200
    );

    const N = 90;
    const centerRaw = [];
    const leftRaw = [];
    const rightRaw = [];

    for (let i = 0; i <= N; i++) {
      const s = (i / N) * finishS;
      const w = sampleWidth(terrain, s);
      const c = sampleWorld(terrain, s, 0);
      const l = sampleWorld(terrain, s, -w.left);
      const r = sampleWorld(terrain, s, w.right);
      centerRaw.push({ s, ...c });
      leftRaw.push(l);
      rightRaw.push(r);
    }

    const pStart = centerRaw[0];
    const pEnd = centerRaw[centerRaw.length - 1];
    const dxCourse = pEnd.x - pStart.x;
    const dyCourse = pEnd.y - pStart.y;
    const courseAngle = Math.atan2(dyCourse, dxCourse);
    const desiredAngle = 0.44;
    const rot = desiredAngle - courseAngle;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);

    const rotPt = (x, y) => ({
      rx: (x - pStart.x) * cosR - (y - pStart.y) * sinR,
      ry: (x - pStart.x) * sinR + (y - pStart.y) * cosR,
    });

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const checkBox = (p) => {
      const r = rotPt(p.x, p.y);
      if (r.rx < minX) minX = r.rx;
      if (r.rx > maxX) maxX = r.rx;
      if (r.ry < minY) minY = r.ry;
      if (r.ry > maxY) maxY = r.ry;
    };
    centerRaw.forEach(checkBox);
    leftRaw.forEach(checkBox);
    rightRaw.forEach(checkBox);

    const spanX = Math.max(25, maxX - minX);
    const spanY = Math.max(25, maxY - minY);
    const padL = 62, padR = 54, padT = 38, padB = 56;
    const usableW = this.vbW - padL - padR;
    const usableH = this.vbH - padT - padB;

    const sx = usableW / spanX;
    const sy = usableH / spanY;
    const scaleX = Math.min(sx, sy * 1.45);
    const scaleY = Math.min(sy, sx * 2.1);

    const drawW = spanX * scaleX;
    const drawH = spanY * scaleY;
    const offX = padL + (usableW - drawW) * 0.5;
    const offY = padT + (usableH - drawH) * 0.5;

    this.proj = (x, y) => {
      const r = rotPt(x, y);
      return {
        px: offX + (r.rx - minX) * scaleX,
        py: offY + (r.ry - minY) * scaleY,
      };
    };

    const svg = el('svg', {
      viewBox: `0 0 ${this.vbW} ${this.vbH}`,
      width: '100%',
      height: '100%',
      preserveAspectRatio: 'xMidYMid meet',
    });

    const topoG = el('g', { opacity: '0.16' });
    for (let k = 0; k < 5; k++) {
      const yBase = 48 + k * 64;
      topoG.appendChild(el('path', {
        d: `M 0,${yBase} Q 180,${yBase - 24} 360,${yBase + 14} T ${this.vbW},${yBase - 10}`,
        fill: 'none',
        stroke: '#64748B',
        'stroke-width': '1',
      }));
    }
    svg.appendChild(topoG);

    const leftPts = leftRaw.map((p) => this.proj(p.x, p.y));
    const rightPts = rightRaw.map((p) => this.proj(p.x, p.y));
    const polyPts = [
      ...leftPts.map((p) => `${p.px.toFixed(1)},${p.py.toFixed(1)}`),
      ...rightPts.slice().reverse().map((p) => `${p.px.toFixed(1)},${p.py.toFixed(1)}`),
    ].join(' ');
    svg.appendChild(el('polygon', {
      points: polyPts,
      fill: 'rgba(255, 255, 255, 0.55)',
      stroke: 'rgba(100, 116, 139, 0.32)',
      'stroke-width': '1.2',
    }));

    const centerPath = centerRaw
      .map((p, idx) => {
        const pt = this.proj(p.x, p.y);
        return `${idx === 0 ? 'M' : 'L'}${pt.px.toFixed(1)},${pt.py.toFixed(1)}`;
      })
      .join(' ');
    svg.appendChild(el('path', {
      d: centerPath,
      fill: 'none',
      stroke: 'rgba(148, 163, 184, 0.55)',
      'stroke-width': '2',
      'stroke-dasharray': '4 5',
    }));

    const splitList = (Array.isArray(splits) && splits.length)
      ? splits
      : [0.28, 0.56, 0.80].map((f, idx) => ({ s: finishS * f, sector: idx + 1 }));

    const beamG = el('g');
    splitList.forEach((sp, idx) => {
      if (!Number.isFinite(sp?.s) || sp.s <= 25 || sp.s >= finishS - 25) return;
      const w = sampleWidth(terrain, sp.s);
      const wl = sampleWorld(terrain, sp.s, -(w.left + 8));
      const wr = sampleWorld(terrain, sp.s, (w.right + 8));
      const pl = this.proj(wl.x, wl.y);
      const pr = this.proj(wr.x, wr.y);
      beamG.appendChild(el('line', {
        x1: pl.px.toFixed(1),
        y1: pl.py.toFixed(1),
        x2: pr.px.toFixed(1),
        y2: pr.py.toFixed(1),
        stroke: idx % 2 === 0 ? '#D61A2E' : '#004C97',
        'stroke-width': '1.6',
        'stroke-dasharray': '3 3',
        opacity: '0.8',
      }));
      const lbl = el('text', {
        x: (pr.px + 5).toFixed(1),
        y: (pr.py + 3).toFixed(1),
        fill: '#475569',
        'font-family': 'Barlow Condensed, sans-serif',
        'font-weight': '800',
        'font-size': '10',
        'letter-spacing': '0.05em',
      });
      lbl.textContent = `INT ${idx + 1}`;
      beamG.appendChild(lbl);
    });
    svg.appendChild(beamG);

    const gates = Array.isArray(coursePlan?.gates) ? coursePlan.gates : [];
    const gateG = el('g');
    for (let i = 0; i < gates.length; i += 1) {
      const g = gates[i];
      const gS = Number.isFinite(g?.s) ? g.s : g?.innerPole?.s;
      if (!Number.isFinite(gS) || gS <= 8 || gS >= finishS - 8) continue;
      const innerD = Number.isFinite(g?.innerPole?.d) ? g.innerPole.d : (g.d ?? 0);
      const wp = sampleWorld(terrain, gS, innerD);
      const pt = this.proj(wp.x, wp.y);
      const isRed = g.color ? String(g.color).toLowerCase() === 'red' : (i % 2 === 0);
      const isClosed = g.orientation === 'closed';
      gateG.appendChild(el('circle', {
        cx: pt.px.toFixed(1),
        cy: pt.py.toFixed(1),
        r: discipline === 'SL' ? (isClosed ? '2.2' : '1.9') : '2.8',
        fill: isRed ? '#D61A2E' : '#004C97',
        stroke: isClosed ? '#FACC15' : '#FFFFFF',
        'stroke-width': discipline === 'SL' ? '0.65' : '0.8',
        opacity: '0.94',
      }));
    }
    svg.appendChild(gateG);

    const startPt = this.proj(pStart.x, pStart.y);
    const endPt = this.proj(pEnd.x, pEnd.y);
    svg.appendChild(el('circle', {
      cx: startPt.px.toFixed(1), cy: startPt.py.toFixed(1), r: '5',
      fill: '#0D1E36', stroke: '#FFFFFF', 'stroke-width': '1.8',
    }));
    const startLbl = el('text', {
      x: (startPt.px + 9).toFixed(1), y: (startPt.py + 3).toFixed(1),
      fill: '#334155', 'font-family': 'Barlow Condensed, sans-serif',
      'font-weight': '800', 'font-size': '10.5', 'letter-spacing': '0.05em',
    });
    startLbl.textContent = `START ${Math.round(pStart.z)}m`;
    svg.appendChild(startLbl);

    svg.appendChild(el('rect', {
      x: (endPt.px - 5.5).toFixed(1), y: (endPt.py - 5.5).toFixed(1),
      width: '11', height: '11', fill: '#0D1E36', stroke: '#FFFFFF', 'stroke-width': '1.8',
    }));
    const finLbl = el('text', {
      x: (endPt.px - 22).toFixed(1), y: (endPt.py + 18).toFixed(1),
      fill: '#334155', 'font-family': 'Barlow Condensed, sans-serif',
      'font-weight': '800', 'font-size': '10.5', 'letter-spacing': '0.05em',
    });
    finLbl.textContent = `FINISH ${Math.round(pEnd.z)}m`;
    svg.appendChild(finLbl);

    this.trailLayer = el('g');
    svg.appendChild(this.trailLayer);

    this.ghostDot = el('circle', {
      cx: startPt.px.toFixed(1), cy: startPt.py.toFixed(1), r: '4.2',
      fill: '#D99B00', stroke: '#0F172A', 'stroke-width': '1.3', opacity: '0',
    });
    svg.appendChild(this.ghostDot);

    this.skierHalo = el('circle', {
      cx: startPt.px.toFixed(1), cy: startPt.py.toFixed(1), r: '9',
      fill: '#009B48', opacity: '0',
    });
    svg.appendChild(this.skierHalo);

    this.skierDot = el('circle', {
      cx: startPt.px.toFixed(1), cy: startPt.py.toFixed(1), r: '5.5',
      fill: '#004C97', stroke: '#FFFFFF', 'stroke-width': '2', opacity: '0',
    });
    svg.appendChild(this.skierDot);

    // Pure geometric SVG cross for DNF marker
    this.dnfMark = el('g', { opacity: '0', transform: 'translate(0,0)' });
    this.dnfMark.appendChild(el('circle', { r: '8', fill: '#D61A2E', stroke: '#FFFFFF', 'stroke-width': '1.5' }));
    this.dnfMark.appendChild(el('line', { x1: '-4', y1: '-4', x2: '4', y2: '4', stroke: '#FFFFFF', 'stroke-width': '2', 'stroke-linecap': 'round' }));
    this.dnfMark.appendChild(el('line', { x1: '4', y1: '-4', x2: '-4', y2: '4', stroke: '#FFFFFF', 'stroke-width': '2', 'stroke-linecap': 'round' }));
    svg.appendChild(this.dnfMark);

    this.svg = svg;
    this.hostEl.appendChild(svg);
    this.lastTrailCount = 0;
  }

  resetRun() {
    if (this.trailLayer) this.trailLayer.innerHTML = '';
    if (this.ghostDot) this.ghostDot.setAttribute('opacity', '0');
    if (this.skierDot) this.skierDot.setAttribute('opacity', '0');
    if (this.skierHalo) this.skierHalo.setAttribute('opacity', '0');
    if (this.dnfMark) this.dnfMark.setAttribute('opacity', '0');
    this.lastTrailCount = 0;
  }

  updateFrame({
    tracePoints,
    currentPos,
    aheadColor = '#009B48',
    airborne = false,
    ghostPos = null,
    isDnfEnd = false,
  }) {
    if (!this.proj || !currentPos) return;

    if (Array.isArray(tracePoints) && tracePoints.length > this.lastTrailCount) {
      const frag = document.createDocumentFragment();
      const startI = Math.max(1, this.lastTrailCount);
      for (let i = startI; i < tracePoints.length; i++) {
        const a = this.proj(tracePoints[i - 1].x, tracePoints[i - 1].y);
        const b = this.proj(tracePoints[i].x, tracePoints[i].y);
        frag.appendChild(el('line', {
          x1: a.px.toFixed(1),
          y1: a.py.toFixed(1),
          x2: b.px.toFixed(1),
          y2: b.py.toFixed(1),
          stroke: tracePoints[i].color || '#004C97',
          'stroke-width': '4.4',
          'stroke-linecap': 'round',
        }));
      }
      this.trailLayer.appendChild(frag);
      this.lastTrailCount = tracePoints.length;
    }

    const pt = this.proj(currentPos.x, currentPos.y);
    this.skierDot.setAttribute('cx', pt.px.toFixed(1));
    this.skierDot.setAttribute('cy', pt.py.toFixed(1));
    this.skierDot.setAttribute('fill', aheadColor);
    this.skierDot.setAttribute('opacity', isDnfEnd ? '0.15' : '1');

    this.skierHalo.setAttribute('cx', pt.px.toFixed(1));
    this.skierHalo.setAttribute('cy', pt.py.toFixed(1));
    this.skierHalo.setAttribute('fill', aheadColor);
    this.skierHalo.setAttribute('r', airborne ? '14' : '9.5');
    this.skierHalo.setAttribute('opacity', isDnfEnd ? '0' : (airborne ? '0.42' : '0.22'));

    if (ghostPos) {
      const gp = this.proj(ghostPos.x, ghostPos.y);
      this.ghostDot.setAttribute('cx', gp.px.toFixed(1));
      this.ghostDot.setAttribute('cy', gp.py.toFixed(1));
      this.ghostDot.setAttribute('opacity', '0.92');
    } else {
      this.ghostDot.setAttribute('opacity', '0');
    }

    if (isDnfEnd) {
      this.dnfMark.setAttribute('transform', `translate(${pt.px.toFixed(1)},${pt.py.toFixed(1)})`);
      this.dnfMark.setAttribute('opacity', '1');
    } else {
      this.dnfMark.setAttribute('opacity', '0');
    }
  }
}
