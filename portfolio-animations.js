(function () {
  const revealTargets = new Set();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let revealObserver = null;
  let mutationObserver = null;
  let listenersBound = false;
  let lastScrollY = window.scrollY || window.pageYOffset || 0;
  let scrollDirection = 'down';
  let scrollSweepPending = false;

  function isInViewport(target) {
    if (!target || !target.isConnected || target.closest('[hidden]')) return false;
    const rect = target.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    return rect.top < window.innerHeight * 0.94 && rect.bottom > window.innerHeight * 0.04;
  }

  function revealNow(target) {
    if (!target || target.classList.contains('is-revealed')) return;
    target.classList.add('is-revealed', 'is-visible');
  }

  function resetTarget(target, rect) {
    if (!target) return;
    if (target.dataset.revealMode === 'vertical' && rect) {
      if (rect.top >= window.innerHeight * 0.5) {
        target.dataset.revealDir = 'from-bottom';
      } else if (rect.bottom <= window.innerHeight * 0.5) {
        target.dataset.revealDir = 'from-top';
      } else {
        target.dataset.revealDir = scrollDirection === 'up' ? 'from-top' : 'from-bottom';
      }
    }
    target.classList.remove('is-revealed', 'is-visible');
  }

  function applyDirectionClasses(target, direction) {
    target.classList.remove('reveal-left', 'reveal-right', 'reveal-up', 'reveal-down', 'reveal-scale');
    if (direction === 'left') {
      target.dataset.revealMode = 'horizontal';
      target.dataset.reveal = 'left';
      target.classList.add('reveal-left');
    } else if (direction === 'right') {
      target.dataset.revealMode = 'horizontal';
      target.dataset.reveal = 'right';
      target.classList.add('reveal-right');
    } else if (direction === 'scale') {
      target.dataset.revealMode = 'scale';
      target.dataset.reveal = 'scale';
      target.classList.add('reveal-scale');
    } else {
      target.dataset.revealMode = 'vertical';
      target.dataset.reveal = 'up';
      const rect = target.getBoundingClientRect();
      target.dataset.revealDir = rect.bottom <= 0 ? 'from-top' : 'from-bottom';
      target.classList.add('reveal-up');
    }
  }

  function setReveal(target, direction, delay) {
    if (!target || target.closest('dialog')) return;
    const alreadyRegistered = revealTargets.has(target);
    if (!alreadyRegistered) {
      revealTargets.add(target);
      applyDirectionClasses(target, direction);
      target.style.setProperty('--reveal-delay', `${delay || 0}ms`);
    }
    if (revealObserver) {
      if (!alreadyRegistered) revealObserver.observe(target);
      if (isInViewport(target)) {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => revealNow(target));
        });
      }
    }
  }

  function setGroup(nodes, directionForIndex, delayForIndex) {
    nodes.forEach((node, index) => {
      setReveal(node, directionForIndex(index), delayForIndex(index));
    });
  }

  function setAlternatingHorizontal(nodes, selector, delayStep) {
    const groups = new Map();
    nodes.forEach((node) => {
      if (node.parentElement && !groups.has(node.parentElement)) {
        groups.set(node.parentElement, []);
      }
    });
    groups.forEach((group, parent) => {
      group.push(...[...parent.children].filter((child) => child.matches(selector)));
      group.forEach((node, index) => {
        setReveal(node, index % 2 === 0 ? 'left' : 'right', Math.min(index * delayStep, 360));
      });
    });
  }

  function setStaggeredVertical(nodes, selector, delayStep) {
    const groups = new Map();
    nodes.forEach((node) => {
      if (node.parentElement && !groups.has(node.parentElement)) {
        groups.set(node.parentElement, []);
      }
    });
    groups.forEach((group, parent) => {
      group.push(...[...parent.children].filter((child) => child.matches(selector)));
      group.forEach((node, index) => {
        setReveal(node, 'up', Math.min(index * delayStep, 360));
      });
    });
  }

  function revealHeading(heading, direction) {
    const parts = [
      heading.querySelector('.eyebrow'),
      heading.querySelector('h2'),
      heading.querySelector('.section-subtitle')
    ].filter(Boolean);
    setGroup(parts, (index) => (index === 0 ? direction : 'up'), (index) => index * 90);
  }

  function refreshProjects(container) {
    const grid = container || document.getElementById('projectsGrid');
    if (!grid) return;
    if (reducedMotion.matches || !('IntersectionObserver' in window)) return;
    const cards = [...grid.querySelectorAll('.project-card')];
    let visibleIndex = 0;
    cards.forEach((card) => {
      if (card.hidden) {
        card.classList.remove('is-revealed', 'is-visible');
        return;
      }
      const direction = visibleIndex % 2 === 0 ? 'left' : 'right';
      const delay = Math.min(visibleIndex * 115, 345);
      revealTargets.add(card);
      applyDirectionClasses(card, direction);
      card.style.setProperty('--reveal-delay', `${delay}ms`);
      card.classList.remove('is-revealed', 'is-visible');
      if (revealObserver) revealObserver.observe(card);
      if (isInViewport(card)) {
        void card.offsetWidth;
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => revealNow(card));
        });
      }
      visibleIndex += 1;
    });
  }

  function initialize(root) {
    if (reducedMotion.matches || !('IntersectionObserver' in window)) return;
    const scope = root && root.querySelectorAll ? root : document;
    const query = (selector) => [
      ...(scope.matches && scope.matches(selector) ? [scope] : []),
      ...scope.querySelectorAll(selector)
    ];

    query('.hero-copy').forEach((copy) => {
      const parts = copy.querySelectorAll('.hero-top-meta, .hero-kicker, h1, h2, .hero-description, .hero-actions, .hero-links-footer');
      setGroup([...parts], () => 'up', (index) => index * 75);
    });
    query('.hero-stage').forEach((node) => setReveal(node, 'scale', 140));

    query('.section-heading').forEach((node) => revealHeading(node, node.classList.contains('centered') ? 'up' : 'left'));
    query('.about-lead').forEach((node) => setReveal(node, 'left', 90));
    query('.about-details').forEach((node) => setReveal(node, 'right', 150));
    query('.about-tags').forEach((node) => setGroup([...node.children], () => 'up', (index) => index * 70));
    if (scope.parentElement && scope.parentElement.matches('.about-tags')) {
      const siblings = [...scope.parentElement.children];
      setReveal(scope, 'up', Math.max(0, siblings.indexOf(scope)) * 70);
    }

    setStaggeredVertical(query('.skill-card'), '.skill-card', 100);
    query('.skill-card').forEach((card) => {
      const chips = [...card.querySelectorAll('.skill-tech-item')];
      chips.forEach((chip, idx) => chip.style.setProperty('--chip-delay', `${idx * 45}ms`));
    });
    setAlternatingHorizontal(query('.service-card'), '.service-card', 110);
    setAlternatingHorizontal(query('.project-card'), '.project-card', 115);

    setStaggeredVertical(query('.learning-card'), '.learning-card', 105);
    setStaggeredVertical(query('.research-paper-card'), '.research-paper-card', 110);
    setAlternatingHorizontal(query('.dynamic-entry-card:not(.research-paper-card)'), '.dynamic-entry-card:not(.research-paper-card)', 105);
    query('.dynamic-section-cover').forEach((node) => setReveal(node, 'up', 90));
    query('.research-empty-state').forEach((node) => setReveal(node, 'up', 80));
    query('.academic-profiles-bar').forEach((node) => setReveal(node, 'up', 80));
    query('.academic-profile-links').forEach((node) => setGroup([...node.children], () => 'up', (index) => index * 70));

    setStaggeredVertical(query('.experience-item'), '.experience-item', 110);
    setStaggeredVertical(query('.education-item'), '.education-item', 100);

    query('.resume-panel').forEach((node) => setReveal(node, 'up', 0));
    query('.contact-heading').forEach((node) => {
      const heading = node.querySelector('h2');
      const eyebrow = node.querySelector('.eyebrow');
      const copy = node.querySelector('.contact-copy');
      [eyebrow, heading, copy].filter(Boolean).forEach((part, index) => {
        setReveal(part, index === 0 ? 'up' : index === 1 ? 'left' : 'right', index * 85);
      });
    });
    query('.contact-actions').forEach((node) => setReveal(node, 'left', 100));
    query('.contact-profile-card').forEach((node) => setReveal(node, 'right', 150));
    query('.contact-form').forEach((form) => {
      [...form.querySelectorAll('label, input, textarea, button')].forEach((control, index) => {
        control.style.setProperty('--control-delay', `${index * 45}ms`);
      });
    });
    query('.footer-inner').forEach((node) => setReveal(node, 'up', 40));
  }

  function syncScrollDirectionAndSweep() {
    const currentY = window.scrollY || window.pageYOffset || 0;
    if (currentY !== lastScrollY) {
      scrollDirection = currentY > lastScrollY ? 'down' : 'up';
      lastScrollY = currentY;
    }
    if (scrollSweepPending) return;
    scrollSweepPending = true;
    window.requestAnimationFrame(() => {
      scrollSweepPending = false;
      revealTargets.forEach((target) => {
        if (!target.isConnected) return;
        if (!target.classList.contains('is-revealed') && isInViewport(target)) {
          revealNow(target);
        }
      });
    });
  }

  function forgetRemovedTargets(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (revealTargets.has(node) && !node.isConnected) {
      if (revealObserver) revealObserver.unobserve(node);
      revealTargets.delete(node);
    }
    node.querySelectorAll('[data-reveal]').forEach((target) => {
      if (!target.isConnected && revealTargets.has(target)) {
        if (revealObserver) revealObserver.unobserve(target);
        revealTargets.delete(target);
      }
    });
  }

  function clearMotionState() {
    document.documentElement.classList.remove('has-scroll-reveals');
    revealTargets.forEach((target) => {
      target.classList.remove('is-revealed', 'is-visible', 'reveal-left', 'reveal-right', 'reveal-up', 'reveal-down', 'reveal-scale');
      target.removeAttribute('data-reveal');
      target.removeAttribute('data-reveal-mode');
      target.removeAttribute('data-reveal-dir');
      target.style.removeProperty('--reveal-delay');
    });
    if (revealObserver) revealObserver.disconnect();
    revealTargets.clear();
  }

  function enableMotion() {
    if (!('IntersectionObserver' in window)) return;
    if (revealObserver) revealObserver.disconnect();
    revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        const target = entry.target;
        const rect = entry.boundingClientRect;
        if (!entry.isIntersecting || entry.intersectionRatio === 0) {
          resetTarget(target, rect);
          return;
        }
        const tallElement = rect.height > window.innerHeight * 0.75;
        if (entry.intersectionRatio >= 0.06 || tallElement) {
          revealNow(target);
        }
      });
    }, { threshold: [0, 0.08], rootMargin: '0px' });

    document.documentElement.classList.add('has-scroll-reveals');
    initialize(document);
    if (!listenersBound) {
      listenersBound = true;
      window.addEventListener('scroll', syncScrollDirectionAndSweep, { passive: true });
      window.addEventListener('resize', syncScrollDirectionAndSweep, { passive: true });
    }
    window.setTimeout(syncScrollDirectionAndSweep, 220);

    if (mutationObserver) mutationObserver.disconnect();
    mutationObserver = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.removedNodes.forEach(forgetRemovedTargets);
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) initialize(node);
        });
      });
    });
    mutationObserver.observe(document.body, { childList: true, subtree: true });
  }

  document.addEventListener('focusin', (event) => {
    const target = event.target.closest && event.target.closest('[data-reveal]');
    if (target) revealNow(target);
  });

  const onMotionPreferenceChange = (event) => {
    if (event.matches) {
      if (mutationObserver) mutationObserver.disconnect();
      clearMotionState();
    } else {
      enableMotion();
    }
  };
  if (typeof reducedMotion.addEventListener === 'function') {
    reducedMotion.addEventListener('change', onMotionPreferenceChange);
  } else {
    reducedMotion.addListener(onMotionPreferenceChange);
  }

  if (!reducedMotion.matches) enableMotion();

  window.PortfolioAnimations = Object.freeze({
    initialize,
    refreshProjects
  });
})();
