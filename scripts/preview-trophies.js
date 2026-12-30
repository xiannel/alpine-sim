import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WWW_DIR = path.resolve(__dirname, '..', 'www');
const PORT = 8080;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

const PREVIEW_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1" />
<title>alpine-sim · 3D Trophy Foundry Preview</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0; font-family: system-ui, -apple-system, sans-serif;
    background: radial-gradient(circle at 50% 10%, #1e293b, #070d18 70%);
    color: #f1f5f9; min-height: 100vh; display: flex; flex-direction: column;
  }
  header { padding: 12px 14px 6px; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  header h1 { margin: 0; font-size: 15px; letter-spacing: 0.04em; }
  .badge { font-size: 11px; padding: 3px 8px; border-radius: 99px; background: rgba(56,189,248,0.18); color: #7dd3fc; font-weight: 700; }
  #stage {
    width: calc(100% - 20px); height: 340px; margin: 4px 10px 8px;
    border-radius: 14px; overflow: hidden;
    background: radial-gradient(circle at 50% 35%, #16243d, #09111f 80%);
    border: 1px solid rgba(148,163,184,0.22); touch-action: none;
  }
  .tr6c-webgl-canvas { width: 100%; height: 100%; display: block; }
  .meta { padding: 0 14px 8px; display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
  .meta strong { font-size: 15px; }
  .meta span { font-size: 11.5px; color: #94a3b8; font-family: monospace; }
  .controls { display: flex; gap: 6px; padding: 0 12px 10px; flex-wrap: wrap; }
  .controls button, .chip {
    border: 1px solid rgba(148,163,184,0.3); background: rgba(15,23,42,0.85);
    color: #e2e8f0; padding: 7px 11px; border-radius: 8px; font-size: 12px; font-weight: 600;
  }
  .controls button.on, .chip.active { background: #0284c7; border-color: #38bdf8; color: #fff; }
  .group-lbl { padding: 8px 14px 4px; font-size: 10.5px; letter-spacing: 0.1em; color: #94a3b8; font-weight: 700; text-transform: uppercase; }
  .grid { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 12px 10px; }
  .chip { cursor: pointer; font-size: 11.5px; padding: 6px 10px; }
  footer { padding: 8px 14px 18px; font-size: 11px; color: #64748b; }
  footer a { color: #7dd3fc; }
</style>
</head>
<body>
  <header>
    <h1>3D Trophy Foundry (26 .glb)</h1>
    <span class="badge" id="srcBadge">Loading...</span>
  </header>
  <div id="stage"></div>
  <div class="meta">
    <strong id="itemTitle">—</strong>
    <span id="fileInfo">—</span>
  </div>
  <div class="controls">
    <button id="btnEarned" class="on">Earned</button>
    <button id="btnSpin" class="on">Auto-Spin</button>
    <button id="btnLight">Light: Ice</button>
    <button id="btnReset">Reset View</button>
  </div>
  <div id="picker"></div>
  <footer>Drag to spin 360° (check the back of the Olympic &amp; WSC medals). Also open <a href="/index.html">the game</a> to inspect inside the Trophy Room.</footer>

  <script type="module">
    import { TrophyViewer3D } from '/js/ui/trophyViewer3d.js';

    const GROUPS = [
      ['Crystal Globes', [
        { label: 'Big Overall', kind: 'globe_overall', discipline: 'overall' },
        { label: 'Generic Small', kind: 'globe_discipline', discipline: '' },
        { label: 'Downhill', kind: 'globe_discipline', discipline: 'DH' },
        { label: 'Super-G', kind: 'globe_discipline', discipline: 'SG' },
        { label: 'Giant Slalom', kind: 'globe_discipline', discipline: 'GS' },
        { label: 'Slalom', kind: 'globe_discipline', discipline: 'SL' },
      ]],
      ['Olympic Medals (OWG)', [
        { label: 'OWG Gold', kind: 'medal_owg', medal: 'GOLD' },
        { label: 'OWG Silver', kind: 'medal_owg', medal: 'SILVER' },
        { label: 'OWG Bronze', kind: 'medal_owg', medal: 'BRONZE' },
      ]],
      ['World Champs (WSC)', [
        { label: 'WSC Gold', kind: 'medal_wsc', medal: 'GOLD' },
        { label: 'WSC Silver', kind: 'medal_wsc', medal: 'SILVER' },
        { label: 'WSC Bronze', kind: 'medal_wsc', medal: 'BRONZE' },
      ]],
      ['Junior Worlds (JWSC)', [
        { label: 'JWSC Gold', kind: 'medal_jwsc', medal: 'GOLD' },
        { label: 'JWSC Silver', kind: 'medal_jwsc', medal: 'SILVER' },
        { label: 'JWSC Bronze', kind: 'medal_jwsc', medal: 'BRONZE' },
      ]],
      ['World Cup Victory', [
        { label: 'WC Win Trophy', kind: 'trophy_wc_win' },
      ]],
      ['Continental Cups (5 Tours × Overall / Disc)', ['EC', 'NAC', 'FEC', 'SAC', 'ANC'].flatMap((tour) => [
        { label: tour + ' Overall', kind: 'trophy_coc_overall', tour, discipline: 'overall' },
        { label: tour + ' Disc', kind: 'trophy_coc_discipline', tour, discipline: '' },
      ])],
    ];

    const viewer = new TrophyViewer3D(document.getElementById('stage'));
    const picker = document.getElementById('picker');
    const srcBadge = document.getElementById('srcBadge');
    const itemTitle = document.getElementById('itemTitle');
    const fileInfo = document.getElementById('fileInfo');
    const btnEarned = document.getElementById('btnEarned');
    const btnSpin = document.getElementById('btnSpin');
    const btnLight = document.getElementById('btnLight');
    const btnReset = document.getElementById('btnReset');

    let earned = true;
    let autoSpin = true;
    let light = 'ice';
    let current = GROUPS[0][1][0];
    let activeBtn = null;

    async function show(item) {
      current = item;
      itemTitle.textContent = item.label;
      srcBadge.textContent = 'Loading...';
      await viewer.showItem({ ...item, title: item.label, earned }, {
        onSourceResolved: (mode, url) => {
          srcBadge.textContent = mode.toUpperCase() + (earned ? '' : ' · LOCKED');
          fileInfo.textContent = url ? url.split('/').pop() : 'procedural fallback';
        },
      });
    }

    GROUPS.forEach(([title, items]) => {
      const lbl = document.createElement('div');
      lbl.className = 'group-lbl';
      lbl.textContent = title;
      picker.appendChild(lbl);
      const grid = document.createElement('div');
      grid.className = 'grid';
      items.forEach((item) => {
        const b = document.createElement('button');
        b.className = 'chip';
        b.textContent = item.label;
        b.onclick = () => {
          activeBtn?.classList.remove('active');
          b.classList.add('active');
          activeBtn = b;
          show(item);
        };
        grid.appendChild(b);
        if (!activeBtn) { b.classList.add('active'); activeBtn = b; }
      });
      picker.appendChild(grid);
    });

    btnEarned.onclick = () => {
      earned = !earned;
      btnEarned.classList.toggle('on', earned);
      btnEarned.textContent = earned ? 'Earned' : 'Locked Silhouette';
      show(current);
    };
    btnSpin.onclick = () => {
      autoSpin = !autoSpin;
      btnSpin.classList.toggle('on', autoSpin);
      viewer.setAutoSpin(autoSpin);
    };
    btnLight.onclick = () => {
      light = light === 'ice' ? 'gold' : 'ice';
      btnLight.textContent = 'Light: ' + (light === 'ice' ? 'Ice' : 'Gold');
      viewer.setLightTheme(light);
    };
    btnReset.onclick = () => viewer.resetView();

    show(current);
  </script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/' || urlPath === '/preview') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return req.method === 'HEAD' ? res.end() : res.end(PREVIEW_HTML);
  }

  const filePath = path.resolve(WWW_DIR, '.' + urlPath);
  if (!filePath.startsWith(WWW_DIR + path.sep) && filePath !== WWW_DIR) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n🏆 3D Trophy Preview live at: http://127.0.0.1:${PORT}`);
  console.log(`🎮 Real game also served at : http://127.0.0.1:${PORT}/index.html`);
  console.log('Press Ctrl+C in Termux to stop.\n');
});
