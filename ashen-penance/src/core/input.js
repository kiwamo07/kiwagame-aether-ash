/**
 * Unified cross-platform input handler (Keyboard + Mouse + Multitouch).
 * Exposes a single action-based interface so Player and Game never care
 * whether commands came from keyboard, mouse, or touchscreen.
 */
const CODE_TO_ACTION = Object.freeze({
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyS: 'down',
  ArrowDown: 'down',
  Space: 'jump',
  KeyW: ['jump', 'up'],
  ArrowUp: ['jump', 'up'],
  ShiftLeft: 'dash',
  ShiftRight: 'dash',
  KeyK: 'dash',
  KeyJ: 'attack',
  KeyQ: 'heal',
  KeyH: 'heal',
  KeyM: 'mute',
  KeyR: 'restart',
  Escape: 'pause',
  KeyP: 'pause',
  F1: 'debug',
});

const PREVENT_DEFAULT_CODES = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'F1',
]);

const DPAD_SLOP_PX = 48;
const BUTTON_SLOP_PX = 38;
const MOUSE_AFTER_TOUCH_IGNORE_MS = 450;

export class Input {
  /**
   * @param {HTMLElement} targetElement
   * @param {HTMLElement|null} [touchControlsEl=null]
   */
  constructor(targetElement = window, touchControlsEl = null) {
    this.targetElement = targetElement;
    this.touchControlsEl = touchControlsEl;

    /** @type {Map<string, Set<string>>} */
    this.activeSources = new Map();
    /** @type {Set<string>} */
    this.justPressed = new Set();
    /** @type {Set<string>} */
    this.justReleased = new Set();

    /** @type {Map<number, {action: string|null, mode: 'dpad'|'button', element: HTMLElement|null}>} */
    this.activeTouches = new Map();

    /** @type {Array<() => void>} */
    this._gestureCallbacks = [];
    /** @type {Map<string, Array<() => void>>} */
    this._actionPressedCallbacks = new Map();

    this._lastTouchTime = -Infinity;
    this.isTouchMode = this._detectTouchCapability();

    /** @type {HTMLElement|null} */
    this._dpadEl = null;
    /** @type {Array<HTMLElement>} */
    this._buttonEls = [];
    /** @type {Map<string, HTMLElement>} */
    this._visualByAction = new Map();

    // Bound listeners
    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onKeyUp = this._handleKeyUp.bind(this);
    this._onMouseDown = this._handleMouseDown.bind(this);
    this._onMouseUp = this._handleMouseUp.bind(this);
    this._onContextMenu = (e) => e.preventDefault();
    this._onBlur = () => this.clearAll();
    this._onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        this.clearAll();
      }
    };
    this._onOrientationChange = () => this.clearAll();
    this._onWindowTouchStart = this._handleWindowTouchStart.bind(this);
    this._onDpadTouchStart = this._handleDpadTouchStart.bind(this);
    this._onDpadTouchMove = this._handleDpadTouchMove.bind(this);
    this._onButtonTouchStart = this._handleButtonTouchStart.bind(this);
    this._onButtonTouchMove = this._handleButtonTouchMove.bind(this);
    this._onTouchEndOrCancel = this._handleTouchEndOrCancel.bind(this);

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    this.targetElement.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    this.targetElement.addEventListener('contextmenu', this._onContextMenu);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('orientationchange', this._onOrientationChange);
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', this._onVisibilityChange);
    }
    window.addEventListener('touchstart', this._onWindowTouchStart, { passive: true });
    window.addEventListener('touchend', this._onTouchEndOrCancel, { passive: false });
    window.addEventListener('touchcancel', this._onTouchEndOrCancel, { passive: false });

    if (this.touchControlsEl) {
      this._bindTouchControls(this.touchControlsEl);
      this.setTouchMode(this.isTouchMode);
    }
  }

  _detectTouchCapability() {
    if (typeof window === 'undefined') return false;
    const coarse =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0 || coarse;
  }

  /**
   * Toggle onscreen touch UI visibility.
   * @param {boolean} enabled
   */
  setTouchMode(enabled) {
    this.isTouchMode = Boolean(enabled);
    if (this.touchControlsEl) {
      this.touchControlsEl.classList.toggle('visible', this.isTouchMode);
    }
  }

  /**
   * Register callback invoked on any user input gesture (unlocks Web Audio / resumes focus pause).
   * @param {() => void} fn
   */
  onUserGesture(fn) {
    this._gestureCallbacks.push(fn);
  }

  /**
   * Register immediate callback fired whenever an action transitions to pressed
   * (useful for pause/restart buttons that must respond even while paused).
   * @param {string} action
   * @param {() => void} fn
   */
  onActionPressed(action, fn) {
    let list = this._actionPressedCallbacks.get(action);
    if (!list) {
      list = [];
      this._actionPressedCallbacks.set(action, list);
    }
    list.push(fn);
  }

  _notifyGesture(action = '') {
    for (let i = 0; i < this._gestureCallbacks.length; i++) {
      this._gestureCallbacks[i](action);
    }
  }

  _bindTouchControls(root) {
    this._dpadEl = root.querySelector('#touch-dpad');
    if (this._dpadEl) {
      this._dpadEl.addEventListener('touchstart', this._onDpadTouchStart, { passive: false });
      this._dpadEl.addEventListener('touchmove', this._onDpadTouchMove, { passive: false });
      this._dpadEl.addEventListener('touchend', this._onTouchEndOrCancel, { passive: false });
      this._dpadEl.addEventListener('touchcancel', this._onTouchEndOrCancel, { passive: false });
    }

    const visuals = root.querySelectorAll('[data-action]');
    for (let i = 0; i < visuals.length; i++) {
      const el = visuals[i];
      const action = el.dataset.action;
      if (action) {
        this._visualByAction.set(action, el);
      }
    }

    const buttons = root.querySelectorAll('.touch-btn[data-action]');
    for (let i = 0; i < buttons.length; i++) {
      const btn = buttons[i];
      this._buttonEls.push(btn);
      btn.addEventListener('touchstart', this._onButtonTouchStart, { passive: false });
      btn.addEventListener('touchmove', this._onButtonTouchMove, { passive: false });
      btn.addEventListener('touchend', this._onTouchEndOrCancel, { passive: false });
      btn.addEventListener('touchcancel', this._onTouchEndOrCancel, { passive: false });
    }
  }

  /**
   * @param {string} action
   * @param {string} sourceId
   */
  _pressSource(action, sourceId) {
    let sources = this.activeSources.get(action);
    if (!sources) {
      sources = new Set();
      this.activeSources.set(action, sources);
    }
    const wasDown = sources.size > 0;
    sources.add(sourceId);
    if (!wasDown) {
      this.justPressed.add(action);
      const callbacks = this._actionPressedCallbacks.get(action);
      if (callbacks) {
        for (let i = 0; i < callbacks.length; i++) {
          callbacks[i]();
        }
      }
    }
    this._syncVisual(action);
  }

  /**
   * @param {string} action
   * @param {string} sourceId
   */
  _releaseSource(action, sourceId) {
    const sources = this.activeSources.get(action);
    if (!sources || !sources.has(sourceId)) return;
    sources.delete(sourceId);
    if (sources.size === 0) {
      this.justReleased.add(action);
    }
    this._syncVisual(action);
  }

  _syncVisual(action) {
    const el = this._visualByAction.get(action);
    if (el) {
      el.classList.toggle('is-pressed', this.isHeld(action));
    }
  }

  _syncAllVisuals() {
    for (const [action, el] of this._visualByAction.entries()) {
      el.classList.toggle('is-pressed', this.isHeld(action));
    }
  }

  // --- Keyboard & Mouse handlers ---

  /** @param {KeyboardEvent} e */
  _handleKeyDown(e) {
    if (PREVENT_DEFAULT_CODES.has(e.code)) {
      e.preventDefault();
    }
    if (this.isTouchMode) {
      this.setTouchMode(false);
    }
    const mapped = CODE_TO_ACTION[e.code];
    const actions = Array.isArray(mapped) ? mapped : mapped ? [mapped] : [];
    this._notifyGesture(actions[0] || '');
    if (e.repeat) return;

    for (let i = 0; i < actions.length; i++) {
      this._pressSource(actions[i], e.code);
    }
  }

  /** @param {KeyboardEvent} e */
  _handleKeyUp(e) {
    const mapped = CODE_TO_ACTION[e.code];
    const actions = Array.isArray(mapped) ? mapped : mapped ? [mapped] : [];
    for (let i = 0; i < actions.length; i++) {
      this._releaseSource(actions[i], e.code);
    }
  }

  /** @param {MouseEvent} e */
  _handleMouseDown(e) {
    if (e.button !== 0) return;
    // Ignore synthetic mouse events fired right after touch input
    if (performance.now() - this._lastTouchTime < MOUSE_AFTER_TOUCH_IGNORE_MS) {
      return;
    }
    if (this.touchControlsEl && e.target instanceof Node && this.touchControlsEl.contains(e.target)) {
      return;
    }
    this._notifyGesture();
    this._pressSource('attack', 'Mouse0');
  }

  /** @param {MouseEvent} e */
  _handleMouseUp(e) {
    if (e.button !== 0) return;
    this._releaseSource('attack', 'Mouse0');
  }

  // --- Multitouch handlers (tracked per touch.identifier) ---

  _handleWindowTouchStart() {
    this._lastTouchTime = performance.now();
    if (!this.isTouchMode) {
      this.setTouchMode(true);
    }
    this._notifyGesture();
  }

  /**
   * Compute dpad direction ('left' | 'right' | null) from touch coordinates.
   * Uses generous slop around the zone so the thumb can slide smoothly between left & right.
   * @param {number} clientX
   * @param {number} clientY
   * @param {DOMRect} rect
   * @returns {'left'|'right'|null}
   */
  _resolveDpadAction(clientX, clientY, rect) {
    const withinX = clientX >= rect.left - DPAD_SLOP_PX && clientX <= rect.right + DPAD_SLOP_PX;
    const withinY = clientY >= rect.top - DPAD_SLOP_PX && clientY <= rect.bottom + DPAD_SLOP_PX;
    if (!withinX || !withinY) return null;
    const centerX = rect.left + rect.width * 0.5;
    return clientX < centerX ? 'left' : 'right';
  }

  /** @param {TouchEvent} e */
  _handleDpadTouchStart(e) {
    e.preventDefault();
    if (typeof e.stopPropagation === 'function') e.stopPropagation();
    this._lastTouchTime = performance.now();
    if (!this.isTouchMode) this.setTouchMode(true);
    this._notifyGesture('move');

    if (!this._dpadEl) return;
    const rect = this._dpadEl.getBoundingClientRect();

    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      const id = touch.identifier;
      const sourceId = `Touch_${id}`;

      const prev = this.activeTouches.get(id);
      if (prev && prev.action) {
        this._releaseSource(prev.action, sourceId);
      }

      const dir = this._resolveDpadAction(touch.clientX, touch.clientY, rect);
      this.activeTouches.set(id, { action: dir, mode: 'dpad', element: this._dpadEl });
      if (dir) {
        this._pressSource(dir, sourceId);
      }
    }
  }

  /** @param {TouchEvent} e */
  _handleDpadTouchMove(e) {
    e.preventDefault();
    if (!this._dpadEl) return;
    const rect = this._dpadEl.getBoundingClientRect();

    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      const id = touch.identifier;
      const entry = this.activeTouches.get(id);
      if (!entry || entry.mode !== 'dpad') continue;

      const sourceId = `Touch_${id}`;
      const nextDir = this._resolveDpadAction(touch.clientX, touch.clientY, rect);

      if (nextDir !== entry.action) {
        if (entry.action) {
          this._releaseSource(entry.action, sourceId);
        }
        if (nextDir) {
          this._pressSource(nextDir, sourceId);
        }
        entry.action = nextDir;
      }
    }
  }

  /** @param {TouchEvent} e */
  _handleButtonTouchStart(e) {
    e.preventDefault();
    if (typeof e.stopPropagation === 'function') e.stopPropagation();
    this._lastTouchTime = performance.now();
    if (!this.isTouchMode) this.setTouchMode(true);

    const btn = e.currentTarget;
    if (!(btn instanceof HTMLElement)) return;
    const action = btn.dataset.action;
    if (!action) return;

    this._notifyGesture(action);

    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      const id = touch.identifier;
      const sourceId = `Touch_${id}`;

      const prev = this.activeTouches.get(id);
      if (prev && prev.action) {
        this._releaseSource(prev.action, sourceId);
      }

      this.activeTouches.set(id, { action, mode: 'button', element: btn });
      this._pressSource(action, sourceId);
    }
  }

  /** @param {TouchEvent} e */
  _handleButtonTouchMove(e) {
    e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      const id = touch.identifier;
      const entry = this.activeTouches.get(id);
      if (!entry || entry.mode !== 'button' || !entry.element) continue;

      const rect = entry.element.getBoundingClientRect();
      const inside =
        touch.clientX >= rect.left - BUTTON_SLOP_PX &&
        touch.clientX <= rect.right + BUTTON_SLOP_PX &&
        touch.clientY >= rect.top - BUTTON_SLOP_PX &&
        touch.clientY <= rect.bottom + BUTTON_SLOP_PX;

      const sourceId = `Touch_${id}`;
      const btnAction = entry.element.dataset.action || null;

      if (!inside && entry.action) {
        this._releaseSource(entry.action, sourceId);
        entry.action = null;
      } else if (inside && !entry.action && btnAction) {
        this._pressSource(btnAction, sourceId);
        entry.action = btnAction;
      }
    }
  }

  /** @param {TouchEvent} e */
  _handleTouchEndOrCancel(e) {
    let handledAny = false;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      const id = touch.identifier;
      const entry = this.activeTouches.get(id);
      if (!entry) continue;

      handledAny = true;
      const sourceId = `Touch_${id}`;
      if (entry.action) {
        this._releaseSource(entry.action, sourceId);
      }
      this.activeTouches.delete(id);
    }

    // Fail-safe against mobile WebView / OS gesture dropped touchend events:
    // if no fingers remain on screen, release any orphaned touch entries immediately.
    if (e.touches && e.touches.length === 0 && this.activeTouches.size > 0) {
      for (const [id, entry] of this.activeTouches.entries()) {
        if (entry.action) {
          this._releaseSource(entry.action, `Touch_${id}`);
        }
      }
      this.activeTouches.clear();
    }

    if (handledAny && e.cancelable) {
      e.preventDefault();
    }
  }

  // --- Public unified query API ---

  /**
   * @param {string} action
   * @returns {boolean}
   */
  isHeld(action) {
    const sources = this.activeSources.get(action);
    return Boolean(sources && sources.size > 0);
  }

  /**
   * @param {string} action
   * @returns {boolean}
   */
  wasPressed(action) {
    return this.justPressed.has(action);
  }

  /**
   * @param {string} action
   * @returns {boolean}
   */
  wasReleased(action) {
    return this.justReleased.has(action);
  }

  /**
   * Horizontal axis (-1, 0, +1).
   * @returns {number}
   */
  getHorizontalAxis() {
    const left = this.isHeld('left') ? 1 : 0;
    const right = this.isHeld('right') ? 1 : 0;
    return right - left;
  }

  /**
   * Consume edge states at the end of each fixed physics step.
   */
  endFixedStep() {
    this.justPressed.clear();
    this.justReleased.clear();
  }

  /**
   * Clear all active inputs (called on window blur, pause, or portrait rotation).
   */
  clearAll() {
    this.activeSources.clear();
    this.activeTouches.clear();
    this.justPressed.clear();
    this.justReleased.clear();
    this._syncAllVisuals();
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this.targetElement.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    this.targetElement.removeEventListener('contextmenu', this._onContextMenu);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('orientationchange', this._onOrientationChange);
    if (typeof document !== 'undefined' && document.removeEventListener) {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
    }
    window.removeEventListener('touchstart', this._onWindowTouchStart);
    window.removeEventListener('touchend', this._onTouchEndOrCancel);
    window.removeEventListener('touchcancel', this._onTouchEndOrCancel);

    if (this._dpadEl) {
      this._dpadEl.removeEventListener('touchstart', this._onDpadTouchStart);
      this._dpadEl.removeEventListener('touchmove', this._onDpadTouchMove);
      this._dpadEl.removeEventListener('touchend', this._onTouchEndOrCancel);
      this._dpadEl.removeEventListener('touchcancel', this._onTouchEndOrCancel);
    }

    for (let i = 0; i < this._buttonEls.length; i++) {
      const btn = this._buttonEls[i];
      btn.removeEventListener('touchstart', this._onButtonTouchStart);
      btn.removeEventListener('touchmove', this._onButtonTouchMove);
      btn.removeEventListener('touchend', this._onTouchEndOrCancel);
      btn.removeEventListener('touchcancel', this._onTouchEndOrCancel);
    }
    this.clearAll();
  }
}
