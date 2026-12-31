(function () {
  if (!window.document || !document.body) return;
  if (!document.body.classList.contains('public-portfolio')) return;

  const reducedMotionQuery = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointerQuery = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)');
  const INTERACTIVE_SELECTOR = [
    'a',
    'button',
    '[role="button"]',
    '.project-card',
    '.skill-card',
    '.service-card',
    '.hero-profile',
    '.filter-button',
    '.social-profile-link',
    '.contact-profile-card',
    '.research-paper-card',
    '.experience-item'
  ].join(', ');
  const TEXT_INPUT_SELECTOR = 'input, textarea, select, [contenteditable="true"]';
  const PARTICLE_COLORS = [
    'rgba(29, 78, 216, 0.85)',
    'rgba(37, 99, 235, 0.78)',
    'rgba(15, 118, 110, 0.8)',
    'rgba(59, 130, 246, 0.75)'
  ];

  let layer = null;
  let glow = null;
  let aura = null;
  let dot = null;
  let initialized = false;
  let rafId = null;
  let pointerVisible = false;
  let targetX = window.innerWidth * 0.5;
  let targetY = window.innerHeight * 0.5;
  let auraX = targetX;
  let auraY = targetY;
  let glowX = targetX;
  let glowY = targetY;
  let lastTrailX = -999;
  let lastTrailY = -999;
  let lastTrailTime = 0;
  let lastTouchTrailTime = 0;
  let activeParticles = 0;
  const MAX_PARTICLES = 44;

  function isReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function hasFinePointer() {
    return Boolean(finePointerQuery && finePointerQuery.matches);
  }

  function ensureLayer() {
    if (layer && layer.isConnected) return layer;
    layer = document.createElement('div');
    layer.className = 'pointer-fx-layer';
    layer.setAttribute('aria-hidden', 'true');

    glow = document.createElement('div');
    glow.className = 'pointer-fx-glow';

    aura = document.createElement('div');
    aura.className = 'pointer-fx-aura';

    dot = document.createElement('div');
    dot.className = 'pointer-fx-dot';

    layer.append(glow, aura, dot);
    document.body.append(layer);
    return layer;
  }

  function setCursorVisibility(visible) {
    pointerVisible = visible;
    if (!layer) return;
    layer.classList.toggle('is-active', visible && hasFinePointer());
  }

  function animateCursor() {
    rafId = null;
    if (!pointerVisible || !aura || !dot || !glow) return;

    const dxA = targetX - auraX;
    const dyA = targetY - auraY;
    auraX += dxA * 0.17;
    auraY += dyA * 0.17;

    const dxG = targetX - glowX;
    const dyG = targetY - glowY;
    glowX += dxG * 0.085;
    glowY += dyG * 0.085;

    dot.style.transform = `translate3d(${targetX}px, ${targetY}px, 0) translate(-50%, -50%)`;
    aura.style.transform = `translate3d(${auraX}px, ${auraY}px, 0) translate(-50%, -50%)`;
    glow.style.transform = `translate3d(${glowX}px, ${glowY}px, 0) translate(-50%, -50%)`;

    if (
      Math.abs(dxA) > 0.12 ||
      Math.abs(dyA) > 0.12 ||
      Math.abs(dxG) > 0.25 ||
      Math.abs(dyG) > 0.25
    ) {
      rafId = window.requestAnimationFrame(animateCursor);
    }
  }

  function scheduleCursorFrame() {
    if (rafId !== null) return;
    rafId = window.requestAnimationFrame(animateCursor);
  }

  function spawnRipple(x, y, isTouch) {
    if (isReducedMotion() || !layer) return;
    const ripple = document.createElement('span');
    ripple.className = `pointer-fx-ripple${isTouch ? ' is-touch' : ''}`;
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    layer.append(ripple);

    const inner = document.createElement('span');
    inner.className = `pointer-fx-ripple-inner${isTouch ? ' is-touch' : ''}`;
    inner.style.left = `${x}px`;
    inner.style.top = `${y}px`;
    layer.append(inner);

    const cleanupMs = isTouch ? 720 : 620;
    window.setTimeout(() => {
      ripple.remove();
      inner.remove();
    }, cleanupMs);
  }

  function spawnBurst(x, y, count) {
    if (isReducedMotion() || !layer) return;
    const total = Math.min(count, Math.max(0, MAX_PARTICLES - activeParticles));
    for (let i = 0; i < total; i += 1) {
      const spark = document.createElement('span');
      spark.className = 'pointer-fx-spark';
      const angle = (Math.PI * 2 * i) / Math.max(1, total) + (Math.random() - 0.5) * 0.45;
      const dist = 20 + Math.random() * 28;
      const size = 4 + Math.random() * 4;
      spark.style.left = `${x}px`;
      spark.style.top = `${y}px`;
      spark.style.width = `${size}px`;
      spark.style.height = `${size}px`;
      spark.style.background = PARTICLE_COLORS[i % PARTICLE_COLORS.length];
      spark.style.setProperty('--fx-tx', `${Math.cos(angle) * dist}px`);
      spark.style.setProperty('--fx-ty', `${Math.sin(angle) * dist}px`);
      activeParticles += 1;
      layer.append(spark);
      window.setTimeout(() => {
        spark.remove();
        activeParticles = Math.max(0, activeParticles - 1);
      }, 560);
    }
  }

  function spawnTrailOrb(x, y, isTouch) {
    if (isReducedMotion() || !layer || activeParticles >= MAX_PARTICLES) return;
    const orb = document.createElement('span');
    orb.className = `pointer-fx-trail${isTouch ? ' is-touch' : ''}`;
    const size = isTouch ? 9 + Math.random() * 6 : 5 + Math.random() * 5;
    orb.style.left = `${x}px`;
    orb.style.top = `${y}px`;
    orb.style.width = `${size}px`;
    orb.style.height = `${size}px`;
    const color = PARTICLE_COLORS[Math.floor(Math.random() * PARTICLE_COLORS.length)];
    orb.style.background = color;
    activeParticles += 1;
    layer.append(orb);
    window.setTimeout(() => {
      orb.remove();
      activeParticles = Math.max(0, activeParticles - 1);
    }, isTouch ? 580 : 480);
  }

  function updateHoverState(target) {
    if (!layer || !target || typeof target.closest !== 'function') return;
    const inTextField = Boolean(target.closest(TEXT_INPUT_SELECTOR));
    const onInteractive = !inTextField && Boolean(target.closest(INTERACTIVE_SELECTOR));
    layer.classList.toggle('is-text', inTextField);
    layer.classList.toggle('is-hovering', onInteractive);
  }

  function onPointerMove(event) {
    if (isReducedMotion() || event.pointerType !== 'mouse' || !hasFinePointer()) return;
    ensureLayer();
    targetX = event.clientX;
    targetY = event.clientY;
    if (!pointerVisible) {
      auraX = targetX;
      auraY = targetY;
      glowX = targetX;
      glowY = targetY;
      setCursorVisibility(true);
    }
    updateHoverState(event.target);
    scheduleCursorFrame();

    const now = performance.now();
    const movedDist = Math.hypot(targetX - lastTrailX, targetY - lastTrailY);
    if (movedDist > 22 && now - lastTrailTime > 38) {
      lastTrailX = targetX;
      lastTrailY = targetY;
      lastTrailTime = now;
      spawnTrailOrb(targetX, targetY, false);
    }
  }

  function onPointerDown(event) {
    if (isReducedMotion()) return;
    ensureLayer();
    const isTouch = event.pointerType === 'touch' || event.pointerType === 'pen';
    const x = event.clientX;
    const y = event.clientY;
    if (isTouch) {
      setCursorVisibility(false);
      spawnRipple(x, y, true);
      spawnBurst(x, y, 8);
      return;
    }
    if (hasFinePointer()) {
      layer.classList.add('is-pressed');
      spawnRipple(x, y, false);
      spawnBurst(x, y, 7);
    }
  }

  function onPointerUp() {
    if (layer) layer.classList.remove('is-pressed');
  }

  function onTouchMove(event) {
    if (isReducedMotion() || !event.touches || !event.touches.length) return;
    const now = performance.now();
    if (now - lastTouchTrailTime < 46) return;
    lastTouchTrailTime = now;
    ensureLayer();
    const touch = event.touches[0];
    spawnTrailOrb(touch.clientX, touch.clientY, true);
  }

  function onMouseLeave() {
    setCursorVisibility(false);
  }

  function onBlur() {
    setCursorVisibility(false);
    if (layer) layer.classList.remove('is-pressed', 'is-hovering');
  }

  function bind() {
    if (initialized) return;
    initialized = true;
    ensureLayer();
    document.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('pointerup', onPointerUp, { passive: true });
    document.addEventListener('pointercancel', onPointerUp, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', onMouseLeave);
    window.addEventListener('blur', onBlur);
  }

  function unbind() {
    if (!initialized) return;
    initialized = false;
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerdown', onPointerDown);
    document.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('pointercancel', onPointerUp);
    document.removeEventListener('touchmove', onTouchMove);
    document.documentElement.removeEventListener('mouseleave', onMouseLeave);
    window.removeEventListener('blur', onBlur);
    if (layer) {
      layer.remove();
      layer = null;
      glow = null;
      aura = null;
      dot = null;
    }
  }

  if (!isReducedMotion()) bind();

  if (reducedMotionQuery) {
    const handleMotionChange = (e) => {
      if (e.matches) unbind();
      else bind();
    };
    if (typeof reducedMotionQuery.addEventListener === 'function') {
      reducedMotionQuery.addEventListener('change', handleMotionChange);
    } else if (typeof reducedMotionQuery.addListener === 'function') {
      reducedMotionQuery.addListener(handleMotionChange);
    }
  }
})();
