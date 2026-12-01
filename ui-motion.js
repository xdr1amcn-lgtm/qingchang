/* One interruptible motion language for state changes. Live metric refreshes
   deliberately bypass this module and only update text. */
window.QingchangMotion = (() => {
  const EASE_APPLE = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const EASE_EXIT = 'cubic-bezier(0.4, 0, 1, 1)';
  const EASE_SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
  const DURATION = Object.freeze({
    micro: 110,
    state: 200,
    surfaceIn: 240,
    surfaceOut: 150,
    content: 170,
    exitFallback: 220
  });
  const SELECTORS = [
    '.d-sidebar .nav-link.is-active',
    '.workflow-phases .active',
    '.role-switch .active',
    '.settings-tabs .is-active',
    '.optimization-tabs .optimization-tab.is-active',
    '.account-view-tabs:not(.rental-view-tabs) button.active',
    '.rental-view-tabs button.active',
    '.quick-filter button.is-active'
  ];
  const CHOICE_CARDS = '.quick-mode-option,.rental-settlement-method,.accounting-rental-mode-option,.agreement-checks label';
  const markers = new Map();
  const markerRuns = new Map();
  const nodeAnimations = new WeakMap();
  const exitStates = new WeakMap();
  const shakeStates = new WeakMap();

  const reduced = () => {
    try {
      return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    } catch (_) {
      return false;
    }
  };
  const canAnimate = node => !!node?.animate && !reduced();
  const cancelNodeAnimations = (node, subtree = false) => {
    for (const animation of nodeAnimations.get(node) || []) {
      try { animation.cancel(); } catch (_) {}
    }
    nodeAnimations.delete(node);
    try {
      for (const animation of node?.getAnimations?.({ subtree }) || []) {
        try { animation.cancel(); } catch (_) {}
      }
    } catch (_) {}
  };
  const trackAnimation = (node, animation) => {
    if (!node || !animation) return animation;
    const tracked = nodeAnimations.get(node) || [];
    tracked.push(animation);
    nodeAnimations.set(node, tracked);
    const cleanup = () => {
      const current = nodeAnimations.get(node);
      if (!current) return;
      const next = current.filter(item => item !== animation);
      if (next.length) nodeAnimations.set(node, next);
      else nodeAnimations.delete(node);
    };
    animation.finished?.then(cleanup, cleanup);
    return animation;
  };
  const animate = (node, frames, options = {}) => {
    if (!node || !canAnimate(node)) return null;
    const animation = node.animate(frames, {
      duration: DURATION.state,
      easing: EASE_APPLE,
      fill: 'both',
      ...options
    });
    return trackAnimation(node, animation);
  };

  function enterSurface(node, options = {}) {
    if (!node) return;
    cancelNodeAnimations(node);
    node.classList.remove('is-leaving');
    const surface = options.surface || node.querySelector('.qc-dialog,.modal,.quick-image-viewer');
    if (!canAnimate(node)) {
      node.classList.add('is-entered');
      surface?.classList.add('is-entered');
      return;
    }
    const panel = surface && surface !== node
      ? animate(surface, [
          { opacity: 0, transform: 'translateY(6px) scale(.96)' },
          { opacity: 1, transform: 'translateY(0) scale(1)' }
        ], { duration: options.duration || 220, easing: EASE_APPLE })
      : null;
    const fromY = Number(options.fromY) || -5;
    const fromScale = options.fromScale == null ? .98 : Number(options.fromScale);
    const overlay = animate(node, surface === node
      ? [
          { opacity: 0, transform: `translateY(${fromY}px) scale(${fromScale})` },
          { opacity: 1, transform: 'translateY(0) scale(1)' }
        ]
      : [
          { opacity: 0 },
          { opacity: 1 }
        ], { duration: surface === node ? options.duration || 210 : options.overlayDuration || 180, easing: EASE_APPLE });
    Promise.allSettled([overlay?.finished, panel?.finished].filter(Boolean)).then(() => {
      if (!node.isConnected) return;
      node.classList.add('is-entered');
      overlay?.cancel();
      panel?.cancel();
    });
  }

  function animateExit(node, onDone, options = {}) {
    if (!node) {
      try { onDone?.(); } catch (_) {}
      return Promise.resolve();
    }
    const existing = exitStates.get(node);
    if (existing) return existing.promise;
    let finish;
    const state = {
      done: false,
      timeout: null,
      animations: [],
      finish: null,
      promise: new Promise(resolve => { finish = resolve; })
    };
    state.finish = finish;
    const complete = () => {
      if (state.done) return;
      state.done = true;
      clearTimeout(state.timeout);
      for (const animation of state.animations) {
        try { animation.cancel(); } catch (_) {}
      }
      node.classList.remove('is-leaving');
      exitStates.delete(node);
      try { onDone?.(); } catch (_) {}
      finish();
    };
    exitStates.set(node, state);
    node.classList.remove('is-entered');
    node.classList.add('is-leaving');
    node.setAttribute('aria-hidden', 'true');
    node.style.pointerEvents = 'none';
    if (!canAnimate(node)) {
      queueMicrotask(complete);
      return state.promise;
    }
    cancelNodeAnimations(node, true);
    const surface = node.querySelector('.qc-dialog,.modal,.quick-image-viewer');
    const duration = Math.max(1, Number(options.duration) || DURATION.surfaceOut);
    const exitY = Number(options.translateY) || 0;
    const overlay = animate(node, [
      { opacity: 1, transform: 'translateY(0)' },
      { opacity: 0, transform: `translateY(${exitY}px)` }
    ], { duration, easing: EASE_EXIT });
    const panel = surface && surface !== node
      ? animate(surface, [
          { opacity: 1, transform: 'translateY(0) scale(1)' },
          { opacity: 1, transform: 'translateY(0) scale(.97)' }
        ], { duration, easing: EASE_EXIT })
      : null;
    state.animations = [overlay, panel].filter(Boolean);
    state.timeout = setTimeout(complete, Math.max(DURATION.exitFallback, duration + 70));
    Promise.allSettled(state.animations.map(animation => animation.finished)).then(complete);
    return state.promise;
  }

  function cancelExit(node) {
    const state = exitStates.get(node);
    if (!state) return false;
    state.done = true;
    clearTimeout(state.timeout);
    for (const animation of state.animations) {
      try { animation.cancel(); } catch (_) {}
    }
    exitStates.delete(node);
    node.classList.remove('is-leaving');
    node.removeAttribute('aria-hidden');
    node.style.pointerEvents = '';
    state.finish?.();
    return true;
  }

  function snapshot() {
    return SELECTORS.map(selector => {
      const node = document.querySelector(selector);
      return node
        ? { selector, rect: node.getBoundingClientRect(), text: node.textContent || '' }
        : { selector, rect: null, text: '' };
    });
  }

  function hideIndicator(node) {
    if (!node) return;
    node.classList.add('q-marker-moving');
  }

  function showIndicator(node) {
    if (!node) return;
    node.classList.remove('q-marker-moving');
  }

  function markerBox(rect, tab) {
    return {
      left: rect.left,
      top: tab ? rect.bottom - 3 : rect.top + 8,
      width: tab ? rect.width : 3,
      height: tab ? 3 : Math.max(1, rect.height - 16)
    };
  }

  function moveMarker(previous, selector) {
    const current = document.querySelector(selector);
    const runId = (markerRuns.get(selector) || 0) + 1;
    markerRuns.set(selector, runId);
    if (!current) {
      markers.get(selector)?.remove();
      markers.delete(selector);
      return;
    }
    const currentRect = current.getBoundingClientRect();
    if (!currentRect.width || !currentRect.height) {
      markers.get(selector)?.remove();
      markers.delete(selector);
      return;
    }
    let marker = markers.get(selector);
    if (!marker?.isConnected) {
      marker = document.createElement('i');
      marker.className = 'q-motion-marker';
      marker.setAttribute('aria-hidden', 'true');
      marker.dataset.motionSelector = selector;
      document.body.append(marker);
      markers.set(selector, marker);
    }
    const tab = !selector.includes('.d-sidebar');
    const targetBox = markerBox(currentRect, tab);
    const previousMarkerRect = marker.getBoundingClientRect();
    const sourceBox = previousMarkerRect.width
      ? previousMarkerRect
      : markerBox(previous?.rect || currentRect, tab);
    cancelNodeAnimations(marker);
    Object.assign(marker.style, {
      left: `${targetBox.left}px`,
      top: `${targetBox.top}px`,
      width: `${targetBox.width}px`,
      height: `${targetBox.height}px`
    });
    const dx = sourceBox.left - targetBox.left;
    const dy = sourceBox.top - targetBox.top;
    const sx = sourceBox.width / Math.max(1, targetBox.width);
    const sy = sourceBox.height / Math.max(1, targetBox.height);
    hideIndicator(current);
    if (!canAnimate(marker) || (Math.abs(dx) < .5 && Math.abs(dy) < .5 && Math.abs(sx - 1) < .01 && Math.abs(sy - 1) < .01)) {
      requestAnimationFrame(() => {
        if (markerRuns.get(selector) !== runId) return;
        marker.remove();
        markers.delete(selector);
        showIndicator(current);
      });
      return;
    }
    const animation = animate(marker, [
      { transform: `translate(${dx}px,${dy}px) scale(${sx},${sy})` },
      { transform: 'translate(0,0) scale(1,1)' }
    ], { duration: DURATION.state, easing: EASE_APPLE });
    animation?.finished.catch(() => {}).finally(() => {
      if (markerRuns.get(selector) !== runId) return;
      marker.remove();
      markers.delete(selector);
      showIndicator(current);
    });
  }

  function enter(previous, selector, options = {}) {
    const content = document.querySelector(selector);
    if (content) {
      cancelNodeAnimations(content);
      content.classList.remove('is-leaving');
      if (canAnimate(content)) {
        const horizontal = options.axis === 'x';
        const distance = Math.abs(Number(options.distance) || 4);
        const direction = Number(options.direction) < 0 ? -1 : 1;
        const from = horizontal
          ? `translateX(${distance * direction}px)`
          : 'translateY(4px)';
        animate(content, [
          { opacity: .72, transform: from },
          { opacity: 1, transform: horizontal ? 'translateX(0)' : 'translateY(0)' }
        ], { duration: horizontal ? 190 : DURATION.content, easing: EASE_APPLE });
      }
    }
    for (const item of previous || []) {
      const current = document.querySelector(item.selector);
      if (!current || current.textContent === item.text) continue;
      moveMarker(item, item.selector);
    }
  }

  function confirm(selectorOrNode, options = {}) {
    const node = typeof selectorOrNode === 'string'
      ? document.querySelector(selectorOrNode)
      : selectorOrNode;
    if (!node || !canAnimate(node)) return;
    cancelNodeAnimations(node);
    animate(node, [
      {
        boxShadow: options.shadow || '0 0 0 3px #2869e850',
        backgroundColor: options.background || '#edf3ff'
      },
      { backgroundColor: options.endBackground || 'rgba(255,255,255,0)' },
      { boxShadow: '0 0 0 0 transparent' }
    ], { duration: 350, easing: EASE_APPLE });
  }

  function shakeError(node) {
    if (!node || typeof node !== 'object') return;
    node.classList.add('has-error');
    try {
      node.scrollIntoView?.({
        block: 'center',
        behavior: reduced() ? 'auto' : 'smooth'
      });
    } catch (_) {}
    if (!canAnimate(node)) {
      queueMicrotask(() => node.focus?.({ preventScroll: true }));
      return;
    }
    const old = shakeStates.get(node);
    try { old?.cancel(); } catch (_) {}
    const animation = node.animate([
      { transform: 'translateX(0)' },
      { transform: 'translateX(-4px)' },
      { transform: 'translateX(4px)' },
      { transform: 'translateX(-2px)' },
      { transform: 'translateX(0)' }
    ], { duration: 220, easing: EASE_APPLE });
    shakeStates.set(node, animation);
    animation.finished.catch(() => {}).finally(() => {
      if (shakeStates.get(node) === animation) shakeStates.delete(node);
    });
    node.focus?.({ preventScroll: true });
  }

  function copySuccess(node) {
    if (!node || !canAnimate(node)) return;
    cancelNodeAnimations(node);
    animate(node, [
      { transform: 'scale(1)' },
      { transform: 'scale(.94)' },
      { transform: 'scale(1.03)' },
      { transform: 'scale(1)' }
    ], { duration: 140, easing: EASE_SPRING });
  }

  function valuePulse(node) {
    if (!node || !canAnimate(node)) return;
    cancelNodeAnimations(node);
    animate(node, [
      { backgroundColor: 'rgba(36,92,232,0)', transform: 'scale(1)' },
      { backgroundColor: 'rgba(36,92,232,.10)', transform: 'scale(1.018)' },
      { backgroundColor: 'rgba(36,92,232,0)', transform: 'scale(1)' }
    ], { duration: 160, easing: EASE_APPLE });
  }

  function settle(node, options = {}) {
    if (!node) return null;
    cancelNodeAnimations(node);
    return animate(node, [
      { opacity: 0, transform: `translateY(${Number(options.fromY) || 6}px)` },
      { opacity: 1, transform: 'translateY(0)' }
    ], {
      duration: options.duration || DURATION.state,
      delay: Math.max(0, Number(options.delay) || 0),
      easing: EASE_APPLE
    });
  }

  function springPop(node) {
    if (!node) return null;
    cancelNodeAnimations(node);
    return animate(node, [
      { transform: 'scale(.78)' },
      { transform: 'scale(1.12)' },
      { transform: 'scale(1)' }
    ], { duration: DURATION.state, easing: EASE_SPRING });
  }

  function syncChoiceStates(root = document) {
    for (const card of root.querySelectorAll?.(CHOICE_CARDS) || []) {
      const input = card.querySelector?.('input[type="radio"],input[type="checkbox"]');
      card.classList.toggle('is-selected', !!input?.checked && !input.disabled);
    }
  }

  async function action(event, handler) {
    const button = event.target.closest?.('button');
    if (button?.dataset.motionPending) return undefined;
    if (button) button.dataset.motionPending = 'true';
    const timer = setTimeout(() => {
      if (!button?.isConnected) return;
      button.classList.add('q-action-pending');
      button.setAttribute('aria-busy', 'true');
    }, 180);
    try {
      return await handler(event);
    } finally {
      clearTimeout(timer);
      if (button) {
        delete button.dataset.motionPending;
        button.classList.remove('q-action-pending');
        button.removeAttribute('aria-busy');
      }
    }
  }

  document.addEventListener?.('change', event => {
    if (!event.target?.matches?.('input[type="radio"],input[type="checkbox"]')) return;
    syncChoiceStates(event.target.closest?.('form,.modal,.agreement-checks') || document);
  });

  return {
    DURATION,
    EASE_APPLE,
    EASE_EXIT,
    EASE_SPRING,
    reduced,
    snapshot,
    enter,
    enterSurface,
    animateExit,
    cancelExit,
    confirm,
    shakeError,
    copySuccess,
    valuePulse,
    settle,
    springPop,
    syncChoiceStates,
    action
  };
})();
