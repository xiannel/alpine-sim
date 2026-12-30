// Toggleable Web Audio FIS Broadcast SFX, Capacitor v8 Haptics, Landscape Lock & Player QoL Preferences

const STORAGE_KEY = 'alpine_sim_prefs_v1';
const AUTOSAVE_KEY = 'alpine_sim_autosave_v1';
export const BROADCAST_SPEED_OPTIONS = Object.freeze([1, 2, 4, 8]);

function normalizeBroadcastSpeed(spd) {
  const n = Number(spd);
  return BROADCAST_SPEED_OPTIONS.includes(n) ? n : 1;
}

class AudioHapticsManager {
  constructor() {
    this.ctx = null;
    this._listeners = new Set();
    this.prefs = {
      sfx: true,
      haptics: true,
      speedUnit: 'kmh',
      currency: 'EUR',
      broadcastSpeed: 1,
    };
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && typeof saved === 'object') {
        if (typeof saved.sfx === 'boolean') this.prefs.sfx = saved.sfx;
        if (typeof saved.haptics === 'boolean') this.prefs.haptics = saved.haptics;
        if (saved.speedUnit === 'mph' || saved.speedUnit === 'kmh') this.prefs.speedUnit = saved.speedUnit;
        if (saved.currency === 'CHF' || saved.currency === 'EUR') this.prefs.currency = saved.currency;
        if (saved.broadcastSpeed != null) this.prefs.broadcastSpeed = normalizeBroadcastSpeed(saved.broadcastSpeed);
      }
    } catch {}
  }

  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit(changedKey = null) {
    for (const fn of this._listeners) {
      try { fn({ ...this.prefs }, changedKey); } catch {}
    }
  }

  savePrefs(changedKey = null) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.prefs)); } catch {}
    this._emit(changedKey);
  }

  setSfxEnabled(on) {
    this.prefs.sfx = !!on;
    this.savePrefs('sfx');
  }

  setHapticsEnabled(on) {
    this.prefs.haptics = !!on;
    this.savePrefs('haptics');
  }

  setSpeedUnit(unit) {
    this.prefs.speedUnit = unit === 'mph' ? 'mph' : 'kmh';
    this.savePrefs('speedUnit');
  }

  setCurrency(curr) {
    this.prefs.currency = String(curr || 'EUR').toUpperCase() === 'CHF' ? 'CHF' : 'EUR';
    this.savePrefs('currency');
  }

  setBroadcastSpeed(spd) {
    this.prefs.broadcastSpeed = normalizeBroadcastSpeed(spd);
    this.savePrefs('broadcastSpeed');
  }

  getAutosaveEnabled() {
    try {
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      if (raw === '0' || raw === 'false') return false;
      return true;
    } catch {
      return true;
    }
  }

  setAutosaveEnabled(on) {
    try { localStorage.setItem(AUTOSAVE_KEY, on ? '1' : '0'); } catch {}
    this._emit('autosave');
  }

  _ensureCtx() {
    if (!this.prefs.sfx || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  _tone(freq, duration, { type = 'sine', gain = 0.08, delay = 0, freqEnd = null } = {}) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playClick() {
    this._tone(920, 0.032, { type: 'triangle', gain: 0.05, freqEnd: 640 });
    this.haptic('light');
  }

  // Authentic FIS Start Gate 5-beep cadence (4 low ready beeps + 1 high GO beep)
  playStartCountdown() {
    for (let i = 0; i < 4; i++) {
      this._tone(780, 0.09, { type: 'sine', gain: 0.075, delay: i * 0.22 });
    }
    this._tone(1560, 0.24, { type: 'sine', gain: 0.11, delay: 4 * 0.22 });
    this.haptic('medium');
  }

  // Longines sector timing beam chime (higher harmonic when green/ahead)
  playSectorBeam(isAhead = true) {
    if (isAhead) {
      this._tone(1180, 0.08, { type: 'sine', gain: 0.07 });
      this._tone(1580, 0.14, { type: 'sine', gain: 0.075, delay: 0.07 });
    } else {
      this._tone(880, 0.09, { type: 'sine', gain: 0.065 });
      this._tone(660, 0.13, { type: 'sine', gain: 0.065, delay: 0.08 });
    }
    this.haptic('light');
  }

  // Finish arena horn / broadcast bell
  playFinish(isLeader = false) {
    if (isLeader) {
      this._tone(587.3, 0.16, { type: 'triangle', gain: 0.09 });
      this._tone(880, 0.18, { type: 'triangle', gain: 0.09, delay: 0.12 });
      this._tone(1174.6, 0.34, { type: 'triangle', gain: 0.11, delay: 0.24 });
      this.haptic('success');
    } else {
      this._tone(660, 0.12, { type: 'triangle', gain: 0.08 });
      this._tone(523.25, 0.22, { type: 'triangle', gain: 0.08, delay: 0.1 });
      this.haptic('medium');
    }
  }

  playDnf() {
    this._tone(310, 0.16, { type: 'sawtooth', gain: 0.065, freqEnd: 185 });
    this._tone(175, 0.28, { type: 'sawtooth', gain: 0.06, delay: 0.14, freqEnd: 120 });
    this.haptic('error');
  }

  async haptic(style = 'light') {
    if (!this.prefs.haptics || typeof window === 'undefined') return;
    try {
      const cap = window.Capacitor;
      const Haptics = cap?.Plugins?.Haptics;
      if (Haptics) {
        if (style === 'success') await Haptics.notification({ type: 'SUCCESS' });
        else if (style === 'error') await Haptics.notification({ type: 'ERROR' });
        else await Haptics.impact({ style: style === 'medium' ? 'MEDIUM' : 'LIGHT' });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(style === 'error' ? [35, 30, 50] : style === 'medium' ? 22 : 10);
      }
    } catch {}
  }

  async lockLandscape() {
    if (typeof window === 'undefined') return false;
    try {
      const cap = window.Capacitor;
      const SO = cap?.Plugins?.ScreenOrientation;
      if (SO?.lock) {
        await SO.lock({ orientation: 'landscape' });
        return true;
      }
      if (typeof screen !== 'undefined' && screen.orientation?.lock) {
        await screen.orientation.lock('landscape');
        return true;
      }
    } catch {}
    return false;
  }
}

export const audioHaptics = new AudioHapticsManager();
