(() => {
  'use strict';

  const modalTimers = new WeakMap();
  const popoverTimers = new WeakMap();
  const backdropTimers = new WeakMap();
  let isNavigating = false;
  let navTimer = null;

  function prefersReducedMotion() {
    return Boolean(
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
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

    el.dataset.open = 'true';
    el.classList.remove('is-closing');
    el.hidden = false;

    if (prefersReducedMotion()) {
      el.classList.add('is-open');
      return;
    }

    // Forzar cálculo de estilo inicial antes de activar transición
    void el.offsetWidth;
    el.classList.add('is-open');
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
    }, 220);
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
  function setDrawerOpen(drawerEl, backdropEl, toggleBtn, open) {
    if (!drawerEl || !backdropEl) return;
    const prev = backdropTimers.get(backdropEl);
    if (prev) {
      clearTimeout(prev);
      backdropTimers.delete(backdropEl);
    }

    drawerEl.classList.toggle('open', Boolean(open));
    drawerEl.setAttribute('aria-hidden', String(!open));
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', String(Boolean(open)));

    if (open) {
      backdropEl.hidden = false;
      if (prefersReducedMotion()) {
        backdropEl.classList.add('is-open');
        return;
      }
      void backdropEl.offsetWidth;
      backdropEl.classList.add('is-open');
    } else {
      backdropEl.classList.remove('is-open');
      if (backdropEl.hidden || prefersReducedMotion()) {
        backdropEl.hidden = true;
        return;
      }
      const timer = setTimeout(() => {
        backdropTimers.delete(backdropEl);
        if (drawerEl.classList.contains('open')) return;
        backdropEl.hidden = true;
      }, 280);
      backdropTimers.set(backdropEl, timer);
    }
  }

  /* ===========================
     Transiciones suaves entre páginas (Inicio <-> Malla <-> Horario)
     =========================== */
  function resetPageTransitionState(fromBfcache = false) {
    isNavigating = false;
    if (navTimer) {
      clearTimeout(navTimer);
      navTimer = null;
    }
    document.body.classList.remove('is-page-leaving');
    document.querySelectorAll('.option-card.is-launching').forEach(el => {
      el.classList.remove('is-launching');
    });

    if (fromBfcache) {
      const drawer = document.getElementById('navDrawer');
      const backdrop = document.getElementById('navBackdrop');
      const toggle = document.getElementById('navToggleBtn');
      if (drawer && drawer.classList.contains('open')) {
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

    const card = anchor.closest('.option-card');
    if (card) card.classList.add('is-launching');

    const drawer = document.getElementById('navDrawer');
    const backdrop = document.getElementById('navBackdrop');
    const toggle = document.getElementById('navToggleBtn');
    if (drawer && drawer.classList.contains('open')) {
      setDrawerOpen(drawer, backdrop, toggle, false);
    }

    document.body.classList.add('is-page-leaving');
    const dest = anchor.href;
    navTimer = setTimeout(() => {
      window.location.href = dest;
    }, 185);
  });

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
    setDrawerOpen,
  };
})();
