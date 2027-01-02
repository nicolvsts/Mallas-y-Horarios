(() => {
  'use strict';

  const SELECTED_PLAN_KEY = 'malla-selected-plan-v1';
  const CUSTOM_WELCOME_HIDE_KEY = 'malla-civ-1115-custom-welcome-hide-v1';

  const rawCatalog = Array.isArray(window.MALLA_CATALOG) && window.MALLA_CATALOG.length
    ? window.MALLA_CATALOG
    : (window.MALLA_DATA ? [window.MALLA_DATA] : []);
  const opt = window.MallaOptimizer;
  if (!rawCatalog.length || !opt) return;

  const plansCatalog = rawCatalog.map((plan, idx) => {
    const id = plan.id || `plan-${idx + 1}`;
    return {
      ...plan,
      id,
      university: plan.university || 'UTFSM',
      universityFull: plan.universityFull || plan.university || 'UTFSM',
      storageKey: plan.storageKey || `malla-${id}-state-v1`,
      customSavedKey: plan.customSavedKey || `malla-${id}-custom-saved-v1`,
    };
  });
  const plansById = new Map(plansCatalog.map(p => [p.id, p]));

  function loadSelectedPlanId() {
    try {
      const saved = localStorage.getItem(SELECTED_PLAN_KEY);
      if (saved && plansById.has(saved)) return saved;
    } catch {
      // Ignorar si localStorage no está disponible
    }
    return plansCatalog[0].id;
  }

  function saveSelectedPlanId(id) {
    try {
      localStorage.setItem(SELECTED_PLAN_KEY, id);
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  let data = plansById.get(loadSelectedPlanId()) || plansCatalog[0];
  window.MALLA_DATA = data;

  let bySigla = new Map();
  let dependentsMap = new Map();

  function rebuildPlanIndexes() {
    bySigla = new Map(data.courses.map(c => [c.sigla, c]));
    dependentsMap = new Map();
    for (const c of data.courses) dependentsMap.set(c.sigla, new Set());
    for (const c of data.courses) {
      for (const group of c.prereqGroups || []) {
        for (const reqSigla of group) {
          if (dependentsMap.has(reqSigla)) {
            dependentsMap.get(reqSigla).add(c.sigla);
          }
        }
      }
    }
  }

  function hasUsmCredits() {
    return data.courses.some(c => c.usm != null);
  }

  rebuildPlanIndexes();

  let state = loadState();
  let previousUnlocked = new Set();
  let previousApproved = new Set(state.approved);
  let pickerDraft = { university: data.university, career: data.career, planId: data.id };

  const motion = window.AppMotion || {
    prefersReducedMotion: () => false,
    isModalOpen: el => Boolean(el && !el.hidden),
    openModal: el => { if (el) { el.hidden = false; el.classList.add('is-open'); } },
    closeModal: (el, cb) => { if (el) { el.classList.remove('is-open', 'is-closing'); el.hidden = true; } if (cb) cb(); },
    isPopoverOpen: el => Boolean(el && !el.hidden),
    setPopoverOpen: (pop, btn, open) => { if (pop) pop.hidden = !open; if (btn) btn.setAttribute('aria-expanded', String(Boolean(open))); },
    isDrawerOpen: el => Boolean(el && el.classList.contains('open')),
    setDrawerOpen: (drawer, backdrop, btn, open) => {
      if (drawer) { drawer.classList.toggle('open', Boolean(open)); drawer.setAttribute('aria-hidden', String(!open)); }
      if (backdrop) { backdrop.hidden = !open; backdrop.classList.toggle('is-open', Boolean(open)); }
      if (btn) btn.setAttribute('aria-expanded', String(Boolean(open)));
    },
  };

  let customState = {
    active: false,
    approved: [],
    startSemester: 1,
    activeSem: 1,
    maxSct: 35,
    placements: {},
    pinned: [],
    totalSemesters: data.totalSemesters,
    trayCollapsed: true,
    hasGenerated: false,
  };

  let lastAnimatedSiglas = new Set();
  let openNoticeKeys = new Set();
  let moveTargetSigla = null;
  let pendingShare = null;
  let toastTimer = null;
  let isGenerating = false;
  let cachedUniformCardHeight = 148;
  let modeTransitionTimer = null;
  let modeEnterFrame1 = 0;
  let modeEnterFrame2 = 0;
  let modeTransitionToken = 0;
  let trayHideTimer = null;

  /* ===========================
     Persistencia
     =========================== */
  function loadState() {
    try {
      const raw = localStorage.getItem(data.storageKey);
      if (!raw) return { approved: [], creditSystem: 'sct' };
      const parsed = JSON.parse(raw);
      return {
        approved: Array.isArray(parsed.approved) ? parsed.approved.filter(s => bySigla.has(s)) : [],
        creditSystem: parsed.creditSystem === 'usm' && hasUsmCredits() ? 'usm' : 'sct',
      };
    } catch {
      return { approved: [], creditSystem: 'sct' };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(data.storageKey, JSON.stringify(state));
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  function loadSavedCustomPlan() {
    try {
      const raw = localStorage.getItem(data.customSavedKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  function saveCurrentCustomPlan() {
    if (!customState.active) return;
    try {
      const hasAny = Object.keys(customState.placements).length > 0;
      if (!hasAny) {
        localStorage.removeItem(data.customSavedKey);
        showToast('Malla guardada limpiada');
        return;
      }
      const snapshot = {
        approved: [...customState.approved],
        startSemester: customState.startSemester,
        activeSem: customState.activeSem,
        maxSct: customState.maxSct,
        placements: { ...customState.placements },
        pinned: [...customState.pinned],
        totalSemesters: getEffectiveTotalSemesters(),
        hasGenerated: customState.hasGenerated,
      };
      localStorage.setItem(data.customSavedKey, JSON.stringify(snapshot));
      showToast('Malla personalizada guardada');
    } catch {
      showToast('No se pudo guardar en este navegador');
    }
  }

  function isWelcomeHidden() {
    try {
      return localStorage.getItem(CUSTOM_WELCOME_HIDE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function setWelcomeHidden(hide) {
    try {
      if (hide) localStorage.setItem(CUSTOM_WELCOME_HIDE_KEY, '1');
      else localStorage.removeItem(CUSTOM_WELCOME_HIDE_KEY);
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  function cancelModeEnterFrames() {
    if (modeEnterFrame1) {
      cancelAnimationFrame(modeEnterFrame1);
      modeEnterFrame1 = 0;
    }
    if (modeEnterFrame2) {
      cancelAnimationFrame(modeEnterFrame2);
      modeEnterFrame2 = 0;
    }
  }

  function animateModeElementsIn(elements, token) {
    cancelModeEnterFrames();
    const list = elements.filter(Boolean);
    if (!list.length) return;
    if (motion.prefersReducedMotion()) {
      list.forEach(el => el.classList.remove('is-mode-exiting', 'is-mode-preenter'));
      return;
    }
    list.forEach(el => {
      el.classList.remove('is-mode-exiting');
      el.classList.add('is-mode-preenter');
    });
    modeEnterFrame1 = requestAnimationFrame(() => {
      modeEnterFrame1 = 0;
      if (token !== modeTransitionToken) return;
      modeEnterFrame2 = requestAnimationFrame(() => {
        modeEnterFrame2 = 0;
        if (token !== modeTransitionToken) return;
        list.forEach(el => el.classList.remove('is-mode-preenter'));
      });
    });
  }

  function setPendingTrayVisible(visible) {
    const trayEl = document.getElementById('pendingTray');
    if (!trayEl) return;
    if (trayHideTimer) {
      clearTimeout(trayHideTimer);
      trayHideTimer = null;
    }

    if (visible) {
      trayEl.classList.remove('is-tray-hiding');
      if (trayEl.hidden) {
        trayEl.hidden = false;
        if (!motion.prefersReducedMotion()) {
          void trayEl.offsetWidth;
        }
      }
      trayEl.classList.add('is-tray-visible');
    } else {
      if (trayEl.hidden || motion.prefersReducedMotion()) {
        trayEl.classList.remove('is-tray-visible', 'is-tray-hiding');
        trayEl.hidden = true;
        return;
      }
      trayEl.classList.remove('is-tray-visible');
      trayEl.classList.add('is-tray-hiding');
      trayHideTimer = setTimeout(() => {
        trayHideTimer = null;
        if (trayEl.classList.contains('is-tray-visible')) return;
        trayEl.hidden = true;
        trayEl.classList.remove('is-tray-hiding');
      }, 240);
    }
  }

  function openCustomWelcomeModal() {
    const modal = document.getElementById('customWelcomeModal');
    const chk = document.getElementById('welcomeDontShowAgain');
    if (!modal) return;
    if (chk) chk.checked = isWelcomeHidden();
    motion.openModal(modal);
    syncScrollLock();
  }

  function closeCustomWelcomeModal() {
    const modal = document.getElementById('customWelcomeModal');
    const chk = document.getElementById('welcomeDontShowAgain');
    if (chk) setWelcomeHidden(chk.checked);
    motion.closeModal(modal);
    syncScrollLock();
  }

  /* ===========================
     Utilidades
     =========================== */
  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str ?? '';
    return div.innerHTML;
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
  }

  function getApprovedSet() {
    return new Set(state.approved);
  }

  function isUnlocked(course, approvedSet) {
    if (!course.prereqGroups || course.prereqGroups.length === 0) return true;
    return course.prereqGroups.some(group => group.every(sigla => approvedSet.has(sigla)));
  }

  function getCourseCredits(course) {
    if (state.creditSystem === 'usm') {
      return course.usm != null ? course.usm : '—';
    }
    return course.sct;
  }

  function shortDictadoLabel(dictado) {
    if (dictado === 'No especificado') return 'No espec.';
    return dictado;
  }

  function syncScrollLock() {
    const navDrawer = document.getElementById('navDrawer');
    const modalIds = ['detailModal', 'moveCourseModal', 'exportReadyModal', 'customWelcomeModal', 'planPickerModal'];
    const anyModal = modalIds.some(id => motion.isModalOpen(document.getElementById(id)));
    const lock = Boolean(motion.isDrawerOpen(navDrawer) || anyModal);
    document.documentElement.classList.toggle('scroll-locked', lock);
    document.body.classList.toggle('scroll-locked', lock);
  }

  /* ===========================
     Selector de Universidad, Carrera y Plan (Opción B)
     =========================== */
  function normalizeSearchText(str) {
    return String(str ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function getCatalogUniversities() {
    const seen = new Map();
    for (const p of plansCatalog) {
      if (!seen.has(p.university)) {
        seen.set(p.university, { code: p.university, full: p.universityFull });
      }
    }
    return Array.from(seen.values());
  }

  function getCareersForUniversity(uniCode) {
    const seen = new Map();
    for (const p of plansCatalog) {
      if (p.university !== uniCode) continue;
      if (!seen.has(p.career)) {
        seen.set(p.career, { name: p.career, planCount: 0 });
      }
      seen.get(p.career).planCount += 1;
    }
    return Array.from(seen.values());
  }

  function getPlansForCareer(uniCode, careerName) {
    return plansCatalog.filter(p => p.university === uniCode && p.career === careerName);
  }

  function renderPlanSelectorPill() {
    const uniEl = document.getElementById('planPillUni');
    const careerEl = document.getElementById('planPillCareer');
    const planEl = document.getElementById('planPillPlan');
    const btn = document.getElementById('planSelectorBtn');
    if (uniEl) uniEl.textContent = data.university;
    if (careerEl) careerEl.textContent = data.career;
    if (planEl) planEl.textContent = data.plan;
    if (btn) {
      btn.setAttribute('aria-label', `Cambiar malla (${data.university} · ${data.career} · ${data.plan})`);
    }
  }

  function openPlanPickerModal() {
    const modal = document.getElementById('planPickerModal');
    if (!modal) return;
    setExportPopoverOpen(false);
    pickerDraft = {
      university: data.university,
      career: data.career,
      planId: data.id,
    };
    const searchInput = document.getElementById('pickerCareerSearch');
    const clearBtn = document.getElementById('pickerSearchClear');
    if (searchInput) searchInput.value = '';
    if (clearBtn) clearBtn.hidden = true;
    renderPlanPickerModal();
    motion.openModal(modal);
    syncScrollLock();
  }

  function closePlanPickerModal() {
    const modal = document.getElementById('planPickerModal');
    motion.closeModal(modal);
    syncScrollLock();
  }

  function renderPlanPickerModal() {
    const uniListEl = document.getElementById('pickerUniList');
    const careerListEl = document.getElementById('pickerCareerList');
    const planListEl = document.getElementById('pickerPlanList');
    const searchInput = document.getElementById('pickerCareerSearch');
    const clearBtn = document.getElementById('pickerSearchClear');
    const catalogNote = document.getElementById('pickerCatalogNote');
    if (!uniListEl || !careerListEl || !planListEl) return;

    const rawQuery = searchInput ? searchInput.value : '';
    const query = normalizeSearchText(rawQuery);
    if (clearBtn) clearBtn.hidden = rawQuery.length === 0;

    // 1) Universidades
    const universities = getCatalogUniversities();
    uniListEl.innerHTML = '';
    for (const u of universities) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = u.code === pickerDraft.university;
      btn.className = `picker-uni-btn${active ? ' is-selected' : ''}`;
      btn.setAttribute('aria-pressed', String(active));
      btn.innerHTML = `
        <span class="picker-uni-code">${escapeHtml(u.code)}</span>
        ${u.full && u.full !== u.code ? `<span class="picker-uni-full" title="${escapeHtml(u.full)}">${escapeHtml(u.full)}</span>` : ''}
      `;
      btn.addEventListener('click', () => {
        if (pickerDraft.university === u.code) return;
        pickerDraft.university = u.code;
        const careers = getCareersForUniversity(u.code);
        pickerDraft.career = careers.length ? careers[0].name : '';
        const plans = getPlansForCareer(u.code, pickerDraft.career);
        pickerDraft.planId = plans.length ? plans[0].id : '';
        renderPlanPickerModal();
      });
      uniListEl.appendChild(btn);
    }

    // 2) Carreras filtradas
    const allCareers = getCareersForUniversity(pickerDraft.university);
    const filteredCareers = query
      ? allCareers.filter(c => normalizeSearchText(c.name).includes(query))
      : allCareers;

    careerListEl.innerHTML = '';
    if (!filteredCareers.length) {
      const empty = document.createElement('div');
      empty.className = 'picker-career-empty';
      empty.textContent = `No se encontraron carreras para "${rawQuery.trim()}"`;
      careerListEl.appendChild(empty);
    } else {
      for (const c of filteredCareers) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const active = c.name === pickerDraft.career;
        btn.className = `picker-career-item${active ? ' is-selected' : ''}`;
        btn.setAttribute('role', 'option');
        btn.setAttribute('aria-selected', String(active));
        const metaText = `${c.planCount} ${c.planCount === 1 ? 'plan' : 'planes'}`;
        btn.innerHTML = `
          <span class="picker-career-name">${escapeHtml(c.name)}</span>
          <span class="picker-career-meta">${escapeHtml(metaText)}</span>
        `;
        btn.addEventListener('click', () => {
          pickerDraft.career = c.name;
          const plans = getPlansForCareer(pickerDraft.university, c.name);
          if (!plans.some(p => p.id === pickerDraft.planId)) {
            pickerDraft.planId = plans.length ? plans[0].id : '';
          }
          renderPlanPickerModal();
        });
        careerListEl.appendChild(btn);
      }
    }

    // 3) Planes de la carrera seleccionada
    const plans = getPlansForCareer(pickerDraft.university, pickerDraft.career);
    planListEl.innerHTML = '';
    for (const p of plans) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = p.id === pickerDraft.planId;
      btn.className = `picker-plan-btn${active ? ' is-selected' : ''}`;
      btn.setAttribute('aria-pressed', String(active));
      const metaText = `${p.totalSemesters} sem. · ${p.courses.length} ramos`;
      btn.innerHTML = `
        <span class="picker-plan-name">${escapeHtml(p.plan)}</span>
        <span class="picker-plan-meta">${escapeHtml(metaText)}</span>
      `;
      btn.addEventListener('click', () => {
        pickerDraft.planId = p.id;
        renderPlanPickerModal();
      });
      planListEl.appendChild(btn);
    }

    if (catalogNote) {
      catalogNote.hidden = plansCatalog.length > 1;
    }
  }

  function switchActivePlan(newPlanId) {
    const nextPlan = plansById.get(newPlanId);
    if (!nextPlan || nextPlan.id === data.id) return;

    const myToken = ++modeTransitionToken;
    if (modeTransitionTimer) {
      clearTimeout(modeTransitionTimer);
      modeTransitionTimer = null;
    }
    cancelModeEnterFrames();

    const applySwitch = () => {
      if (myToken !== modeTransitionToken) return;
      data = nextPlan;
      window.MALLA_DATA = data;
      saveSelectedPlanId(data.id);
      rebuildPlanIndexes();

      state = loadState();
      previousUnlocked = new Set();
      previousApproved = new Set(state.approved);
      customState = {
        active: false,
        approved: [],
        startSemester: 1,
        activeSem: 1,
        maxSct: 35,
        placements: {},
        pinned: [],
        totalSemesters: data.totalSemesters,
        trayCollapsed: true,
        hasGenerated: false,
      };
      openNoticeKeys.clear();
      lastAnimatedSiglas = new Set();

      renderPlanSelectorPill();
      renderLegend();
      syncModeVisibility();
      render(false);

      const scroller = document.getElementById('mallaScrollContainer');
      if (scroller) scroller.scrollLeft = 0;

      const boardEl = document.getElementById('mallaBoard');
      animateModeElementsIn([boardEl], myToken);
      showToast(`Malla: ${data.career} · ${data.plan}`);
    };

    if (motion.prefersReducedMotion()) {
      applySwitch();
      return;
    }

    const boardEl = document.getElementById('mallaBoard');
    if (boardEl) boardEl.classList.add('is-mode-exiting');
    modeTransitionTimer = setTimeout(() => {
      modeTransitionTimer = null;
      applySwitch();
    }, 145);
  }

  function setExportPopoverOpen(open) {
    const pop = document.getElementById('exportPopover');
    const btn = document.getElementById('exportToggleBtn');
    if (!pop || !btn) return;
    motion.setPopoverOpen(pop, btn, open);
  }

  function syncCustomModeToggleButton() {
    const btn = document.getElementById('customModeToggleBtn');
    const sparkle = document.getElementById('modeIconSparkle');
    const grid = document.getElementById('modeIconGrid');
    const label = document.getElementById('customModeToggleLabel');
    if (!btn) return;

    if (customState.active) {
      btn.disabled = false;
      btn.setAttribute('aria-disabled', 'false');
      btn.classList.add('is-original-mode');
      if (sparkle) sparkle.setAttribute('hidden', '');
      if (grid) grid.removeAttribute('hidden');
      if (label) label.textContent = 'Malla original';
    } else {
      const noApproved = state.approved.length === 0;
      btn.disabled = noApproved;
      btn.setAttribute('aria-disabled', String(noApproved));
      btn.classList.remove('is-original-mode');
      if (sparkle) sparkle.removeAttribute('hidden');
      if (grid) grid.setAttribute('hidden', '');
      if (label) label.textContent = 'Malla personalizada';
    }
  }

  /* ===========================
     Interacciones modo normal
     =========================== */
  function toggleCourse(sigla) {
    const approvedSet = getApprovedSet();
    if (approvedSet.has(sigla)) approvedSet.delete(sigla);
    else approvedSet.add(sigla);
    state.approved = Array.from(approvedSet);
    saveState();
    render(true);
  }

  function toggleSemester(semesterNumber) {
    const semCourses = data.courses.filter(c => c.semester === semesterNumber);
    const approvedSet = getApprovedSet();
    const allApproved = semCourses.every(c => approvedSet.has(c.sigla));
    for (const c of semCourses) {
      if (allApproved) approvedSet.delete(c.sigla);
      else approvedSet.add(c.sigla);
    }
    state.approved = Array.from(approvedSet);
    saveState();
    render(true);
  }

  function highlightRelations(sigla) {
    clearRelations();
    const course = bySigla.get(sigla);
    if (!course) return;

    const prereqSiglas = new Set();
    for (const group of course.prereqGroups) {
      for (const req of group) prereqSiglas.add(req);
    }
    for (const co of course.coreqs || []) prereqSiglas.add(co);

    const depSiglas = dependentsMap.get(sigla) || new Set();

    document.querySelectorAll('.course-card').forEach(card => {
      const s = card.dataset.sigla;
      if (prereqSiglas.has(s)) card.classList.add('rel-prereq');
      else if (depSiglas.has(s)) card.classList.add('rel-dependent');
    });
  }

  function clearRelations() {
    document.querySelectorAll('.course-card.rel-prereq, .course-card.rel-dependent').forEach(el => {
      el.classList.remove('rel-prereq', 'rel-dependent');
    });
  }

  /* ===========================
     Modal de detalle de asignatura
     =========================== */
  function stripOuterParens(str) {
    const t = String(str ?? '').trim();
    if (!t.startsWith('(') || !t.endsWith(')')) return t;
    let depth = 0;
    for (let i = 0; i < t.length; i++) {
      if (t[i] === '(') depth++;
      else if (t[i] === ')') depth--;
      if (depth === 0 && i < t.length - 1) return t;
    }
    return depth === 0 ? t.slice(1, -1).trim() : t;
  }

  function capitalizeFirst(str) {
    const t = String(str ?? '');
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  }

  function parsePrereqItems(text) {
    const t = String(text ?? '').trim();
    if (!t || /^sin prerrequisitos/i.test(t)) return null;
    const items = t
      .split(/\s+ó\s+|\s+·\s+/)
      .map(s => stripOuterParens(s.trim()))
      .filter(Boolean);
    return items.length ? items : null;
  }

  function parseEquivItems(text) {
    const t = String(text ?? '').trim();
    if (!t || /^no posee$/i.test(t) || /^equivalente a la asignatura/i.test(t)) {
      return { lead: null, items: null, compact: false };
    }
    const libreMatch = t.match(/^(Equiv\.\s*Libre\s*#\d+):\s*(.+)$/i);
    if (libreMatch) {
      const lead = libreMatch[1];
      const items = libreMatch[2]
        .replace(/\.$/, '')
        .split(/,\s*/)
        .map(s => s.trim())
        .filter(Boolean);
      const compact = items.length > 8 && items.every(it => it.length <= 12);
      return { lead, items: items.length ? items : null, compact };
    }
    const items = t
      .replace(/\.$/, '')
      .split(/\s+ó\s+|,\s+o\s+|\s+o\s+|,\s+/)
      .map(s => capitalizeFirst(stripOuterParens(s.trim())))
      .filter(Boolean);
    return { lead: null, items: items.length ? items : null, compact: false };
  }

  function renderBulletSection(items, emptyText, options = {}) {
    if (!items || !items.length) {
      return `<p>${escapeHtml(emptyText)}</p>`;
    }
    const leadHtml = options.lead
      ? `<p class="detail-list-lead">${escapeHtml(options.lead)}</p>`
      : '';
    const compactCls = options.compact ? ' detail-list-compact' : '';
    const liHtml = items.map(it => `<li>${escapeHtml(it)}</li>`).join('');
    return `${leadHtml}<ul class="detail-list${compactCls}">${liHtml}</ul>`;
  }

  function openDetailModal(course) {
    const cat = data.categories[course.category];
    const header = document.getElementById('detailHeader');
    header.style.background = cat ? cat.color : '#3584cc';

    document.getElementById('detailSigla').textContent = `${course.sigla} · Ramo #${course.num} · Semestre ${opt.toRoman(course.semester)}`;
    document.getElementById('detailTitle').textContent = course.name;

    const h = course.hours || {};
    const hoursParts = [];
    if (h.teo) hoursParts.push(`Teo: ${h.teo}`);
    if (h.pra) hoursParts.push(`Prá: ${h.pra}`);
    if (h.lab) hoursParts.push(`Lab: ${h.lab}`);
    if (h.ayu) hoursParts.push(`Ayu: ${h.ayu}`);
    const hoursStr = hoursParts.length ? hoursParts.join(' · ') : 'Según oferta';

    const creditsStr = course.usm != null
      ? `${course.sct} SCT · ${course.usm} USM`
      : hasUsmCredits()
        ? `${course.sct} SCT (USM no especificado)`
        : `${course.sct} SCT`;

    const unlocks = Array.from(dependentsMap.get(course.sigla) || []).map(s => {
      const dep = bySigla.get(s);
      return dep ? `${dep.sigla} (${dep.name})` : s;
    });

    const prereqHtml = renderBulletSection(parsePrereqItems(course.prereqText), course.prereqText);
    const unlocksHtml = renderBulletSection(unlocks, 'Ningún ramo depende directamente de esta asignatura.');
    const equivParsed = parseEquivItems(course.equivalencias);
    const equivHtml = renderBulletSection(equivParsed.items, course.equivalencias, {
      lead: equivParsed.lead,
      compact: equivParsed.compact,
    });

    const body = document.getElementById('detailBody');
    body.innerHTML = `
      <div class="detail-grid">
        <div class="detail-box">
          <div class="detail-box-label">Semestre en que se dicta</div>
          <div class="detail-box-value">${escapeHtml(course.dictado)}</div>
        </div>
        <div class="detail-box">
          <div class="detail-box-label">Créditos</div>
          <div class="detail-box-value">${escapeHtml(creditsStr)}</div>
        </div>
        <div class="detail-box">
          <div class="detail-box-label">Departamento</div>
          <div class="detail-box-value">${escapeHtml(course.department)}</div>
        </div>
        <div class="detail-box">
          <div class="detail-box-label">Horas semanales</div>
          <div class="detail-box-value">${escapeHtml(hoursStr)}</div>
        </div>
      </div>

      <div class="detail-section">
        <h3>Descripción</h3>
        <p>${escapeHtml(course.description)}</p>
      </div>

      <div class="detail-section">
        <h3>Requisitos (${escapeHtml(data.plan)})</h3>
        ${prereqHtml}
      </div>

      <div class="detail-section">
        <h3>Desbloquea directamente</h3>
        ${unlocksHtml}
      </div>

      <div class="detail-section">
        <h3>Equivalencias</h3>
        ${equivHtml}
      </div>
    `;

    motion.openModal(document.getElementById('detailModal'));
    syncScrollLock();
  }

  function closeDetailModal() {
    motion.closeModal(document.getElementById('detailModal'));
    syncScrollLock();
  }

  /* ===========================
     Renderizado base (modo normal)
     =========================== */
  function renderLegend() {
    const legend = document.getElementById('categoryLegend');
    if (!legend) return;
    legend.innerHTML = '';
    for (const [, info] of Object.entries(data.categories)) {
      const item = document.createElement('div');
      item.className = 'legend-item';
      item.innerHTML = `
        <span class="legend-dot" style="background:${info.color}"></span>
        <span>${escapeHtml(info.label)}</span>
      `;
      legend.appendChild(item);
    }
  }

  function buildPrereqDotsHtml(course, metSet) {
    const parts = [];
    course.prereqGroups.forEach((group, gIdx) => {
      if (gIdx > 0) parts.push('<span class="prereq-or">ó</span>');
      group.forEach(reqSigla => {
        const reqCourse = bySigla.get(reqSigla);
        if (!reqCourse) return;
        const reqCat = data.categories[reqCourse.category];
        const isMet = metSet.has(reqSigla);
        parts.push(
          `<span class="prereq-dot${isMet ? ' met' : ''}" style="background:${reqCat ? reqCat.color : '#555'}" title="Prerrequisito: ${escapeHtml(reqCourse.sigla)} - ${escapeHtml(reqCourse.name)}">${reqCourse.num}</span>`
        );
      });
    });
    for (const coSigla of course.coreqs || []) {
      const coCourse = bySigla.get(coSigla);
      if (!coCourse) continue;
      const coCat = data.categories[coCourse.category];
      const isMet = metSet.has(coSigla);
      parts.push(
        `<span class="prereq-dot is-coreq${isMet ? ' met' : ''}" style="background:${coCat ? coCat.color : '#555'}" title="Correquisito: ${escapeHtml(coCourse.sigla)} - ${escapeHtml(coCourse.name)}">${coCourse.num}</span>`
      );
    }
    return parts.join('');
  }

  function render(animateNewlyUnlocked = false) {
    syncCustomModeToggleButton();
    if (customState.active) {
      renderCustomMode();
      return;
    }

    const board = document.getElementById('mallaBoard');
    board.classList.remove('is-custom-board');
    const approvedSet = getApprovedSet();
    const currentUnlocked = new Set();

    for (const c of data.courses) {
      if (!approvedSet.has(c.sigla) && isUnlocked(c, approvedSet)) {
        currentUnlocked.add(c.sigla);
      }
    }

    const newlyUnlocked = new Set();
    const newlyApproved = new Set();
    if (animateNewlyUnlocked) {
      for (const s of currentUnlocked) {
        if (!previousUnlocked.has(s)) newlyUnlocked.add(s);
      }
      for (const s of approvedSet) {
        if (!previousApproved.has(s)) newlyApproved.add(s);
      }
    }
    previousUnlocked = currentUnlocked;
    previousApproved = new Set(approvedSet);

    board.innerHTML = '';

    const totalSemesters = data.totalSemesters;
    const totalYears = Math.ceil(totalSemesters / 2);

    // Agrupar y apilar todos los ramos hacia arriba por semestre sin espacios vacíos
    const coursesBySem = new Map();
    let maxRows = 1;
    for (let semNum = 1; semNum <= totalSemesters; semNum++) {
      const semList = data.courses
        .filter(c => c.semester === semNum)
        .sort((a, b) => (a.row || 99) - (b.row || 99) || a.num - b.num);
      coursesBySem.set(semNum, semList);
      if (semList.length > maxRows) maxRows = semList.length;
    }

    board.style.gridTemplateColumns = `repeat(${totalSemesters}, var(--card-width))`;
    board.style.gridTemplateRows = `auto auto repeat(${maxRows}, minmax(120px, 1fr))`;

    // Fila 1: encabezados de años
    for (let y = 1; y <= totalYears; y++) {
      const startCol = (y - 1) * 2 + 1;
      const spanCols = Math.min(2, totalSemesters - startCol + 1);
      const yearHeader = document.createElement('div');
      yearHeader.className = 'year-header';
      yearHeader.textContent = `Año ${y}`;
      yearHeader.style.gridColumn = `${startCol} / span ${spanCols}`;
      yearHeader.style.gridRow = '1';
      board.appendChild(yearHeader);
    }

    // Fila 2: encabezados de semestres (solo número romano centrado)
    for (let semNum = 1; semNum <= totalSemesters; semNum++) {
      const semBtn = document.createElement('button');
      semBtn.type = 'button';
      semBtn.className = 'semester-header';
      semBtn.title = `Clic para marcar o desmarcar todo el Semestre ${opt.toRoman(semNum)}`;
      semBtn.style.gridColumn = String(semNum);
      semBtn.style.gridRow = '2';
      semBtn.innerHTML = `<span class="sem-roman">${opt.toRoman(semNum)}</span>`;
      semBtn.addEventListener('click', () => toggleSemester(semNum));
      board.appendChild(semBtn);
    }

    // Filas 3..N: asignaturas apiladas hacia arriba sin espacios vacíos
    for (let semNum = 1; semNum <= totalSemesters; semNum++) {
      const semCourses = coursesBySem.get(semNum) || [];
      semCourses.forEach((course, rowIdx) => {
        const cat = data.categories[course.category];
        const approved = approvedSet.has(course.sigla);
        const unlocked = !approved && currentUnlocked.has(course.sigla);
        const stateClass = approved
          ? 'state-approved'
          : unlocked
            ? 'state-unlocked'
            : 'state-locked';

        const card = document.createElement('div');
        card.className = `course-card ${stateClass}${newlyUnlocked.has(course.sigla) ? ' just-unlocked' : ''}${newlyApproved.has(course.sigla) ? ' just-approved' : ''}`;
        card.dataset.sigla = course.sigla;
        card.style.setProperty('--cat-color', cat ? cat.color : '#3584cc');
        card.style.gridColumn = String(semNum);
        card.style.gridRow = String(rowIdx + 3);
        card.setAttribute('role', 'button');
        card.setAttribute('tabindex', '0');
        card.setAttribute(
          'aria-label',
          `${course.sigla} ${course.name}, ${course.sct} créditos SCT, se dicta en ${course.dictado}, estado: ${approved ? 'aprobado' : unlocked ? 'disponible' : 'bloqueado'}`
        );

        const creditsVal = getCourseCredits(course);
        const dictadoClass = ['Impar', 'Par', 'Ambos'].includes(course.dictado)
          ? `dictado-${course.dictado}`
          : '';

        card.innerHTML = `
          <div class="card-head">
            <span class="card-sigla">${escapeHtml(course.sigla)}</span>
            <span class="card-head-right">
              <span class="card-num">${course.num}</span>
              <button type="button" class="card-info-btn" title="Ver programa y requisitos" aria-label="Información de ${escapeHtml(course.name)}">i</button>
            </span>
          </div>
          <div class="card-body">
            <div class="card-name">${escapeHtml(course.name)}</div>
            <span class="dictado-badge ${dictadoClass}" title="Semestre en que se imparte: ${escapeHtml(course.dictado)}">${escapeHtml(shortDictadoLabel(course.dictado))}</span>
          </div>
          <div class="card-foot">
            <div class="prereq-dots">${buildPrereqDotsHtml(course, approvedSet)}</div>
            <span class="credit-box" title="${state.creditSystem === 'usm' ? 'Créditos UTFSM' : 'Créditos SCT'}">${creditsVal}</span>
          </div>
          ${approved ? '<svg class="approved-slash" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="100" x2="100" y2="0" class="slash-shadow" vector-effect="non-scaling-stroke" /><line x1="0" y1="100" x2="100" y2="0" class="slash-line" vector-effect="non-scaling-stroke" /></svg>' : ''}
        `;

        card.querySelector('.card-info-btn').addEventListener('click', e => {
          e.stopPropagation();
          openDetailModal(course);
        });

        card.addEventListener('click', () => toggleCourse(course.sigla));
        card.addEventListener('keydown', e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleCourse(course.sigla);
          }
        });
        card.addEventListener('mouseenter', () => highlightRelations(course.sigla));
        card.addEventListener('mouseleave', clearRelations);

        board.appendChild(card);
      });
    }

    // Guardar la altura uniforme real de las tarjetas para replicarla exactamente en Malla personalizada
    requestAnimationFrame(() => {
      const firstCard = board.querySelector('.course-card');
      if (firstCard) {
        const h = Math.ceil(firstCard.getBoundingClientRect().height);
        if (h >= 110) cachedUniformCardHeight = h;
      }
    });

    renderStats(approvedSet, currentUnlocked);
  }

  function renderStats(approvedSet, currentUnlocked) {
    const isUsm = state.creditSystem === 'usm';
    const totalCourses = data.courses.length;
    const approvedCount = approvedSet.size;
    const coursePct = Math.round((approvedCount / totalCourses) * 100);

    let totalCredits = 0;
    let approvedCredits = 0;
    for (const c of data.courses) {
      const val = isUsm ? (c.usm || 0) : c.sct;
      totalCredits += val;
      if (approvedSet.has(c.sigla)) approvedCredits += val;
    }
    const creditPct = totalCredits ? Math.round((approvedCredits / totalCredits) * 100) : 0;

    document.getElementById('creditSystemLabel').textContent = isUsm
      ? 'Mostrando créditos UTFSM (solo ramos con dato en programa)'
      : 'Mostrando créditos SCT';

    document.getElementById('progressText').textContent =
      `Créditos aprobados: ${approvedCredits} / ${totalCredits} (${creditPct}%) · Ramos aprobados: ${approvedCount} / ${totalCourses} (${coursePct}%)`;

    document.getElementById('progressBarFill').style.width = `${creditPct}%`;

    const unlockedCount = currentUnlocked.size;
    document.getElementById('unlockedSummary').textContent =
      `${unlockedCount} ${unlockedCount === 1 ? 'asignatura disponible' : 'asignaturas disponibles'} para cursar`;

    const toggleCreditsBtn = document.getElementById('toggleCreditsBtn');
    if (toggleCreditsBtn) {
      toggleCreditsBtn.hidden = !hasUsmCredits();
    }
  }

  /* ===========================
     Modo Malla personalizada
     =========================== */
  function suggestNextSemester(approvedArr) {
    if (!approvedArr.length) return 1;
    let maxSem = 0;
    for (const s of approvedArr) {
      const c = bySigla.get(s);
      if (c && c.semester > maxSem) maxSem = c.semester;
    }
    return Math.min(data.totalSemesters, Math.max(1, maxSem < data.totalSemesters ? maxSem + 1 : data.totalSemesters));
  }

  function setCareerTitleCustom(isCustom) {
    const titleEl = document.getElementById('careerTitle');
    if (!titleEl) return;
    titleEl.classList.toggle('is-custom', Boolean(isCustom));
    titleEl.setAttribute('aria-label', isCustom ? 'Malla Personalizada' : 'Malla Interactiva');
  }

  function syncModeVisibility() {
    const active = customState.active;
    const generated = Boolean(active && customState.hasGenerated);
    document.body.classList.toggle('custom-mode', active);
    document.body.classList.toggle('plan-generated', generated);
    document.body.classList.toggle('tray-collapsed', active && !generated && customState.trayCollapsed);

    const toolbar = document.getElementById('customToolbar');
    if (toolbar) toolbar.hidden = !active;
    const selectorBar = document.getElementById('planSelectorBar');
    if (selectorBar) selectorBar.hidden = active;
    setPendingTrayVisible(active && !generated);

    document.getElementById('normalStatsPanel').hidden = active;
    document.getElementById('normalFooterActions').hidden = active;

    if (!active) {
      document.getElementById('customNotices').hidden = true;
    }
    setExportPopoverOpen(false);
    syncCustomModeToggleButton();
    setCareerTitleCustom(active);
  }

  function enterCustomMode() {
    const myToken = ++modeTransitionToken;
    if (modeTransitionTimer) {
      clearTimeout(modeTransitionTimer);
      modeTransitionTimer = null;
    }
    cancelModeEnterFrames();

    const approvedNow = [...state.approved];
    const approvedNowSet = new Set(approvedNow);
    const saved = loadSavedCustomPlan();
    const defaultSem = suggestNextSemester(approvedNow);

    const applyEnter = () => {
      if (myToken !== modeTransitionToken) return;
      if (saved) {
        const startSem = Math.max(1, Math.min(data.totalSemesters, Number(saved.startSemester) || defaultSem));
        const cleanPlacements = {};
        for (const [s, sem] of Object.entries(saved.placements || {})) {
          const sNum = Math.max(1, Number(sem) || 1);
          if (!approvedNowSet.has(s) && bySigla.has(s) && sNum >= startSem) {
            cleanPlacements[s] = sNum;
          }
        }
        const cleanPinned = (Array.isArray(saved.pinned) ? saved.pinned : []).filter(
          s => !approvedNowSet.has(s) && Object.prototype.hasOwnProperty.call(cleanPlacements, s)
        );
        const hasAnyPlaced = Object.keys(cleanPlacements).length > 0;
        const effectiveStart = hasAnyPlaced ? startSem : defaultSem;
        const maxPlaced = Object.values(cleanPlacements).reduce((m, v) => Math.max(m, v), effectiveStart);
        const hasGen = Boolean(saved.hasGenerated && hasAnyPlaced);

        customState = {
          active: true,
          approved: approvedNow,
          startSemester: effectiveStart,
          activeSem: hasAnyPlaced ? Math.max(effectiveStart, Number(saved.activeSem) || effectiveStart) : effectiveStart,
          maxSct: Math.max(10, Math.min(80, Number(saved.maxSct) || 35)),
          placements: cleanPlacements,
          pinned: cleanPinned,
          totalSemesters: hasGen
            ? Math.max(effectiveStart, maxPlaced)
            : Math.max(data.totalSemesters, effectiveStart, maxPlaced),
          trayCollapsed: true,
          hasGenerated: hasGen,
        };
      } else {
        customState = {
          active: true,
          approved: approvedNow,
          startSemester: defaultSem,
          activeSem: defaultSem,
          maxSct: 35,
          placements: {},
          pinned: [],
          totalSemesters: Math.max(data.totalSemesters, defaultSem),
          trayCollapsed: true,
          hasGenerated: false,
        };
      }

      // Cajón cerrado por defecto y avisos contraídos al entrar
      openNoticeKeys.clear();
      lastAnimatedSiglas = new Set();

      const boardEl = document.getElementById('mallaBoard');
      const toolbarEl = document.getElementById('customToolbar');
      const selectorBar = document.getElementById('planSelectorBar');
      if (selectorBar) selectorBar.classList.remove('is-mode-exiting', 'is-mode-preenter');

      syncModeVisibility();
      renderCustomMode();
      animateModeElementsIn([toolbarEl, boardEl], myToken);
      scrollToSemesterColumn(customState.activeSem);

      if (!isWelcomeHidden()) {
        const delay = motion.prefersReducedMotion() ? 0 : 190;
        modeTransitionTimer = setTimeout(() => {
          modeTransitionTimer = null;
          if (myToken !== modeTransitionToken || !customState.active) return;
          openCustomWelcomeModal();
        }, delay);
      }
    };

    if (motion.prefersReducedMotion()) {
      applyEnter();
      return;
    }

    const boardEl = document.getElementById('mallaBoard');
    const selectorBar = document.getElementById('planSelectorBar');
    if (boardEl) boardEl.classList.add('is-mode-exiting');
    if (selectorBar) selectorBar.classList.add('is-mode-exiting');
    setCareerTitleCustom(true);
    modeTransitionTimer = setTimeout(() => {
      modeTransitionTimer = null;
      applyEnter();
    }, 145);
  }

  function exitCustomMode() {
    const myToken = ++modeTransitionToken;
    if (modeTransitionTimer) {
      clearTimeout(modeTransitionTimer);
      modeTransitionTimer = null;
    }
    cancelModeEnterFrames();

    // Salir sin guardar descarta cambios no guardados: no persiste en localStorage
    document.body.classList.remove('custom-thinking');
    const welcomeModal = document.getElementById('customWelcomeModal');
    if (motion.isModalOpen(welcomeModal)) {
      motion.closeModal(welcomeModal);
    }
    setPendingTrayVisible(false);

    const applyExit = () => {
      if (myToken !== modeTransitionToken) return;
      customState.active = false;
      const boardEl = document.getElementById('mallaBoard');
      const toolbarEl = document.getElementById('customToolbar');
      const selectorBar = document.getElementById('planSelectorBar');
      if (toolbarEl) toolbarEl.classList.remove('is-mode-exiting', 'is-mode-preenter');

      syncScrollLock();
      syncModeVisibility();
      render(false);
      animateModeElementsIn([selectorBar, boardEl], myToken);
    };

    if (motion.prefersReducedMotion()) {
      applyExit();
      return;
    }

    const boardEl = document.getElementById('mallaBoard');
    const toolbarEl = document.getElementById('customToolbar');
    if (boardEl) boardEl.classList.add('is-mode-exiting');
    if (toolbarEl) toolbarEl.classList.add('is-mode-exiting');
    setCareerTitleCustom(false);
    modeTransitionTimer = setTimeout(() => {
      modeTransitionTimer = null;
      applyExit();
    }, 145);
  }

  function getEffectiveTotalSemesters() {
    const startSem = Math.max(1, customState.startSemester);
    let maxPlaced = startSem;
    for (const sem of Object.values(customState.placements)) {
      if (sem > maxPlaced) maxPlaced = sem;
    }
    if (customState.hasGenerated && getTrayCourses().length === 0) {
      return Math.max(startSem, customState.activeSem, maxPlaced);
    }
    return Math.max(data.totalSemesters, customState.totalSemesters, startSem, customState.activeSem, maxPlaced);
  }

  function getTrayCourses() {
    const approvedSet = new Set(customState.approved);
    return data.courses.filter(
      c => !approvedSet.has(c.sigla) && !Object.prototype.hasOwnProperty.call(customState.placements, c.sigla)
    );
  }

  // El slider superior define el primer semestre futuro visible (oculta semestres pasados)
  function setStartSemester(newStart, shouldScroll = true) {
    if (customState.hasGenerated) return;
    const clamped = Math.max(1, Math.min(data.totalSemesters, Math.floor(Number(newStart) || 1)));
    customState.startSemester = clamped;
    customState.activeSem = clamped;

    // Devolver al cajón cualquier ramo que hubiera quedado en semestres anteriores al nuevo inicio
    let returnedCount = 0;
    for (const [sigla, sem] of Object.entries(customState.placements)) {
      if (sem < clamped) {
        delete customState.placements[sigla];
        customState.pinned = customState.pinned.filter(s => s !== sigla);
        returnedCount++;
      }
    }
    if (returnedCount > 0) {
      customState.hasGenerated = false;
      customState.trayCollapsed = true;
    }

    customState.totalSemesters = Math.max(data.totalSemesters, clamped);
    lastAnimatedSiglas = new Set();
    renderCustomMode();
    if (shouldScroll) scrollToSemesterColumn(clamped);
    if (returnedCount > 0) {
      showToast(`${returnedCount} ${returnedCount === 1 ? 'ramo anterior devuelto' : 'ramos anteriores devueltos'} al cajón`);
    }
  }

  // Hacer clic en el encabezado de una columna futura la enfoca sin ocultar columnas anteriores
  function setActiveColumn(semNum, shouldScroll = false) {
    const startSem = Math.max(1, customState.startSemester);
    const endSem = getEffectiveTotalSemesters();
    const clamped = Math.max(startSem, Math.min(endSem, Math.floor(Number(semNum) || startSem)));
    customState.activeSem = clamped;
    lastAnimatedSiglas = new Set();
    renderCustomMode();
    if (shouldScroll) scrollToSemesterColumn(clamped);
  }

  function scrollToSemesterColumn(semNum) {
    requestAnimationFrame(() => {
      const scroller = document.getElementById('mallaScrollContainer');
      const col = document.querySelector(`.custom-col-bg[data-sem="${semNum}"]`);
      if (!scroller || !col) return;
      const targetLeft = col.offsetLeft - scroller.clientWidth / 2 + col.offsetWidth / 2;
      scroller.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    });
  }

  function placeCourseManually(sigla, targetSem) {
    const approvedSet = new Set(customState.approved);
    if (approvedSet.has(sigla) || !bySigla.has(sigla)) return;

    const sem = Math.max(customState.startSemester, Math.floor(Number(targetSem) || customState.activeSem));
    customState.placements[sigla] = sem;
    if (!customState.pinned.includes(sigla)) {
      customState.pinned.push(sigla);
    }
    if (sem > customState.totalSemesters) customState.totalSemesters = sem;

    lastAnimatedSiglas = new Set([sigla]);
    renderCustomMode();

    // Alerta suave sin bloquear si el ramo o semestre tiene alguna advertencia
    const evalRes = opt.evaluatePlanWarnings({
      courses: data.courses,
      approvedSiglas: customState.approved,
      placements: customState.placements,
      maxSct: customState.maxSct,
    });
    const cWarns = evalRes.courseWarnings[sigla] || [];
    const semStat = evalRes.semesterStats[sem];
    const alerts = cWarns.map(w => w.text);
    if (semStat && semStat.overLimit) {
      alerts.push(`Semestre ${opt.toRoman(sem)} supera el máximo (${semStat.sct}/${customState.maxSct} SCT)`);
    }
    if (alerts.length) {
      showToast(`Aviso: ${alerts[0]}`);
    }
  }

  function removeCourseToTray(sigla) {
    delete customState.placements[sigla];
    customState.pinned = customState.pinned.filter(s => s !== sigla);
    if (Object.keys(customState.placements).length === 0) {
      customState.hasGenerated = false;
      customState.activeSem = customState.startSemester;
    }
    if (customState.trayCollapsed) {
      customState.trayCollapsed = false;
      syncModeVisibility();
    }
    lastAnimatedSiglas = new Set();
    renderCustomMode();
  }

  function resetCustomPlan() {
    if (!Object.keys(customState.placements).length) {
      showToast('El cajón ya tiene todos tus ramos pendientes');
      return;
    }
    customState.placements = {};
    customState.pinned = [];
    customState.totalSemesters = Math.max(data.totalSemesters, customState.startSemester);
    customState.activeSem = customState.startSemester;
    customState.hasGenerated = false;
    customState.trayCollapsed = true;
    openNoticeKeys.clear();
    lastAnimatedSiglas = new Set();
    syncModeVisibility();
    renderCustomMode();
    showToast('Ramos devueltos al cajón');
  }

  function runAutoGenerate() {
    if (isGenerating) return;
    const approvedSet = new Set(customState.approved);
    const totalPending = data.courses.filter(c => !approvedSet.has(c.sigla)).length;
    if (totalPending === 0) {
      showToast('¡Ya tienes aprobados todos los ramos de la malla!');
      return;
    }

    isGenerating = true;
    const genBtn = document.getElementById('generatePlanBtn');
    if (genBtn) genBtn.disabled = true;
    document.body.classList.add('custom-thinking');

    const effectiveStart = Math.max(1, customState.startSemester);

    // Construir mapa solo con los ramos fijados manualmente desde el semestre de inicio en adelante
    const pinnedMap = {};
    for (const s of customState.pinned) {
      if (!approvedSet.has(s) && customState.placements[s] >= effectiveStart) {
        pinnedMap[s] = customState.placements[s];
      }
    }

    setTimeout(() => {
      const result = opt.optimizePlan({
        courses: data.courses,
        approvedSiglas: customState.approved,
        pinnedMap,
        startSemester: effectiveStart,
        maxSct: customState.maxSct,
        baseSemesters: data.totalSemesters,
      });

      // Animar los ramos recién ubicados automáticamente
      const newlyPlaced = new Set();
      for (const sigla of Object.keys(result.placements)) {
        if (!Object.prototype.hasOwnProperty.call(pinnedMap, sigla)) {
          newlyPlaced.add(sigla);
        }
      }

      const endSem = Math.max(effectiveStart, result.lastUsedSemester || result.totalSemesters);
      customState.placements = result.placements;
      customState.startSemester = effectiveStart;
      customState.totalSemesters = endSem;
      customState.activeSem = Math.min(Math.max(customState.activeSem, effectiveStart), endSem);
      customState.hasGenerated = true;
      lastAnimatedSiglas = newlyPlaced;

      if (getTrayCourses().length === 0) {
        customState.trayCollapsed = true;
      }

      isGenerating = false;
      if (genBtn) genBtn.disabled = false;
      document.body.classList.remove('custom-thinking');

      syncModeVisibility();
      renderCustomMode();

      const spanSems = endSem - effectiveStart + 1;
      showToast(
        `Malla generada: ${spanSems} ${spanSems === 1 ? 'semestre' : 'semestres'} (Sem. ${opt.toRoman(effectiveStart)} a ${opt.toRoman(endSem)})`
      );
    }, 520);
  }

  function syncSemesterSliderScale(startSem, disabled = false) {
    const dotsEl = document.getElementById('semSliderDots');
    const labelsEl = document.getElementById('semSliderLabels');
    const total = data.totalSemesters;
    if (!dotsEl || !labelsEl || total < 1) return;

    if (dotsEl.childElementCount !== total || labelsEl.childElementCount !== total) {
      dotsEl.innerHTML = '';
      labelsEl.innerHTML = '';
      const denom = Math.max(1, total - 1);

      for (let s = 1; s <= total; s++) {
        const pct = total === 1 ? 50 : ((s - 1) / denom) * 100;

        const dot = document.createElement('span');
        dot.className = 'sem-tick-dot';
        dot.dataset.sem = String(s);
        dot.style.left = `${pct}%`;
        dotsEl.appendChild(dot);

        const lbl = document.createElement('button');
        lbl.type = 'button';
        lbl.className = 'sem-tick-label';
        lbl.dataset.sem = String(s);
        lbl.style.left = `${pct}%`;
        lbl.textContent = opt.toRoman(s);
        lbl.title = `Semestre ${opt.toRoman(s)} (${opt.getSemesterParity(s)})`;
        lbl.addEventListener('click', () => setStartSemester(s, true));
        labelsEl.appendChild(lbl);
      }
    }

    dotsEl.querySelectorAll('.sem-tick-dot').forEach(el => {
      el.classList.toggle('is-active', Number(el.dataset.sem) === startSem);
    });
    labelsEl.querySelectorAll('.sem-tick-label').forEach(el => {
      el.classList.toggle('is-active', Number(el.dataset.sem) === startSem);
      el.disabled = Boolean(disabled);
    });
  }

  /* ===========================
     Renderizado del modo Malla personalizada
     =========================== */
  function renderCustomMode() {
    syncModeVisibility();

    const startSem = Math.max(1, Math.min(data.totalSemesters, customState.startSemester));
    customState.startSemester = startSem;
    const endSem = getEffectiveTotalSemesters();
    if (customState.activeSem < startSem) customState.activeSem = startSem;
    if (customState.activeSem > endSem) customState.activeSem = endSem;

    // Sincronizar slider discreto de "Semestre de inicio" (I..XII)
    const sliderLocked = Boolean(customState.hasGenerated);
    const slider = document.getElementById('activeSemSlider');
    if (slider) {
      slider.min = '1';
      slider.max = String(data.totalSemesters);
      slider.value = String(startSem);
      slider.disabled = sliderLocked;
      slider.title = sliderLocked
        ? 'Presiona Reiniciar para cambiar el semestre de inicio'
        : `Semestre de inicio: ${opt.toRoman(startSem)} (${opt.getSemesterParity(startSem)})`;
      const sliderGroup = slider.closest('.toolbar-slider-group');
      if (sliderGroup) sliderGroup.classList.toggle('is-disabled', sliderLocked);
    }
    syncSemesterSliderScale(startSem, sliderLocked);
    const prevBtn = document.getElementById('prevSemBtn');
    const nextBtn = document.getElementById('nextSemBtn');
    if (prevBtn) prevBtn.disabled = sliderLocked || startSem <= 1;
    if (nextBtn) nextBtn.disabled = sliderLocked || startSem >= data.totalSemesters;

    const sctInput = document.getElementById('maxSctInput');
    if (sctInput && document.activeElement !== sctInput) {
      sctInput.value = String(customState.maxSct);
    }

    const evaluation = opt.evaluatePlanWarnings({
      courses: data.courses,
      approvedSiglas: customState.approved,
      placements: customState.placements,
      maxSct: customState.maxSct,
    });

    renderCustomNotices(evaluation);
    renderCustomBoard(startSem, endSem, evaluation);
    renderPendingTray();
  }

  function createCollapsibleNotice({ key, variantClass, icon, title, count, bodyHtml }) {
    const isOpen = openNoticeKeys.has(key);
    const card = document.createElement('div');
    card.className = `notice-card ${variantClass}${isOpen ? ' is-open' : ''}`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'notice-toggle';
    btn.setAttribute('aria-expanded', String(isOpen));
    btn.innerHTML = `
      <span aria-hidden="true">${icon}</span>
      <span>${escapeHtml(title)}</span>
      ${count != null ? `<span class="notice-count-pill">${count}</span>` : ''}
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
    `;

    const collapseWrap = document.createElement('div');
    collapseWrap.className = 'notice-body-collapse';
    const inner = document.createElement('div');
    inner.className = 'notice-body-inner';
    const body = document.createElement('div');
    body.className = 'notice-body';
    body.innerHTML = bodyHtml;
    inner.appendChild(body);
    collapseWrap.appendChild(inner);

    btn.addEventListener('click', () => {
      const willOpen = !card.classList.contains('is-open');
      card.classList.toggle('is-open', willOpen);
      btn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) openNoticeKeys.add(key);
      else openNoticeKeys.delete(key);
    });

    card.appendChild(btn);
    card.appendChild(collapseWrap);
    return card;
  }

  function renderCustomNotices(evaluation) {
    const container = document.getElementById('customNotices');
    if (!container) return;
    container.innerHTML = '';

    const placedEntries = Object.entries(customState.placements);
    const cards = [];

    // Alertas suaves desplegables con conteo
    const softItems = [];
    for (const sw of evaluation.semesterWarnings) {
      softItems.push(sw.text);
    }
    for (const [sigla, warns] of Object.entries(evaluation.courseWarnings)) {
      const c = bySigla.get(sigla);
      const sem = customState.placements[sigla];
      for (const w of warns) {
        softItems.push(`${c ? c.sigla : sigla} (Sem. ${opt.toRoman(sem)}): ${w.text}`);
      }
    }
    if (softItems.length) {
      const listHtml = `<ul class="notice-list">${softItems.map(t => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`;
      cards.push(createCollapsibleNotice({
        key: 'soft-warnings',
        variantClass: 'notice-warning',
        icon: '⚠',
        title: 'Alertas suaves',
        count: softItems.length,
        bodyHtml: listHtml,
      }));
    }

    // Avisos desplegables del optimizador (Optativos de Especialidad / Paridad no especificada)
    const showNotices = customState.hasGenerated || placedEntries.some(([s]) => {
      const c = bySigla.get(s);
      return c && (opt.isCivoe(c) || c.dictado === 'No especificado');
    });
    if (showNotices && evaluation.notices.length) {
      for (const n of evaluation.notices) {
        cards.push(createCollapsibleNotice({
          key: `info-${n.type}`,
          variantClass: 'notice-info',
          icon: 'ℹ',
          title: n.title,
          count: null,
          bodyHtml: escapeHtml(n.message),
        }));
      }
    }

    if (!cards.length) {
      container.hidden = true;
      return;
    }
    container.hidden = false;
    for (const card of cards) container.appendChild(card);
  }

  function renderCustomBoard(startSem, endSem, evaluation) {
    const board = document.getElementById('mallaBoard');
    board.classList.add('is-custom-board');
    board.innerHTML = '';

    const visibleCount = Math.max(1, endSem - startSem + 1);
    const approvedSet = new Set(customState.approved);
    const pinnedSet = new Set(customState.pinned);

    // Solo mostrar ramos planificados en los semestres futuros (startSem .. endSem)
    const plannedByCol = new Map();
    for (let s = startSem; s <= endSem; s++) {
      plannedByCol.set(s, []);
    }

    for (const c of data.courses) {
      if (approvedSet.has(c.sigla)) continue;
      if (Object.prototype.hasOwnProperty.call(customState.placements, c.sigla)) {
        const targetCol = customState.placements[c.sigla];
        if (targetCol >= startSem && targetCol <= endSem) {
          plannedByCol.get(targetCol).push(c);
        }
      }
    }

    // Misma grilla uniforme que la malla normal (todas las tarjetas con idéntico ancho y alto)
    let maxCardsInCol = 0;
    for (let s = startSem; s <= endSem; s++) {
      const count = (plannedByCol.get(s) || []).length;
      if (count > maxCardsInCol) maxCardsInCol = count;
    }
    const gridDataRows = Math.max(4, maxCardsInCol);
    const minRowH = Math.max(120, cachedUniformCardHeight);

    board.style.gridTemplateColumns = `repeat(${visibleCount}, var(--card-width))`;
    board.style.gridTemplateRows = `auto auto repeat(${gridDataRows}, minmax(${minRowH}px, 1fr))`;

    // Fila 1: encabezados de años correspondientes a los semestres futuros visibles
    const firstYear = Math.ceil(startSem / 2);
    const lastYear = Math.ceil(endSem / 2);
    for (let y = firstYear; y <= lastYear; y++) {
      const yearFirstSem = Math.max(startSem, (y - 1) * 2 + 1);
      const yearLastSem = Math.min(endSem, y * 2);
      const gridStart = yearFirstSem - startSem + 1;
      const gridSpan = yearLastSem - yearFirstSem + 1;
      const yearHeader = document.createElement('div');
      yearHeader.className = 'year-header';
      yearHeader.textContent = `Año ${y}`;
      yearHeader.style.gridColumn = `${gridStart} / span ${gridSpan}`;
      yearHeader.style.gridRow = '1';
      board.appendChild(yearHeader);
    }

    // Fila 2: encabezados de semestres futuros
    // Antes de generar: romano centrado + flechas no clickeables en la columna iluminada.
    // Tras generar: sin iluminación ni desplazamiento, romano izq. + SCT der.
    const isGenerated = Boolean(customState.hasGenerated);
    for (let semNum = startSem; semNum <= endSem; semNum++) {
      const colIdx = semNum - startSem + 1;
      const stat = evaluation.semesterStats[semNum];
      const plannedSct = stat ? stat.sct : 0;
      const overLimit = Boolean(stat && stat.overLimit);
      const isActive = !isGenerated && semNum === customState.activeSem;

      const semBtn = document.createElement('button');
      semBtn.type = 'button';
      semBtn.style.gridColumn = String(colIdx);
      semBtn.style.gridRow = '2';

      if (isGenerated) {
        semBtn.className = `semester-header has-sct-summary is-locked-header${overLimit ? ' sem-sct-over' : ''}`;
        semBtn.tabIndex = -1;
        semBtn.title = `Semestre ${opt.toRoman(semNum)} · ${plannedSct} SCT`;
        semBtn.innerHTML = `
          <span class="sem-roman">${opt.toRoman(semNum)}</span>
          <span class="sem-meta">
            <span class="sem-sct-val">${plannedSct} SCT</span>
          </span>
        `;
      } else {
        const showArrows = isActive && endSem > startSem;
        const canPrev = semNum > startSem;
        const canNext = semNum < endSem;
        semBtn.className = `semester-header${isActive ? ' is-active-column' : ''}${showArrows ? ' has-nav-arrows' : ''}${overLimit ? ' sem-sct-over' : ''}`;
        semBtn.title = `Insertar ramos en Semestre ${opt.toRoman(semNum)} (${opt.getSemesterParity(semNum)})`;
        semBtn.innerHTML = showArrows
          ? `
            <span class="sem-nav-arrow${canPrev ? '' : ' is-hidden'}" aria-hidden="true">‹</span>
            <span class="sem-roman">${opt.toRoman(semNum)}</span>
            <span class="sem-nav-arrow${canNext ? '' : ' is-hidden'}" aria-hidden="true">›</span>
          `
          : `<span class="sem-roman">${opt.toRoman(semNum)}</span>`;
        semBtn.addEventListener('click', () => setActiveColumn(semNum, false));
      }
      board.appendChild(semBtn);
    }

    // Filas 3..N: fondo vertical iluminado (solo antes de generar) + tarjetas planificadas apiladas hacia arriba
    let flyIdx = 0;
    const completedCumulative = new Set(approvedSet);

    for (let semNum = startSem; semNum <= endSem; semNum++) {
      const colIdx = semNum - startSem + 1;
      const planList = (plannedByCol.get(semNum) || []).sort((a, b) => a.semester - b.semester || a.num - b.num);
      const isActive = !isGenerated && semNum === customState.activeSem;

      const colBg = document.createElement('div');
      colBg.className = `custom-col-bg${isActive ? ' is-active-column' : ''}`;
      colBg.dataset.sem = String(semNum);
      colBg.style.gridColumn = String(colIdx);
      colBg.style.gridRow = `3 / span ${gridDataRows}`;
      if (!planList.length && isActive) {
        const emptyHint = document.createElement('div');
        emptyHint.className = 'custom-col-empty';
        emptyHint.textContent = 'Haz clic en un ramo del cajón para añadirlo aquí';
        colBg.appendChild(emptyHint);
      }
      board.appendChild(colBg);

      planList.forEach((course, rowOffset) => {
        const cat = data.categories[course.category];
        const warns = evaluation.courseWarnings[course.sigla] || [];
        const isPinned = pinnedSet.has(course.sigla);
        const shouldAnimate = lastAnimatedSiglas.has(course.sigla);
        const dictadoClass = ['Impar', 'Par', 'Ambos'].includes(course.dictado)
          ? `dictado-${course.dictado}`
          : '';

        const card = document.createElement('div');
        card.className = `course-card state-unlocked is-planned${isPinned ? ' is-pinned' : ''}${warns.length ? ' has-soft-warning' : ''}${shouldAnimate ? ' card-fly-in' : ''}`;
        if (shouldAnimate) {
          card.style.animationDelay = `${Math.min(flyIdx * 28, 420)}ms`;
          flyIdx++;
        }
        card.dataset.sigla = course.sigla;
        card.style.setProperty('--cat-color', cat ? cat.color : '#3584cc');
        card.style.gridColumn = String(colIdx);
        card.style.gridRow = String(rowOffset + 3);

        card.setAttribute('role', 'button');
        card.setAttribute('tabindex', '0');
        const actionHint = isGenerated
          ? 'Clic para mover a otro semestre o fijar'
          : 'Clic para mover a otro semestre o devolver al cajón';
        card.title = warns.length
          ? `${warns.map(w => w.text).join(' · ')} — ${actionHint}`
          : actionHint;

        const warnBadge = warns.length
          ? `<span class="card-warn-badge" title="${escapeHtml(warns.map(w => w.text).join(' · '))}">!</span>`
          : '';
        const pinBadge = isPinned
          ? '<span class="card-pin-badge" title="Ramo fijado manualmente">★</span>'
          : '';

        card.innerHTML = `
          <div class="card-head">
            <span class="card-sigla">${escapeHtml(course.sigla)}</span>
            <span class="card-head-right">
              ${warnBadge}
              ${pinBadge}
              <button type="button" class="card-info-btn" title="Ver programa y requisitos" aria-label="Información de ${escapeHtml(course.name)}">i</button>
            </span>
          </div>
          <div class="card-body">
            <div class="card-name">${escapeHtml(course.name)}</div>
            <span class="dictado-badge ${dictadoClass}">${escapeHtml(shortDictadoLabel(course.dictado))}</span>
          </div>
          <div class="card-foot">
            <div class="prereq-dots">${buildPrereqDotsHtml(course, completedCumulative)}</div>
            <span class="credit-box" title="Créditos SCT">${course.sct}</span>
          </div>
        `;

        card.querySelector('.card-info-btn').addEventListener('click', e => {
          e.stopPropagation();
          openDetailModal(course);
        });
        card.addEventListener('click', () => openMoveCourseModal(course.sigla));
        card.addEventListener('keydown', e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openMoveCourseModal(course.sigla);
          }
        });
        card.addEventListener('mouseenter', () => highlightRelations(course.sigla));
        card.addEventListener('mouseleave', clearRelations);

        board.appendChild(card);
      });

      for (const c of planList) completedCumulative.add(c.sigla);
    }

    lastAnimatedSiglas = new Set();
  }

  function renderPendingTray() {
    const trayEl = document.getElementById('pendingTray');
    const listEl = document.getElementById('pendingTrayList');
    const emptyEl = document.getElementById('pendingTrayEmpty');
    const countEl = document.getElementById('pendingTrayCount');
    const toggleBtn = document.getElementById('toggleTrayBtn');

    if (!trayEl || !listEl || customState.hasGenerated) return;

    trayEl.classList.toggle('is-collapsed', customState.trayCollapsed);
    document.body.classList.toggle('tray-collapsed', customState.active && customState.trayCollapsed);
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', String(!customState.trayCollapsed));

    const pending = getTrayCourses();
    if (countEl) countEl.textContent = String(pending.length);

    listEl.innerHTML = '';
    if (!pending.length) {
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;

    // Conjuntos de ramos completados antes del semestre activo y en el mismo semestre activo
    const completedBeforeActive = new Set(customState.approved);
    const sameActiveSem = new Set();
    for (const [s, sem] of Object.entries(customState.placements)) {
      if (sem < customState.activeSem) completedBeforeActive.add(s);
      else if (sem === customState.activeSem) sameActiveSem.add(s);
    }

    // Clasificar pendientes: disponibles ahora en activeSem primero, luego el resto
    const enriched = pending.map(c => {
      const reqCheck = opt.getUnmetPrereqs(c, completedBeforeActive, sameActiveSem);
      const parityOk = opt.isParityCompatible(c, customState.activeSem);
      const ready = reqCheck.met && parityOk;
      return { course: c, reqCheck, parityOk, ready };
    });

    enriched.sort((a, b) => {
      if (a.ready !== b.ready) return a.ready ? -1 : 1;
      if (a.reqCheck.met !== b.reqCheck.met) return a.reqCheck.met ? -1 : 1;
      if (a.course.semester !== b.course.semester) return a.course.semester - b.course.semester;
      return a.course.num - b.course.num;
    });

    for (const item of enriched) {
      const c = item.course;
      const cat = data.categories[c.category];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tray-card ${item.ready ? 'is-ready' : 'is-caution'}`;
      btn.style.setProperty('--cat-color', cat ? cat.color : '#3584cc');

      let flagHtml = '';
      if (!item.reqCheck.met) {
        flagHtml = '<span class="tray-flag tray-flag-warn">Falta req.</span>';
      } else if (!item.parityOk) {
        flagHtml = `<span class="tray-flag tray-flag-warn">Solo ${escapeHtml(c.dictado)}</span>`;
      } else {
        flagHtml = `<span class="tray-flag">${escapeHtml(shortDictadoLabel(c.dictado))}</span>`;
      }

      btn.title = `Insertar ${c.sigla} (${c.name}) en Semestre ${opt.toRoman(customState.activeSem)}`;
      btn.innerHTML = `
        <div class="tray-card-top">
          <span>${escapeHtml(c.sigla)}</span>
          <span>${c.sct} SCT</span>
        </div>
        <div class="tray-card-name">${escapeHtml(c.name)}</div>
        <div class="tray-card-foot">
          <span>Sem. ${opt.toRoman(c.semester)}</span>
          ${flagHtml}
        </div>
      `;

      btn.addEventListener('click', () => placeCourseManually(c.sigla, customState.activeSem));
      listEl.appendChild(btn);
    }
  }

  /* ===========================
     Modal mover / ajustar ramo planificado
     =========================== */
  function openMoveCourseModal(sigla) {
    const course = bySigla.get(sigla);
    if (!course) return;
    moveTargetSigla = sigla;

    const currentSem = customState.placements[sigla] || customState.activeSem;
    const isPinned = customState.pinned.includes(sigla);
    const cat = data.categories[course.category];

    document.getElementById('moveCourseHeader').style.background = cat ? cat.color : '#3584cc';
    document.getElementById('moveCourseSigla').textContent = `${course.sigla} · ${course.sct} SCT · ${course.dictado}`;
    document.getElementById('moveCourseTitle').textContent = course.name;

    const evaluation = opt.evaluatePlanWarnings({
      courses: data.courses,
      approvedSiglas: customState.approved,
      placements: customState.placements,
      maxSct: customState.maxSct,
    });
    const warns = evaluation.courseWarnings[sigla] || [];
    const semStat = evaluation.semesterStats[currentSem];
    const warnBox = document.getElementById('moveCourseWarnings');
    const warnMsgs = warns.map(w => w.text);
    if (semStat && semStat.overLimit) {
      warnMsgs.push(`Semestre ${opt.toRoman(currentSem)} tiene ${semStat.sct}/${customState.maxSct} SCT (+${semStat.diff})`);
    }
    if (warnMsgs.length) {
      warnBox.hidden = false;
      warnBox.innerHTML = warnMsgs.map(m => `<div class="move-warning-item">⚠ ${escapeHtml(m)}</div>`).join('');
    } else {
      warnBox.hidden = true;
      warnBox.innerHTML = '';
    }

    const grid = document.getElementById('moveCourseSemGrid');
    grid.innerHTML = '';
    const startSem = Math.max(1, customState.startSemester);
    const endSem = getEffectiveTotalSemesters();

    for (let s = startSem; s <= endSem; s++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const mismatch = !opt.isParityCompatible(course, s);
      btn.className = `move-sem-btn${s === currentSem ? ' is-current' : ''}${mismatch ? ' is-mismatch' : ''}`;
      btn.innerHTML = `${opt.toRoman(s)}<span>${opt.getSemesterParity(s)}</span>`;
      btn.addEventListener('click', () => {
        placeCourseManually(sigla, s);
        closeMoveCourseModal();
      });
      grid.appendChild(btn);
    }

    const pinBtn = document.getElementById('togglePinCourseBtn');
    pinBtn.textContent = isPinned ? 'Soltar fijación (★)' : 'Fijar en este semestre';

    const returnBtn = document.getElementById('returnToTrayBtn');
    if (returnBtn) returnBtn.hidden = Boolean(customState.hasGenerated);

    motion.openModal(document.getElementById('moveCourseModal'));
    syncScrollLock();
  }

  function closeMoveCourseModal() {
    motion.closeModal(document.getElementById('moveCourseModal'));
    moveTargetSigla = null;
    syncScrollLock();
  }

  /* ===========================
     Exportar a PNG completa y Compartir (seguro para Samsung Internet)
     =========================== */
  function dataUrlToBlob(dataUrl) {
    const parts = dataUrl.split(',');
    const mime = (parts[0].match(/:(.*?);/) || [])[1] || 'image/png';
    const bin = atob(parts[1]);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  async function ensureHtml2Canvas() {
    if (typeof window.html2canvas === 'function') return true;
    try {
      await new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://unpkg.com/html2canvas@1.4.1/dist/html2canvas.min.js';
        s.onload = resolve;
        s.onerror = reject;
        document.head.appendChild(s);
      });
      return typeof window.html2canvas === 'function';
    } catch {
      return false;
    }
  }

  async function generateMallaPngBlob() {
    const board = document.getElementById('mallaBoard');
    const legend = document.getElementById('categoryLegend');
    const ready = await ensureHtml2Canvas();
    if (!board || !ready) {
      showToast('No se pudo cargar el generador de imágenes.');
      return null;
    }

    const isCustom = customState.active;
    let visibleCols = data.totalSemesters;
    let exportTitle = 'Malla Interactiva';
    let exportSubtitle = `${data.career} · ${data.plan}`;
    let exportBadge = '';
    let filename = 'malla-interactiva.png';

    if (isCustom) {
      const startSem = Math.max(1, customState.startSemester);
      const endSem = getEffectiveTotalSemesters();
      visibleCols = Math.max(1, endSem - startSem + 1);
      exportTitle = 'Malla Personalizada';
      exportSubtitle = `${data.career} · ${data.plan}`;
      exportBadge = '';
      filename = 'malla-personalizada.png';
    } else {
      const approvedSet = getApprovedSet();
      const totalCourses = data.courses.length;
      const approvedCount = approvedSet.size;
      const pct = Math.round((approvedCount / totalCourses) * 100);
      const isUsm = state.creditSystem === 'usm';
      let totalCr = 0;
      let approvedCr = 0;
      for (const c of data.courses) {
        const v = isUsm ? (c.usm || 0) : c.sct;
        totalCr += v;
        if (approvedSet.has(c.sigla)) approvedCr += v;
      }
      exportBadge = `${approvedCount}/${totalCourses} ramos (${pct}%) · ${approvedCr}/${totalCr} ${isUsm ? 'USM' : 'SCT'}`;
    }

    const boardNaturalW = visibleCols * 150 + 32;
    const exportWidth = Math.max(760, boardNaturalW + 48);

    const wrapper = document.createElement('div');
    wrapper.style.position = 'fixed';
    wrapper.style.left = '-20000px';
    wrapper.style.top = '0';
    wrapper.style.width = `${exportWidth}px`;
    wrapper.style.padding = '24px';
    wrapper.style.background = '#ffffff';
    wrapper.style.color = '#1b202b';
    wrapper.style.fontFamily = "'Inter', -apple-system, BlinkMacSystemFont, sans-serif";
    wrapper.style.zIndex = '-1';
    wrapper.style.pointerEvents = 'none';

    const headerDiv = document.createElement('div');
    headerDiv.style.display = 'flex';
    headerDiv.style.alignItems = 'baseline';
    headerDiv.style.justifyContent = 'space-between';
    headerDiv.style.gap = '12px';
    headerDiv.style.marginBottom = '14px';
    headerDiv.style.paddingBottom = '10px';
    headerDiv.style.borderBottom = '1px solid #dfe3ec';

    const badgeHtml = exportBadge
      ? `<div style="font-size:12px;font-weight:700;color:#4338ca;background:#eef2ff;padding:5px 11px;border-radius:999px;white-space:nowrap;">${escapeHtml(exportBadge)}</div>`
      : '';
    headerDiv.innerHTML = `
      <div>
        <div style="font-family:'Plus Jakarta Sans','Inter',sans-serif;font-size:20px;font-weight:800;color:#1b202b;">${escapeHtml(exportTitle)}</div>
        <div style="font-size:12.5px;color:#5a6375;margin-top:2px;">${escapeHtml(exportSubtitle)}</div>
      </div>
      ${badgeHtml}
    `;
    wrapper.appendChild(headerDiv);

    const boardClone = board.cloneNode(true);
    boardClone.removeAttribute('id');
    boardClone.classList.remove('is-mode-exiting', 'is-mode-preenter');
    boardClone.style.margin = '0 auto';
    boardClone.style.opacity = '1';
    boardClone.style.transform = 'none';
    boardClone.style.animation = 'none';
    boardClone.querySelectorAll('.is-active-column').forEach(el => el.classList.remove('is-active-column'));
    boardClone.querySelectorAll('.card-fly-in, .just-unlocked, .just-approved').forEach(el => {
      el.classList.remove('card-fly-in', 'just-unlocked', 'just-approved');
      el.style.animation = 'none';
    });
    boardClone.querySelectorAll('.custom-col-empty').forEach(el => el.remove());

    // Fijar dimensiones explícitas en SVG de tachado rojo para renderizado nítido en html2canvas
    const liveCard = board.querySelector('.course-card');
    const cardRect = liveCard ? liveCard.getBoundingClientRect() : { width: 142, height: 148 };
    const svgW = Math.round(cardRect.width) || 142;
    const svgH = Math.round(cardRect.height) || 148;
    boardClone.querySelectorAll('.approved-slash').forEach(svg => {
      svg.setAttribute('width', String(svgW));
      svg.setAttribute('height', String(svgH));
      svg.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
      svg.querySelectorAll('line').forEach(line => {
        line.setAttribute('x1', '0');
        line.setAttribute('y1', String(svgH));
        line.setAttribute('x2', String(svgW));
        line.setAttribute('y2', '0');
        if (line.classList.contains('slash-shadow')) {
          line.setAttribute('stroke', 'rgba(255, 255, 255, 0.55)');
          line.setAttribute('stroke-width', '7');
        } else {
          line.setAttribute('stroke', '#dc2626');
          line.setAttribute('stroke-width', '4.5');
        }
      });
    });

    wrapper.appendChild(boardClone);

    if (isCustom) {
      const notices = document.getElementById('customNotices');
      if (notices && !notices.hidden && notices.children.length > 0) {
        const noticesClone = notices.cloneNode(true);
        noticesClone.removeAttribute('id');
        noticesClone.removeAttribute('hidden');
        noticesClone.style.maxWidth = 'none';
        noticesClone.style.margin = '16px 0 0 0';

        noticesClone.querySelectorAll('.notice-card').forEach(card => {
          card.classList.add('is-open');
          card.style.animation = 'none';
          const toggleBtn = card.querySelector('.notice-toggle');
          if (toggleBtn) {
            const headerEl = document.createElement('div');
            headerEl.className = 'notice-toggle';
            headerEl.style.cursor = 'default';
            headerEl.style.paddingBottom = '5px';
            Array.from(toggleBtn.childNodes).forEach(node => {
              if (node.nodeType === 1 && node.tagName.toLowerCase() === 'svg') return;
              headerEl.appendChild(node.cloneNode(true));
            });
            toggleBtn.replaceWith(headerEl);
          }
          const collapseEl = card.querySelector('.notice-body-collapse');
          if (collapseEl) {
            collapseEl.style.display = 'block';
            collapseEl.style.opacity = '1';
          }
          const bodyEl = card.querySelector('.notice-body');
          if (bodyEl) {
            bodyEl.hidden = false;
            bodyEl.removeAttribute('hidden');
          }
        });

        wrapper.appendChild(noticesClone);
      }
    }

    if (legend) {
      const legendClone = legend.cloneNode(true);
      legendClone.removeAttribute('id');
      legendClone.style.marginTop = '16px';
      legendClone.style.paddingTop = '12px';
      legendClone.style.borderTop = '1px solid #dfe3ec';
      wrapper.appendChild(legendClone);
    }

    document.body.appendChild(wrapper);

    try {
      // Escala alta (hasta 3x) respetando el límite seguro de canvas en iOS/móviles (~14.5 MP y <= 4096px por lado)
      const estH = Math.max(wrapper.scrollHeight || 1100, 500);
      const areaScale = Math.sqrt(14500000 / (exportWidth * estH));
      const dimScale = 4096 / Math.max(exportWidth, estH);
      const scale = Math.max(1.8, Math.min(3, Math.floor(Math.min(areaScale, dimScale) * 10) / 10));
      const canvas = await window.html2canvas(wrapper, {
        scale,
        width: exportWidth,
        windowWidth: exportWidth + 40,
        scrollX: 0,
        scrollY: 0,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });

      let blob = await new Promise(resolve => {
        if (canvas.toBlob) canvas.toBlob(resolve, 'image/png');
        else resolve(null);
      });
      if (!blob) blob = dataUrlToBlob(canvas.toDataURL('image/png'));
      return { blob, filename };
    } finally {
      wrapper.remove();
    }
  }

  function triggerBlobDownload(blob, filename) {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async function tryNativeShareFile(file) {
    if (!navigator.share) return { ok: false, aborted: false };
    try {
      await navigator.share({
        files: [file],
        title: customState.active ? 'Malla Personalizada' : 'Malla Interactiva',
      });
      return { ok: true, aborted: false };
    } catch (err) {
      if (err && err.name === 'AbortError') return { ok: false, aborted: true };
      try {
        await navigator.share({ files: [file] });
        return { ok: true, aborted: false };
      } catch (err2) {
        if (err2 && err2.name === 'AbortError') return { ok: false, aborted: true };
        return { ok: false, aborted: false, error: err2 };
      }
    }
  }

  function openExportReadyModal(file, blob, filename) {
    closeExportReadyModal();
    const blobUrl = URL.createObjectURL(blob);
    pendingShare = { file, blob, blobUrl, filename };

    const img = document.getElementById('exportPreviewImg');
    if (img) img.src = blobUrl;

    const dlLink = document.getElementById('downloadNowLink');
    if (dlLink) {
      dlLink.href = blobUrl;
      dlLink.download = filename;
    }

    const sendBtn = document.getElementById('sendNowBtn');
    if (sendBtn) {
      const canShare = Boolean(navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] })));
      sendBtn.hidden = !canShare;
    }

    motion.openModal(document.getElementById('exportReadyModal'));
    syncScrollLock();
  }

  function closeExportReadyModal() {
    const modal = document.getElementById('exportReadyModal');
    motion.closeModal(modal);
    if (pendingShare && pendingShare.blobUrl) {
      const oldUrl = pendingShare.blobUrl;
      setTimeout(() => URL.revokeObjectURL(oldUrl), 30000);
    }
    pendingShare = null;
    syncScrollLock();
  }

  async function handleExportMalla(shouldShare) {
    setExportPopoverOpen(false);
    showToast('Generando imagen completa de la malla...');
    try {
      const result = await generateMallaPngBlob();
      if (!result || !result.blob) {
        showToast('No se pudo generar la imagen.');
        return;
      }

      if (!shouldShare) {
        triggerBlobDownload(result.blob, result.filename);
        showToast('Malla descargada como imagen');
        return;
      }

      const file = new File([result.blob], result.filename, { type: 'image/png' });
      const canShareFiles = Boolean(navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] })));

      if (canShareFiles) {
        const res = await tryNativeShareFile(file);
        if (res.ok || res.aborted) return;
        openExportReadyModal(file, result.blob, result.filename);
        return;
      }

      triggerBlobDownload(result.blob, result.filename);
      showToast('Imagen descargada (compartir archivos no disponible en este navegador)');
    } catch {
      showToast('Error al generar la imagen de la malla');
    }
  }

  /* ===========================
     Eventos e inicialización
     =========================== */
  function bindEvents() {
    const on = (id, ev, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(ev, fn);
    };

    // Menú desplegable lateral
    const navDrawer = document.getElementById('navDrawer');
    const navBackdrop = document.getElementById('navBackdrop');
    const navToggleBtn = document.getElementById('navToggleBtn');

    const setNavOpen = open => {
      if (!navDrawer || !navBackdrop || !navToggleBtn) return;
      if (open) setExportPopoverOpen(false);
      motion.setDrawerOpen(navDrawer, navBackdrop, navToggleBtn, open);
      syncScrollLock();
    };

    on('navToggleBtn', 'click', () => setNavOpen(!motion.isDrawerOpen(navDrawer)));
    on('navBackdrop', 'click', () => setNavOpen(false));
    on('navCloseBtn', 'click', () => setNavOpen(false));

    // Selector de Universidad, Carrera y Plan (Opción B)
    on('planSelectorBtn', 'click', openPlanPickerModal);
    on('closePlanPickerBtn', 'click', closePlanPickerModal);
    on('planPickerModal', 'click', e => {
      if (e.target.id === 'planPickerModal') closePlanPickerModal();
    });
    on('pickerCareerSearch', 'input', renderPlanPickerModal);
    on('pickerSearchClear', 'click', () => {
      const searchInput = document.getElementById('pickerCareerSearch');
      if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
      }
      renderPlanPickerModal();
    });
    on('applyPlanPickerBtn', 'click', () => {
      const targetId = pickerDraft.planId;
      closePlanPickerModal();
      if (targetId && targetId !== data.id) {
        switchActivePlan(targetId);
      }
    });

    // Controles modo normal
    on('clearApprovedBtn', 'click', () => {
      state.approved = [];
      saveState();
      render(false);
    });
    on('toggleCreditsBtn', 'click', () => {
      state.creditSystem = state.creditSystem === 'sct' ? 'usm' : 'sct';
      saveState();
      render(false);
    });

    // Botón alternador Malla personalizada <-> Malla original
    on('customModeToggleBtn', 'click', () => {
      if (customState.active) {
        exitCustomMode();
      } else {
        if (!state.approved.length) return;
        enterCustomMode();
      }
    });

    // Popover de exportar / compartir
    on('exportToggleBtn', 'click', e => {
      e.stopPropagation();
      const pop = document.getElementById('exportPopover');
      setExportPopoverOpen(pop ? !motion.isPopoverOpen(pop) : false);
    });
    on('downloadMallaPngOption', 'click', () => handleExportMalla(false));
    on('sendMallaPngOption', 'click', () => handleExportMalla(true));
    document.addEventListener('click', e => {
      const pop = document.getElementById('exportPopover');
      const btn = document.getElementById('exportToggleBtn');
      if (pop && motion.isPopoverOpen(pop) && !pop.contains(e.target) && (!btn || !btn.contains(e.target))) {
        setExportPopoverOpen(false);
      }
    });

    // Barra de controles personalizados
    on('activeSemSlider', 'input', e => setStartSemester(e.target.value, true));
    on('prevSemBtn', 'click', () => setStartSemester(customState.startSemester - 1, true));
    on('nextSemBtn', 'click', () => setStartSemester(customState.startSemester + 1, true));

    on('maxSctInput', 'input', e => {
      const raw = parseInt(e.target.value, 10);
      if (!Number.isFinite(raw)) return;
      customState.maxSct = Math.max(10, Math.min(80, raw));
      renderCustomMode();
    });
    on('maxSctInput', 'blur', e => {
      const raw = parseInt(e.target.value, 10);
      customState.maxSct = Number.isFinite(raw) ? Math.max(10, Math.min(80, raw)) : 35;
      e.target.value = String(customState.maxSct);
      renderCustomMode();
    });

    on('generatePlanBtn', 'click', runAutoGenerate);
    on('customHelpBtn', 'click', openCustomWelcomeModal);
    on('savePlanQuickBtn', 'click', saveCurrentCustomPlan);
    on('resetCustomPlanBtn', 'click', resetCustomPlan);

    // Ventana de bienvenida / ayuda de Malla personalizada
    on('closeWelcomeModalBtn', 'click', closeCustomWelcomeModal);
    on('welcomeDontShowAgain', 'change', e => {
      setWelcomeHidden(Boolean(e.target.checked));
    });

    // Cajón inferior colapsable
    on('trayHeader', 'click', () => {
      customState.trayCollapsed = !customState.trayCollapsed;
      renderPendingTray();
    });
    on('toggleTrayBtn', 'click', e => {
      e.stopPropagation();
      customState.trayCollapsed = !customState.trayCollapsed;
      renderPendingTray();
    });

    // Modal detalle
    on('closeDetailBtn', 'click', closeDetailModal);
    on('detailModal', 'click', e => {
      if (e.target.id === 'detailModal') closeDetailModal();
    });

    // Modal mover / ajustar ramo
    on('closeMoveCourseBtn', 'click', closeMoveCourseModal);
    on('moveCourseModal', 'click', e => {
      if (e.target.id === 'moveCourseModal') closeMoveCourseModal();
    });
    on('togglePinCourseBtn', 'click', () => {
      if (!moveTargetSigla) return;
      if (customState.pinned.includes(moveTargetSigla)) {
        customState.pinned = customState.pinned.filter(s => s !== moveTargetSigla);
        showToast(`${moveTargetSigla} liberado para optimización`);
      } else {
        customState.pinned.push(moveTargetSigla);
        showToast(`${moveTargetSigla} fijado en Semestre ${opt.toRoman(customState.placements[moveTargetSigla])}`);
      }
      closeMoveCourseModal();
      renderCustomMode();
    });
    on('returnToTrayBtn', 'click', () => {
      const target = moveTargetSigla;
      closeMoveCourseModal();
      if (target && !customState.hasGenerated) {
        removeCourseToTray(target);
        showToast(`${target} devuelto al cajón`);
      }
    });

    // Modal respaldo compartir
    on('closeExportReadyBtn', 'click', closeExportReadyModal);
    on('exportReadyModal', 'click', e => {
      if (e.target.id === 'exportReadyModal') closeExportReadyModal();
    });
    on('sendNowBtn', 'click', async () => {
      if (!pendingShare) return;
      const { file, blob, filename } = pendingShare;
      const res = await tryNativeShareFile(file);
      if (res.ok || res.aborted) {
        closeExportReadyModal();
      } else {
        triggerBlobDownload(blob, filename);
        showToast('Imagen descargada');
        closeExportReadyModal();
      }
    });

    // Escape cierra lo que esté abierto
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      const exportPop = document.getElementById('exportPopover');
      const exportReady = document.getElementById('exportReadyModal');
      const planPicker = document.getElementById('planPickerModal');
      const welcomeModal = document.getElementById('customWelcomeModal');
      const moveModal = document.getElementById('moveCourseModal');
      const detailModal = document.getElementById('detailModal');

      if (exportPop && motion.isPopoverOpen(exportPop)) setExportPopoverOpen(false);
      else if (exportReady && motion.isModalOpen(exportReady)) closeExportReadyModal();
      else if (planPicker && motion.isModalOpen(planPicker)) closePlanPickerModal();
      else if (welcomeModal && motion.isModalOpen(welcomeModal)) closeCustomWelcomeModal();
      else if (moveModal && motion.isModalOpen(moveModal)) closeMoveCourseModal();
      else if (detailModal && motion.isModalOpen(detailModal)) closeDetailModal();
      else if (motion.isDrawerOpen(navDrawer)) setNavOpen(false);
    });
  }

  renderPlanSelectorPill();
  renderLegend();
  bindEvents();
  render(false);
})();
