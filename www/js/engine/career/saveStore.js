/**
 * Career Mode Persistence Layer (IndexedDB primary + Node FS / Memory headless fallbacks).
 * Stores lightweight slot metadata separately from full career payloads so UI save menus
 * load instantaneously without deserializing 5,000 athletes.
 *
 * Pure ES Module (browser/Capacitor WebView safe; Node fs imported lazily only in Node mode).
 */

import { CAREER_SCHEMA_VERSION, buildCareerSummary } from './careerState.js';

export const DEFAULT_DB_NAME = 'alpine_sim_careers_v1';
export const DB_VERSION = 1;
export const STORE_SAVES = 'career_saves';
export const STORE_META = 'career_meta';

/**
 * Produces a clean JSON-serializable clone of a career state for persistence.
 * Strips transient live `activeRaceWeekend` runtime objects (races are saved between days/events).
 */
export function serializeCareerState(state) {
  if (!state || typeof state !== 'object') {
    throw new Error('serializeCareerState requires a valid career state object.');
  }
  const clone = structuredClone({
    ...state,
    schemaVersion: state.schemaVersion || CAREER_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    activeRaceWeekend: null,
    activeRaceEventId: null,
  });
  return clone;
}

/**
 * Extracts compact metadata for Save/Load slot screens without needing the 5,000-athlete array.
 */
export function extractSaveMetadata(state, { slotId = null, sizeBytes = 0 } = {}) {
  const summary = buildCareerSummary(state);
  return {
    slotId: slotId || state.slotId || 'slot_1',
    schemaVersion: state.schemaVersion || CAREER_SCHEMA_VERSION,
    careerName: summary.careerName,
    seasonYear: summary.seasonYear,
    seasonLabel: summary.seasonLabel,
    currentDate: summary.currentDate,
    phase: summary.phase,
    seasonsCompleted: summary.seasonsCompleted,
    activeRosterCount: summary.activeRosterCount,
    playerName: summary.player?.name || 'Unknown',
    playerNationality: summary.player?.nationality || 'FIS',
    playerAge: summary.player?.age ?? null,
    playerTier: summary.player?.tier || 'entry',
    fundingTier: summary.player?.fundingTier || 'self_funded',
    balanceEur: summary.player?.balanceEur ?? 0,
    wcslOverall: summary.player?.wcslOverall ?? 0,
    updatedAt: state.updatedAt || new Date().toISOString(),
    sizeBytes,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Backend 1: IndexedDB (Browser / Capacitor Android WebView)
// ─────────────────────────────────────────────────────────────────────────────

function openIdb(idbFactory, dbName) {
  return new Promise((resolve, reject) => {
    const req = idbFactory.open(dbName, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SAVES)) {
        db.createObjectStore(STORE_SAVES, { keyPath: 'slotId' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'slotId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB.'));
  });
}

function idbRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed.'));
  });
}

function idbTxDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
  });
}

function createIndexedDbBackend(idbFactory, dbName = DEFAULT_DB_NAME) {
  let dbPromise = null;
  const getDb = () => {
    if (!dbPromise) dbPromise = openIdb(idbFactory, dbName);
    return dbPromise;
  };

  return {
    type: 'indexeddb',
    async put(slotId, payload, meta) {
      const db = await getDb();
      const tx = db.transaction([STORE_SAVES, STORE_META], 'readwrite');
      tx.objectStore(STORE_SAVES).put({ slotId, payload });
      tx.objectStore(STORE_META).put({ ...meta, slotId });
      await idbTxDone(tx);
    },
    async get(slotId) {
      const db = await getDb();
      const tx = db.transaction([STORE_SAVES], 'readonly');
      const rec = await idbRequest(tx.objectStore(STORE_SAVES).get(slotId));
      return rec ? rec.payload : null;
    },
    async listMeta() {
      const db = await getDb();
      const tx = db.transaction([STORE_META], 'readonly');
      const rows = await idbRequest(tx.objectStore(STORE_META).getAll());
      return Array.isArray(rows) ? rows : [];
    },
    async remove(slotId) {
      const db = await getDb();
      const tx = db.transaction([STORE_SAVES, STORE_META], 'readwrite');
      tx.objectStore(STORE_SAVES).delete(slotId);
      tx.objectStore(STORE_META).delete(slotId);
      await idbTxDone(tx);
    },
    async close() {
      if (dbPromise) {
        const db = await dbPromise;
        if (typeof db.close === 'function') db.close();
        dbPromise = null;
      }
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Backend 2: Node Filesystem (Headless Termux / CLI Testing & Backups)
// ─────────────────────────────────────────────────────────────────────────────

function sanitizeSlotId(slotId) {
  return String(slotId || 'slot_1').replace(/[^a-zA-Z0-9_-]/g, '_');
}

function createNodeFsBackend(storageDir) {
  let fsMod = null;
  let pathMod = null;

  async function ensureModules() {
    if (!fsMod) fsMod = await import('node:fs/promises');
    if (!pathMod) pathMod = await import('node:path');
    await fsMod.mkdir(storageDir, { recursive: true });
    return { fs: fsMod, path: pathMod };
  }

  return {
    type: 'node_fs',
    async put(slotId, payload, meta) {
      const { fs, path } = await ensureModules();
      const safe = sanitizeSlotId(slotId);
      await fs.writeFile(path.join(storageDir, `${safe}.save.json`), JSON.stringify(payload), 'utf8');
      await fs.writeFile(path.join(storageDir, `${safe}.meta.json`), JSON.stringify({ ...meta, slotId }), 'utf8');
    },
    async get(slotId) {
      const { fs, path } = await ensureModules();
      const safe = sanitizeSlotId(slotId);
      try {
        const raw = await fs.readFile(path.join(storageDir, `${safe}.save.json`), 'utf8');
        return JSON.parse(raw);
      } catch (err) {
        if (err?.code === 'ENOENT') return null;
        throw err;
      }
    },
    async listMeta() {
      const { fs, path } = await ensureModules();
      const files = await fs.readdir(storageDir);
      const metas = [];
      for (const f of files) {
        if (!f.endsWith('.meta.json')) continue;
        try {
          const raw = await fs.readFile(path.join(storageDir, f), 'utf8');
          metas.push(JSON.parse(raw));
        } catch {
          // Ignore corrupt/partial meta files
        }
      }
      return metas;
    },
    async remove(slotId) {
      const { fs, path } = await ensureModules();
      const safe = sanitizeSlotId(slotId);
      for (const ext of ['.save.json', '.meta.json']) {
        try {
          await fs.unlink(path.join(storageDir, `${safe}${ext}`));
        } catch (err) {
          if (err?.code !== 'ENOENT') throw err;
        }
      }
    },
    async close() {},
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Backend 3: In-Memory Map (Zero-I/O Unit Tests)
// ─────────────────────────────────────────────────────────────────────────────

function createMemoryBackend() {
  const saves = new Map();
  const metas = new Map();
  return {
    type: 'memory',
    async put(slotId, payload, meta) {
      saves.set(slotId, JSON.stringify(payload));
      metas.set(slotId, structuredClone({ ...meta, slotId }));
    },
    async get(slotId) {
      const raw = saves.get(slotId);
      return raw ? JSON.parse(raw) : null;
    },
    async listMeta() {
      return [...metas.values()].map((m) => structuredClone(m));
    },
    async remove(slotId) {
      saves.delete(slotId);
      metas.delete(slotId);
    },
    async close() {
      saves.clear();
      metas.clear();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Public SaveStore Factory & Default Singleton API
// ─────────────────────────────────────────────────────────────────────────────

export function createSaveStore({
  backend = 'auto', // 'auto' | 'indexeddb' | 'node_fs' | 'memory'
  dbName = DEFAULT_DB_NAME,
  storageDir = null,
  indexedDbFactory = null,
} = {}) {
  const idb = indexedDbFactory || (typeof globalThis !== 'undefined' ? globalThis.indexedDB : null);

  let driver;
  if (backend === 'indexeddb' || (backend === 'auto' && idb)) {
    if (!idb) throw new Error('IndexedDB backend requested, but globalThis.indexedDB is unavailable.');
    driver = createIndexedDbBackend(idb, dbName);
  } else if (backend === 'node_fs' || (backend === 'auto' && storageDir)) {
    if (!storageDir) throw new Error('node_fs backend requires storageDir.');
    driver = createNodeFsBackend(storageDir);
  } else {
    driver = createMemoryBackend();
  }

  return {
    backendType: driver.type,

    async saveCareer(state, { slotId = null } = {}) {
      const targetSlot = slotId || state.slotId || 'slot_1';
      const payload = serializeCareerState({ ...state, slotId: targetSlot });
      const jsonStr = JSON.stringify(payload);
      const sizeBytes = typeof Buffer !== 'undefined'
        ? Buffer.byteLength(jsonStr, 'utf8')
        : new TextEncoder().encode(jsonStr).length;
      const meta = extractSaveMetadata(payload, { slotId: targetSlot, sizeBytes });

      await driver.put(targetSlot, payload, meta);
      state.slotId = targetSlot;
      state.updatedAt = payload.updatedAt;
      return meta;
    },

    async loadCareer(slotId = 'slot_1') {
      const payload = await driver.get(slotId);
      if (!payload) return null;
      if ((payload.schemaVersion || 1) > CAREER_SCHEMA_VERSION) {
        throw new Error(`Save slot "${slotId}" uses newer schema v${payload.schemaVersion} (supported <= v${CAREER_SCHEMA_VERSION}).`);
      }
      return payload;
    },

    async listSaves() {
      const metas = await driver.listMeta();
      return metas.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    },

    async deleteSave(slotId) {
      await driver.remove(slotId);
      return { deleted: true, slotId };
    },

    async exportCareerJson(slotId) {
      const payload = await driver.get(slotId);
      if (!payload) return null;
      return JSON.stringify(payload);
    },

    async importCareerJson(jsonString, { slotId = null } = {}) {
      const parsed = typeof jsonString === 'string' ? JSON.parse(jsonString) : jsonString;
      if (!parsed || !parsed.playerId || !Array.isArray(parsed.athletes)) {
        throw new Error('Invalid career JSON backup payload.');
      }
      return this.saveCareer(parsed, { slotId: slotId || parsed.slotId || 'imported_1' });
    },

    async close() {
      await driver.close();
    },
  };
}

let defaultStore = null;

export function getDefaultSaveStore() {
  if (!defaultStore) defaultStore = createSaveStore({ backend: 'auto' });
  return defaultStore;
}

export async function saveCareer(state, options = {}) {
  return getDefaultSaveStore().saveCareer(state, options);
}

export async function loadCareer(slotId = 'slot_1') {
  return getDefaultSaveStore().loadCareer(slotId);
}

export async function listSaves() {
  return getDefaultSaveStore().listSaves();
}

export async function deleteSave(slotId) {
  return getDefaultSaveStore().deleteSave(slotId);
}
