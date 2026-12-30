(() => {
  'use strict';

  const NAV_DIR_KEY = 'planificador-nav-dir';
  const modalTimers = new WeakMap();
  const modalFrames = new WeakMap();
  const popoverTimers = new WeakMap();
  const backdropTimers = new WeakMap();
  const drawerFrames = new WeakMap();
  let isNavigating = false;
  let navTimer = null;

  function cancelFramePair(map, el) {
    const pair = map.get(el);
    if (!pair) return;
    if (pair.f1) cancelAnimationFrame(pair.f1);
    if (pair.f2) cancelAnimationFrame(pair.f2);
    map.delete(el);
  }

  function scheduleAfterPaint(map, el, fn) {
    cancelFramePair(map, el);
    const pair = { f1: 0, f2: 0 };
    pair.f1 = requestAnimationFrame(() => {
      pair.f1 = 0;
      pair.f2 = requestAnimationFrame(() => {
        pair.f2 = 0;
        map.delete(el);
        fn();
      });
    });
    map.set(el, pair);
  }

  function prefersReducedMotion() {
    return false;
  }

  /* ===========================
     Modales con entrada y salida suaves
     =========================== */
  function isModalOpen(el) {
    if (!el) return false;
    if (el.dataset.open === 'true') return true;
    if (el.dataset.open === 'false') return false;
    return !el.hidden;
  }

  function openModal(el) {
    if (!el) return;
    const prev = modalTimers.get(el);
    if (prev) {
      clearTimeout(prev);
      modalTimers.delete(el);
    }
    cancelFramePair(modalFrames, el);

    el.dataset.open = 'true';
    el.classList.remove('is-closing');
    el.hidden = false;

    if (prefersReducedMotion()) {
      el.classList.add('is-open');
      return;
    }

    scheduleAfterPaint(modalFrames, el, () => {
      if (el.dataset.open !== 'true') return;
      el.classList.add('is-open');
    });
  }

  function closeModal(el, onClosed) {
    if (!el) {
      if (typeof onClosed === 'function') onClosed();
      return;
    }

    const prev = modalTimers.get(el);
    if (prev) {
      clearTimeout(prev);
      modalTimers.delete(el);
    }
    cancelFramePair(modalFrames, el);

    el.dataset.open = 'false';

    if (el.hidden || prefersReducedMotion()) {
      el.classList.remove('is-open', 'is-closing');
      el.hidden = true;
      if (typeof onClosed === 'function') onClosed();
      return;
    }

    el.classList.remove('is-open');
    el.classList.add('is-closing');

    const timer = setTimeout(() => {
      modalTimers.delete(el);
      if (el.dataset.open === 'true') return;
      el.hidden = true;
      el.classList.remove('is-closing');
      if (typeof onClosed === 'function') onClosed();
    }, 260);
    modalTimers.set(el, timer);
  }

  /* ===========================
     Popovers (Compartir / Descargar)
     =========================== */
  function isPopoverOpen(popEl) {
    if (!popEl) return false;
    if (popEl.dataset.open === 'true') return true;
    if (popEl.dataset.open === 'false') return false;
    return !popEl.hidden;
  }

  function setPopoverOpen(popEl, btnEl, open) {
    if (!popEl) return;
    const prev = popoverTimers.get(popEl);
    if (prev) {
      clearTimeout(prev);
      popoverTimers.delete(popEl);
    }

    if (btnEl) btnEl.setAttribute('aria-expanded', String(Boolean(open)));

    if (open) {
      popEl.dataset.open = 'true';
      popEl.classList.remove('is-closing');
      popEl.hidden = false;
      if (prefersReducedMotion()) {
        popEl.classList.add('is-open');
        return;
      }
      void popEl.offsetWidth;
      popEl.classList.add('is-open');
    } else {
      popEl.dataset.open = 'false';
      if (popEl.hidden || prefersReducedMotion()) {
        popEl.classList.remove('is-open', 'is-closing');
        popEl.hidden = true;
        return;
      }
      popEl.classList.remove('is-open');
      popEl.classList.add('is-closing');
      const timer = setTimeout(() => {
        popoverTimers.delete(popEl);
        if (popEl.dataset.open === 'true') return;
        popEl.hidden = true;
        popEl.classList.remove('is-closing');
      }, 170);
      popoverTimers.set(popEl, timer);
    }
  }

  /* ===========================
     Menú lateral + backdrop sincronizado
     =========================== */
  function isDrawerOpen(drawerEl) {
    if (!drawerEl) return false;
    if (drawerEl.dataset.open === 'true') return true;
    if (drawerEl.dataset.open === 'false') return false;
    return drawerEl.classList.contains('open');
  }

  function setDrawerOpen(drawerEl, backdropEl, toggleBtn, open) {
    if (!drawerEl || !backdropEl) return;
    const prev = backdropTimers.get(backdropEl);
    if (prev) {
      clearTimeout(prev);
      backdropTimers.delete(backdropEl);
    }
    cancelFramePair(drawerFrames, drawerEl);

    const willOpen = Boolean(open);
    drawerEl.dataset.open = String(willOpen);
    drawerEl.setAttribute('aria-hidden', String(!willOpen));
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', String(willOpen));

    if (willOpen) {
      backdropEl.hidden = false;
      if (prefersReducedMotion()) {
        drawerEl.classList.add('open');
        backdropEl.classList.add('is-open');
        return;
      }
      scheduleAfterPaint(drawerFrames, drawerEl, () => {
        if (drawerEl.dataset.open !== 'true') return;
        drawerEl.classList.add('open');
        backdropEl.classList.add('is-open');
      });
    } else {
      drawerEl.classList.remove('open');
      backdropEl.classList.remove('is-open');
      if (backdropEl.hidden || prefersReducedMotion()) {
        backdropEl.hidden = true;
        return;
      }
      const timer = setTimeout(() => {
        backdropTimers.delete(backdropEl);
        if (drawerEl.dataset.open === 'true') return;
        backdropEl.hidden = true;
      }, 340);
      backdropTimers.set(backdropEl, timer);
    }
  }

  /* ===========================
     Transiciones de cámara entre páginas (Inicio <-> Malla <-> Horario)
     =========================== */
  function isHomePath(pathname) {
    const clean = String(pathname || '').toLowerCase();
    return clean === '' || clean === '/' || clean.endsWith('/index.html') || clean === 'index.html' || /\/$/.test(clean);
  }

  function resolveNavDirection(targetUrl) {
    const fromHome = isHomePath(window.location.pathname);
    const toHome = isHomePath(targetUrl.pathname);
    if (toHome && !fromHome) return 'zoom-out';
    if (fromHome && !toHome) return 'zoom-in';
    return 'switch';
  }

  function resetPageTransitionState(fromBfcache = false) {
    isNavigating = false;
    if (navTimer) {
      clearTimeout(navTimer);
      navTimer = null;
    }
    document.body.classList.remove(
      'is-page-leaving',
      'is-leaving-zoom-out',
      'is-leaving-zoom-in',
      'is-leaving-switch'
    );
    document.querySelectorAll('.option-card.is-launching').forEach(el => {
      el.classList.remove('is-launching');
    });

    if (fromBfcache) {
      document.documentElement.classList.remove(
        'nav-enter-zoom-out',
        'nav-enter-zoom-in',
        'nav-enter-switch'
      );
      const drawer = document.getElementById('navDrawer');
      const backdrop = document.getElementById('navBackdrop');
      const toggle = document.getElementById('navToggleBtn');
      if (drawer && isDrawerOpen(drawer)) {
        cancelFramePair(drawerFrames, drawer);
        drawer.dataset.open = 'false';
        drawer.classList.remove('open');
        drawer.setAttribute('aria-hidden', 'true');
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
        if (backdrop) {
          backdrop.classList.remove('is-open');
          backdrop.hidden = true;
        }
        document.documentElement.classList.remove('scroll-locked');
        document.body.classList.remove('scroll-locked');
      }
    }
  }

  function isInternalPageLink(anchor) {
    if (!anchor || anchor.tagName !== 'A') return false;
    const rawHref = anchor.getAttribute('href');
    if (!rawHref || rawHref.startsWith('#')) return false;
    if (anchor.hasAttribute('download')) return false;
    if (anchor.target && anchor.target !== '_self') return false;
    if (/^(mailto:|tel:|javascript:|blob:|data:)/i.test(rawHref)) return false;

    try {
      const targetUrl = new URL(anchor.href, window.location.href);
      if (targetUrl.origin !== window.location.origin) return false;
      if (targetUrl.href === window.location.href) return false;
      return true;
    } catch {
      return false;
    }
  }

  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    const anchor = e.target.closest('a[href]');
    if (!isInternalPageLink(anchor)) return;
    if (prefersReducedMotion()) return;

    e.preventDefault();
    if (isNavigating) return;
    isNavigating = true;

    const targetUrl = new URL(anchor.href, window.location.href);
    const dir = resolveNavDirection(targetUrl);

    try {
      sessionStorage.setItem(NAV_DIR_KEY, JSON.stringify({ dir, t: Date.now() }));
    } catch {
      // Ignorar si sessionStorage no está disponible
    }

    const originY = Math.round(window.scrollY + window.innerHeight * 0.5);
    document.documentElement.style.setProperty('--cam-origin-y', `${originY}px`);

    const card = anchor.closest('.option-card');
    if (card) card.classList.add('is-launching');

    const drawer = document.getElementById('navDrawer');
    const backdrop = document.getElementById('navBackdrop');
    const toggle = document.getElementById('navToggleBtn');
    if (dir === 'switch' && drawer && isDrawerOpen(drawer)) {
      setDrawerOpen(drawer, backdrop, toggle, false);
    }

    document.body.classList.add('is-page-leaving', `is-leaving-${dir}`);
    const dest = anchor.href;
    const delay = dir === 'switch' ? 190 : 265;
    navTimer = setTimeout(() => {
      window.location.href = dest;
    }, delay);
  });

  // Limpiar clase de entrada una vez completada la animación inicial
  setTimeout(() => {
    document.documentElement.classList.remove(
      'nav-enter-zoom-out',
      'nav-enter-zoom-in',
      'nav-enter-switch'
    );
  }, 560);

  window.addEventListener('pageshow', e => {
    resetPageTransitionState(Boolean(e && e.persisted));
  });

  window.AppMotion = {
    prefersReducedMotion,
    isModalOpen,
    openModal,
    closeModal,
    isPopoverOpen,
    setPopoverOpen,
    isDrawerOpen,
    setDrawerOpen,
  };
})();
