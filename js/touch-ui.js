'use strict';

// DOM layer, pointer handling, layout, detection, and lifecycle for solo touch
// controls. Gesture logic lives in TouchAdapter (js/touch.js), which has no DOM.

class TouchControls {
  constructor(game) {
    this.game = game;
    this.adapter = new TouchAdapter();
    this.sawTouch = false;
    this._active = false;
    this.immersive = false;
    this.fullscreenFailed = false;
    this._layoutKey = '';
    this._lastW = window.innerWidth;
    this._lastH = window.innerHeight;

    const mm = typeof window.matchMedia === 'function'
      ? window.matchMedia.bind(window)
      : () => ({ matches: false, addEventListener() {}, addListener() {} });
    this.pointerCoarse = mm('(pointer: coarse)');
    this.hoverNone = mm('(hover: none)');

    this.zones = {};
    this.minePointer = null;

    this.layer = document.createElement('div');
    this.layer.id = 'touch-controls';
    this.layer.className = 'touch-controls';
    this.layer.hidden = true;
    this.layer.setAttribute('role', 'group');
    this.layer.setAttribute('aria-label', 'Touch controls');

    this.build();
    document.body.appendChild(this.layer);
    this.bind();

    const onMedia = () => {
      this.clearPointers();
      this._layoutKey = '';
      this.sync();
    };
    this.addMediaListener(this.pointerCoarse, onMedia);
    this.addMediaListener(this.hoverNone, onMedia);

    this.onGeometry = () => {
      const vw = window.innerWidth, vh = window.innerHeight;
      if (vw === this._lastW && vh === this._lastH) return;
      this._lastW = vw; this._lastH = vh;
      this.clearPointers();
      this._layoutKey = '';
      this.sync();
    };
    window.addEventListener('resize', this.onGeometry);
    window.addEventListener('orientationchange', this.onGeometry);
    if (window.visualViewport && window.visualViewport.addEventListener) {
      window.visualViewport.addEventListener('resize', this.onGeometry);
    }

    // First real touch since page load fixes devices with wrong media features.
    window.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' || this.sawTouch) return;
      this.sawTouch = true;
      if (this.game.options && this.game.options.touchControls === 'auto') this.sync();
    }, { capture: true, passive: true });

    window.addEventListener('blur', () => this.clearPointers());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.clearPointers(); });
    window.addEventListener('pagehide', () => {
      this.setImmersive(false);
      this.clearPointers();
    });

    // Entering or leaving fullscreen changes the viewport: drop fingers and
    // recompute the stage and touch layout.
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement !== document.documentElement) this.setImmersive(false);
      this.clearPointers();
      this._layoutKey = '';
      this.game.resize();
      this.sync();
    });

    this.sync();
  }

  addMediaListener(mq, fn) {
    if (!mq) return;
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', fn);
    else if (typeof mq.addListener === 'function') mq.addListener(fn);
  }

  build() {
    const layer = this.layer;
    const makeZone = (control, cls, label, withRing) => {
      const el = document.createElement('div');
      el.className = 'touch-zone ' + cls;
      el.setAttribute('aria-label', label);
      const active = document.createElement('div');
      active.className = 'touch-active';
      const base = document.createElement('div');
      base.className = 'touch-stick-base';
      if (withRing) {
        const ring = document.createElement('div');
        ring.className = 'touch-hold-ring';
        base.appendChild(ring);
      }
      const thumb = document.createElement('div');
      thumb.className = 'touch-thumb';
      active.appendChild(base);
      active.appendChild(thumb);
      el.appendChild(active);
      layer.appendChild(el);
      this.zones[control] = { el, active, base, thumb, pointer: null, cx: 0, cy: 0, radius: TOUCH_RADIUS };
    };
    makeZone('move', 'touch-move', 'Drive zone', false);
    makeZone('aim', 'touch-aim', 'Aim and fire zone', true);

    const makeRest = (cls, text) => {
      const el = document.createElement('div');
      el.className = 'touch-rest ' + cls;
      el.setAttribute('aria-hidden', 'true');
      const sp = document.createElement('span');
      sp.className = 'touch-rest-label';
      sp.textContent = text;
      el.appendChild(sp);
      layer.appendChild(el);
    };
    makeRest('touch-rest-move', 'Drive');
    makeRest('touch-rest-aim', 'Aim + Fire');

    this.mineEl = document.createElement('button');
    this.mineEl.type = 'button';
    this.mineEl.id = 'touch-mine';
    this.mineEl.className = 'touch-mine';
    this.mineEl.textContent = 'Mine';
    this.mineEl.setAttribute('aria-label', 'Lay mine');
    this.mineEl.hidden = true;
    layer.appendChild(this.mineEl);

    this.pauseEl = document.createElement('button');
    this.pauseEl.type = 'button';
    this.pauseEl.id = 'touch-pause';
    this.pauseEl.className = 'touch-pause';
    this.pauseEl.textContent = 'Pause';
    this.pauseEl.setAttribute('aria-label', 'Pause');
    layer.appendChild(this.pauseEl);
  }

  bind() {
    for (const control of ['move', 'aim']) {
      const z = this.zones[control];
      z.el.addEventListener('pointerdown', e => this.onZoneDown(control, e));
      z.el.addEventListener('pointermove', e => this.onZoneMove(control, e));
      z.el.addEventListener('pointerup', e => this.onZoneUp(control, e));
      z.el.addEventListener('pointercancel', e => this.onZoneCancel(control, e));
      z.el.addEventListener('lostpointercapture', e => this.onZoneLost(control, e));
      z.el.addEventListener('contextmenu', e => e.preventDefault());
    }
    this.mineEl.addEventListener('pointerdown', e => this.onMineDown(e));
    this.mineEl.addEventListener('pointerup', e => this.onMineUp(e));
    this.mineEl.addEventListener('pointercancel', e => this.onMineUp(e));
    this.mineEl.addEventListener('lostpointercapture', e => this.onMineUp(e));
    this.mineEl.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('pointerup', e => { if (this.minePointer === e.pointerId) this.onMineUp(e); });
    window.addEventListener('pointercancel', e => { if (this.minePointer === e.pointerId) this.onMineUp(e); });
    this.pauseEl.addEventListener('pointerdown', e => this.onPauseDown(e));
    this.pauseEl.addEventListener('contextmenu', e => e.preventDefault());
    this.layer.addEventListener('contextmenu', e => e.preventDefault());
  }

  // ---- detection and option -------------------------------------------------
  autoCapable() {
    if (this.sawTouch) return true;
    if (this.pointerCoarse && this.pointerCoarse.matches) return true;
    if ((navigator.maxTouchPoints || 0) > 0 && this.hoverNone && this.hoverNone.matches) return true;
    return false;
  }

  isTouchEnabled() {
    const mode = this.game.options && this.game.options.touchControls;
    if (mode === 'on') return true;
    if (mode === 'off') return false;
    return this.autoCapable();
  }

  isActive() {
    const g = this.game;
    return !!(g && g.options && this.isTouchEnabled() &&
      g.numPlayers === 1 &&
      (g.mode === 'campaign' || g.mode === 'custom') &&
      (g.state === 'intro' || g.state === 'play') &&
      UI.current === null);
  }

  get active() {
    return this.isActive();
  }

  get fullscreenActive() {
    return document.fullscreenElement === document.documentElement || this.immersive;
  }

  get fullscreenUnavailable() {
    return this.fullscreenFailed;
  }

  setImmersive(on) {
    this.immersive = !!on;
    document.body.classList.toggle('immersive', this.immersive);
  }

  async toggleFullscreen() {
    this.fullscreenFailed = false;
    const root = document.documentElement;
    if (typeof root.requestFullscreen === 'function') {
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else if (document.fullscreenEnabled) {
          await root.requestFullscreen();
        } else {
          this.setImmersive(!this.immersive);
        }
      } catch (err) {
        // Real Fullscreen API exists but the request was denied. Do not enter the
        // cosmetic fallback at the same time; report it as unavailable instead.
        this.fullscreenFailed = document.fullscreenElement !== root;
      }
    } else {
      this.setImmersive(!this.immersive);
    }
    this.clearPointers();
    this._layoutKey = '';
    this.game.resize();
    this.sync();
  }

  player0() {
    const tanks = this.game.tanks || [];
    for (const t of tanks) if (t.playerIndex === 0 && t.alive) return t;
    return null;
  }

  // ---- layer lifecycle ------------------------------------------------------
  sync() {
    const active = this.isActive();
    if (!active) {
      if (this._active || this.hasPointers()) this.clearPointers();
      this.layer.hidden = true;
      this._active = false;
      return;
    }
    if (!this._active) {
      this.clearPointers();
      this.layer.hidden = false;
      this._active = true;
      this._layoutKey = '';
    }
    this.layoutIfNeeded();
    this.updateButtons();
  }

  resetMatch() {
    this.clearPointers();
    this.adapter.reset();
    this._layoutKey = '';
  }

  readStep() {
    if (!this.isActive()) return null;
    return this.adapter.readStep();
  }

  updateButtons() {
    const g = this.game;
    const p = this.player0();
    const showMine = g.state === 'play' && !!p;
    if (showMine) {
      const live = newestOwnedLiveMine(g, p);
      const label = live ? 'Detonate' : 'Mine';
      if (this.mineEl.textContent !== label) this.mineEl.textContent = label;
      const aria = live ? 'Detonate mine' : 'Lay mine';
      if (this.mineEl.getAttribute('aria-label') !== aria) this.mineEl.setAttribute('aria-label', aria);
    }
    this.mineEl.hidden = !showMine;
    this.pauseEl.hidden = false;
  }

  // ---- layout ---------------------------------------------------------------
  layoutIfNeeded() {
    const stage = this.game.stage;
    if (!stage) return;
    const r = stage.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const key = `${r.left},${r.top},${r.width},${r.height},${vw},${vh}`;
    if (key === this._layoutKey) return;
    this._layoutKey = key;
    this.layout(r, vw, vh);
  }

  layout(r, vw, vh) {
    if (r.width <= 0 || r.height <= 0) return;
    const restSize = (vh < 360 || vw < 480) ? 72 : 84;
    let left = 12, right = 12, bottom = 12;
    if (vh - r.bottom >= restSize + 16) {
      // Bottom letterbox fits: common phone portrait case, hints below the stage.
    } else if (r.left >= restSize + 16 && vw - r.right >= restSize + 16) {
      // Side gutters fit: common phone landscape case, hints outside the stage.
    } else {
      // Stage fills the viewport (for example a 4:3 tablet): sit above the HUD
      // score band. 86 must track the top of the P1/P2 score pills in Sprites.scorePills.
      bottom = (vh - r.bottom) + 86 * (r.width / WORLD_W) + 12;
      left = r.left + 12;
      right = (vw - r.right) + 12;
    }
    const s = this.layer.style;
    s.setProperty('--rest-size', restSize + 'px');
    s.setProperty('--rest-left', left + 'px');
    s.setProperty('--rest-right', right + 'px');
    s.setProperty('--rest-bottom', bottom + 'px');
    s.setProperty('--mine-bottom', (bottom + restSize + 12) + 'px');
  }

  // ---- pointer state --------------------------------------------------------
  hasPointers() {
    return this.zones.move.pointer !== null || this.zones.aim.pointer !== null || this.minePointer !== null;
  }

  updateTouching() {
    this.layer.classList.toggle('touching', this.hasPointers());
  }

  clearPointers() {
    this.adapter.clearGestures();
    for (const control of ['move', 'aim']) {
      const z = this.zones[control];
      const id = z.pointer;
      z.pointer = null;
      z.cx = 0; z.cy = 0;
      z.el.classList.remove('engaged', 'firing');
      z.thumb.style.transform = 'translate(-50%, -50%)';
      if (id !== null) {
        try {
          if (z.el.hasPointerCapture && z.el.hasPointerCapture(id)) z.el.releasePointerCapture(id);
        } catch (err) { /* capture may already be gone */ }
      }
    }
    const mid = this.minePointer;
    this.minePointer = null;
    this.mineEl.classList.remove('engaged');
    if (mid !== null) {
      try {
        if (this.mineEl.hasPointerCapture && this.mineEl.hasPointerCapture(mid)) this.mineEl.releasePointerCapture(mid);
      } catch (err) { /* capture may already be gone */ }
    }
    this.layer.classList.remove('touching');
  }

  finishZone(control) {
    const z = this.zones[control];
    const id = z.pointer;
    z.pointer = null;
    z.cx = 0; z.cy = 0;
    z.el.classList.remove('engaged', 'firing');
    z.thumb.style.transform = 'translate(-50%, -50%)';
    if (id !== null) {
      try {
        if (z.el.hasPointerCapture && z.el.hasPointerCapture(id)) z.el.releasePointerCapture(id);
      } catch (err) { /* capture may already be gone */ }
    }
    this.updateTouching();
  }

  // ---- zone events ----------------------------------------------------------
  onZoneDown(control, e) {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    if (e.button !== 0) return;
    if (!this.isActive()) return;
    const g = this.game;
    if (g.state === 'intro') {
      e.preventDefault();
      g.skipIntro();
      return;
    }
    if (g.state !== 'play') return;
    const z = this.zones[control];
    if (z.pointer !== null) return;
    const id = e.pointerId;
    if (!this.adapter.begin(control, id, 0, 0, e.timeStamp)) return;
    const rect = z.el.getBoundingClientRect();
    z.pointer = id;
    z.cx = e.clientX;
    z.cy = e.clientY;
    z.radius = TOUCH_RADIUS;
    z.active.style.left = (e.clientX - rect.left) + 'px';
    z.active.style.top = (e.clientY - rect.top) + 'px';
    z.thumb.style.transform = 'translate(-50%, -50%)';
    z.el.classList.add('engaged');
    z.el.classList.remove('firing');
    try {
      z.el.setPointerCapture(id);
    } catch (err) {
      this.adapter.cancel(id);
      z.pointer = null;
      z.cx = 0; z.cy = 0;
      z.el.classList.remove('engaged', 'firing');
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    this.updateTouching();
  }

  onZoneMove(control, e) {
    const z = this.zones[control];
    if (z.pointer !== e.pointerId) return;
    if (!this.isActive()) { this.clearPointers(); return; }
    const dx = e.clientX - z.cx, dy = e.clientY - z.cy;
    this.adapter.move(e.pointerId, dx, dy);
    const len = Math.hypot(dx, dy);
    const s = len > z.radius ? z.radius / len : 1;
    z.thumb.style.transform = `translate(calc(-50% + ${dx * s}px), calc(-50% + ${dy * s}px))`;
    if (control === 'aim') z.el.classList.toggle('firing', this.adapter.isHoldFiring());
    e.preventDefault();
  }

  onZoneUp(control, e) {
    const z = this.zones[control];
    if (z.pointer !== e.pointerId) return;
    const dx = e.clientX - z.cx, dy = e.clientY - z.cy;
    if (!this.isActive() || this.game.state !== 'play') this.adapter.cancel(e.pointerId);
    else this.adapter.end(e.pointerId, dx, dy, e.timeStamp);
    this.finishZone(control);
    e.preventDefault();
  }

  onZoneCancel(control, e) {
    const z = this.zones[control];
    if (z.pointer !== e.pointerId) return;
    this.adapter.cancel(e.pointerId);
    this.finishZone(control);
  }

  onZoneLost(control, e) {
    const z = this.zones[control];
    if (z.pointer !== e.pointerId) return;
    this.adapter.cancel(e.pointerId);
    this.finishZone(control);
  }

  // ---- mine and pause buttons -----------------------------------------------
  onMineDown(e) {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    if (e.button !== 0) return;
    if (!this.isActive()) return;
    if (this.game.state !== 'play') return;
    if (!this.player0()) return;
    if (this.minePointer !== null) return;
    this.adapter.pressMine();
    this.minePointer = e.pointerId;
    this.mineEl.classList.add('engaged');
    try {
      this.mineEl.setPointerCapture(e.pointerId);
    } catch (err) { /* press still counts */ }
    e.preventDefault();
    e.stopPropagation();
    this.updateTouching();
  }

  onMineUp(e) {
    if (this.minePointer !== e.pointerId) return;
    const id = this.minePointer;
    this.minePointer = null;
    this.mineEl.classList.remove('engaged');
    try {
      if (this.mineEl.hasPointerCapture && this.mineEl.hasPointerCapture(id)) this.mineEl.releasePointerCapture(id);
    } catch (err) { /* capture may already be gone */ }
    this.updateTouching();
  }

  onPauseDown(e) {
    if (e.button !== 0) return;
    if (!this.isActive()) return;
    e.preventDefault();
    e.stopPropagation();
    this.game.pause();
  }
}
