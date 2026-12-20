import { getEngineStatus } from '../engine/index.js';

function setStatus(id, text, ok = true) {
  const el = document.getElementById(id);
  el.textContent = text;
  el.className = ok ? 'ok' : 'err';
}

function checkIndexedDB() {
  return new Promise((resolve) => {
    if (!('indexedDB' in window)) {
      resolve({ ok: false, label: 'Unsupported' });
      return;
    }
    const req = indexedDB.open('alpine_sim_healthcheck', 1);
    req.onsuccess = () => {
      req.result.close();
      resolve({ ok: true, label: 'Ready' });
    };
    req.onerror = () => resolve({ ok: false, label: 'Blocked' });
  });
}

async function runDiagnostics() {
  try {
    const engine = getEngineStatus();
    setStatus('status-engine', `${engine.name} v${engine.version}`, engine.ready);
    setStatus('status-runtime', engine.runtime, engine.runtime === 'browser');
  } catch (err) {
    setStatus('status-engine', 'Import failed', false);
    setStatus('status-runtime', String(err.message), false);
  }

  const idb = await checkIndexedDB();
  setStatus('status-idb', idb.label, idb.ok);

  const dpr = window.devicePixelRatio || 1;
  setStatus('status-viewport', `${window.innerWidth}x${window.innerHeight} (${dpr}x)`, true);
}

document.getElementById('btn-recheck').addEventListener('click', runDiagnostics);
window.addEventListener('resize', runDiagnostics);
runDiagnostics();
