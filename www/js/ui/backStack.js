// Unified LIFO Overlay Stack for Android Back Button (popstate) & Escape Key

class OverlayBackStack {
  constructor() {
    this._stack = [];
    this._ignorePopCount = 0;
    this._bound = false;
    this._onPopState = this._handlePopState.bind(this);
    this._onKeyDown = this._handleKeyDown.bind(this);
  }

  _ensureBound() {
    if (this._bound || typeof window === 'undefined') return;
    window.addEventListener('popstate', this._onPopState);
    window.addEventListener('keydown', this._onKeyDown);
    this._bound = true;
  }

  _handlePopState() {
    if (this._ignorePopCount > 0) {
      this._ignorePopCount--;
      return;
    }
    const top = this._stack.pop();
    if (!top) return;
    try {
      top.onClose?.({ fromPopState: true });
    } catch (err) {
      console.warn('[backStack] popstate close handler failed:', err);
    }
  }

  _handleKeyDown(e) {
    if (e.key !== 'Escape' || this._stack.length === 0) return;
    const top = this._stack[this._stack.length - 1];
    if (!top || top.allowEscape === false) return;
    e.preventDefault();
    this.dismissTop();
  }

  has(id) {
    return this._stack.some((entry) => entry.id === id);
  }

  push(id, onClose, { allowEscape = true } = {}) {
    this._ensureBound();
    const existing = this._stack.find((e) => e.id === id);
    if (existing) {
      existing.onClose = onClose;
      existing.allowEscape = allowEscape;
      return;
    }
    let hasHistory = false;
    if (typeof window !== 'undefined' && typeof window.history?.pushState === 'function') {
      try {
        window.history.pushState({ ...(window.history.state || {}), __alpineOverlayId: id }, '');
        hasHistory = true;
      } catch {}
    }
    this._stack.push({ id, onClose, allowEscape, hasHistory });
  }

  pop(id, { silentHistory = false } = {}) {
    const idx = this._stack.findIndex((e) => e.id === id);
    if (idx === -1) return;
    const [entry] = this._stack.splice(idx, 1);
    if (!silentHistory && entry.hasHistory && typeof window !== 'undefined' && typeof window.history?.back === 'function') {
      this._ignorePopCount++;
      try {
        window.history.back();
      } catch {
        this._ignorePopCount = Math.max(0, this._ignorePopCount - 1);
      }
    }
  }

  dismissTop() {
    const top = this._stack[this._stack.length - 1];
    if (!top) return false;
    this.pop(top.id, { silentHistory: false });
    try {
      top.onClose?.({ fromPopState: false });
    } catch (err) {
      console.warn('[backStack] dismissTop failed:', err);
    }
    return true;
  }

  clear({ silentHistory = true } = {}) {
    while (this._stack.length > 0) {
      const entry = this._stack.pop();
      if (!silentHistory && entry.hasHistory && typeof window !== 'undefined' && typeof window.history?.back === 'function') {
        this._ignorePopCount++;
        try { window.history.back(); } catch {}
      }
    }
  }
}

export const backStack = new OverlayBackStack();
