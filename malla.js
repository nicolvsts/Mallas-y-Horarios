(() => {
  'use strict';

  const STORAGE_KEY = 'malla-civ-1115-state-v1';
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

  const data = window.MALLA_DATA;
  if (!data) return;

  const bySigla = new Map(data.courses.map(c => [c.sigla, c]));

  // Mapa de dependientes directos (qué ramos usan a cada sigla como prerrequisito)
  const dependentsMap = new Map();
  for (const c of data.courses) dependentsMap.set(c.sigla, new Set());
  for (const c of data.courses) {
    for (const group of c.prereqGroups) {
      for (const reqSigla of group) {
        if (dependentsMap.has(reqSigla)) {
          dependentsMap.get(reqSigla).add(c.sigla);
        }
      }
    }
  }

  let state = loadState();
  let previousUnlocked = new Set();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { approved: [], creditSystem: 'sct', dictadoFilter: 'all' };
      const parsed = JSON.parse(raw);
      return {
        approved: Array.isArray(parsed.approved) ? parsed.approved.filter(s => bySigla.has(s)) : [],
        creditSystem: parsed.creditSystem === 'usm' ? 'usm' : 'sct',
        dictadoFilter: ['all', 'Impar', 'Par'].includes(parsed.dictadoFilter) ? parsed.dictadoFilter : 'all',
      };
    } catch {
      return { approved: [], creditSystem: 'sct', dictadoFilter: 'all' };
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function getApprovedSet() {
    return new Set(state.approved);
  }

  /**
   * Un ramo está desbloqueado si no tiene prerrequisitos o si al menos uno
   * de sus grupos (OR) tiene todos sus prerrequisitos (AND) aprobados.
   */
  function isUnlocked(course, approvedSet) {
    if (!course.prereqGroups || course.prereqGroups.length === 0) return true;
    return course.prereqGroups.some(group => group.every(sigla => approvedSet.has(sigla)));
  }

  function matchesDictadoFilter(course, filter) {
    if (filter === 'all') return true;
    if (course.dictado === 'Ambos' || course.dictado === 'Según oferta' || course.dictado === 'No especificado') {
      return true;
    }
    return course.dictado === filter;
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

  function toggleCourse(sigla) {
    const approvedSet = getApprovedSet();
    if (approvedSet.has(sigla)) {
      approvedSet.delete(sigla);
    } else {
      approvedSet.add(sigla);
    }
    state.approved = Array.from(approvedSet);
    saveState();
    render(true);
  }

  function toggleSemester(semesterNumber) {
    const semCourses = data.courses.filter(c => c.semester === semesterNumber);
    const approvedSet = getApprovedSet();
    const allApproved = semCourses.every(c => approvedSet.has(c.sigla));
    for (const c of semCourses) {
      if (allApproved) {
        approvedSet.delete(c.sigla);
      } else {
        approvedSet.add(c.sigla);
      }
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

    document.getElementById('detailSigla').textContent = `${course.sigla} · Ramo #${course.num} · Semestre ${ROMAN[course.semester - 1]}`;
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
      : `${course.sct} SCT (USM no especificado)`;

    const unlocks = Array.from(dependentsMap.get(course.sigla) || [])
      .map(s => {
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
        <h3>Requisitos (Plan 1115)</h3>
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

    document.getElementById('detailModal').hidden = false;
    syncScrollLock();
  }

  function closeDetailModal() {
    document.getElementById('detailModal').hidden = true;
    syncScrollLock();
  }

  function syncScrollLock() {
    const navDrawer = document.getElementById('navDrawer');
    const detailModal = document.getElementById('detailModal');
    const lock = Boolean(
      (navDrawer && navDrawer.classList.contains('open')) ||
      (detailModal && !detailModal.hidden)
    );
    document.documentElement.classList.toggle('scroll-locked', lock);
    document.body.classList.toggle('scroll-locked', lock);
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str ?? '';
    return div.innerHTML;
  }

  function renderLegend() {
    const legend = document.getElementById('categoryLegend');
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

  function render(animateNewlyUnlocked = false) {
    const board = document.getElementById('mallaBoard');
    const approvedSet = getApprovedSet();
    const currentUnlocked = new Set();

    for (const c of data.courses) {
      if (!approvedSet.has(c.sigla) && isUnlocked(c, approvedSet)) {
        currentUnlocked.add(c.sigla);
      }
    }

    const newlyUnlocked = new Set();
    if (animateNewlyUnlocked) {
      for (const s of currentUnlocked) {
        if (!previousUnlocked.has(s)) newlyUnlocked.add(s);
      }
    }
    previousUnlocked = currentUnlocked;

    board.innerHTML = '';

    const totalSemesters = data.totalSemesters;
    const totalRows = data.totalRows || 6;
    const totalYears = Math.ceil(totalSemesters / 2);

    board.style.gridTemplateColumns = `repeat(${totalSemesters}, var(--card-width))`;
    board.style.gridTemplateRows = `auto auto repeat(${totalRows}, minmax(120px, 1fr))`;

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

    // Fila 2: encabezados de semestres
    for (let semNum = 1; semNum <= totalSemesters; semNum++) {
      const semCourses = data.courses.filter(c => c.semester === semNum);
      const semSct = semCourses.reduce((acc, c) => acc + c.sct, 0);
      const semBtn = document.createElement('button');
      semBtn.type = 'button';
      semBtn.className = 'semester-header';
      semBtn.title = `Clic para marcar o desmarcar todo el Semestre ${ROMAN[semNum - 1]}`;
      semBtn.style.gridColumn = String(semNum);
      semBtn.style.gridRow = '2';
      semBtn.innerHTML = `
        <span class="sem-roman">${ROMAN[semNum - 1]}</span>
        <span class="sem-meta">
          <span>${semSct} SCT</span>
          <span class="sem-parity">${semNum % 2 === 1 ? 'Impar' : 'Par'}</span>
        </span>
      `;
      semBtn.addEventListener('click', () => toggleSemester(semNum));
      board.appendChild(semBtn);
    }

    // Filas 3..N: asignaturas ubicadas en su (semestre, fila) exacta para mantener dependencias alineadas
    for (const course of data.courses) {
      const cat = data.categories[course.category];
      const approved = approvedSet.has(course.sigla);
      const unlocked = !approved && currentUnlocked.has(course.sigla);
      const stateClass = approved
        ? 'state-approved'
        : unlocked
          ? 'state-unlocked'
          : 'state-locked';

      const dimmed = !matchesDictadoFilter(course, state.dictadoFilter);

      const card = document.createElement('div');
      card.className = `course-card ${stateClass}${newlyUnlocked.has(course.sigla) ? ' just-unlocked' : ''}${dimmed ? ' filter-dimmed' : ''}`;
      card.dataset.sigla = course.sigla;
      card.style.setProperty('--cat-color', cat ? cat.color : '#3584cc');
      card.style.gridColumn = String(course.semester);
      card.style.gridRow = String((course.row || 1) + 2);
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.setAttribute(
        'aria-label',
        `${course.sigla} ${course.name}, ${course.sct} créditos SCT, se dicta en ${course.dictado}, estado: ${approved ? 'aprobado' : unlocked ? 'disponible' : 'bloqueado'}`
      );

      // Círculos de prerrequisitos (y correquisitos)
      const prereqHtmlParts = [];
      course.prereqGroups.forEach((group, gIdx) => {
        if (gIdx > 0) prereqHtmlParts.push('<span class="prereq-or">ó</span>');
        group.forEach(reqSigla => {
          const reqCourse = bySigla.get(reqSigla);
          if (!reqCourse) return;
          const reqCat = data.categories[reqCourse.category];
          const isMet = approvedSet.has(reqSigla);
          prereqHtmlParts.push(
            `<span class="prereq-dot${isMet ? ' met' : ''}" style="background:${reqCat ? reqCat.color : '#555'}" title="Prerrequisito: ${escapeHtml(reqCourse.sigla)} - ${escapeHtml(reqCourse.name)}">${reqCourse.num}</span>`
          );
        });
      });
      for (const coSigla of course.coreqs || []) {
        const coCourse = bySigla.get(coSigla);
        if (!coCourse) continue;
        const coCat = data.categories[coCourse.category];
        const isMet = approvedSet.has(coSigla);
        prereqHtmlParts.push(
          `<span class="prereq-dot is-coreq${isMet ? ' met' : ''}" style="background:${coCat ? coCat.color : '#555'}" title="Correquisito: ${escapeHtml(coCourse.sigla)} - ${escapeHtml(coCourse.name)}">${coCourse.num}</span>`
        );
      }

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
          <div class="prereq-dots">${prereqHtmlParts.join('')}</div>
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
    }

    renderStats(approvedSet, currentUnlocked);
    syncFilterButtons();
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
  }

  function syncFilterButtons() {
    document.querySelectorAll('.filter-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.filter === state.dictadoFilter);
    });
  }

  function bindEvents() {
    // Menú desplegable lateral
    const navToggleBtn = document.getElementById('navToggleBtn');
    const navDrawer = document.getElementById('navDrawer');
    const navBackdrop = document.getElementById('navBackdrop');

    const setNavOpen = open => {
      if (!navDrawer || !navBackdrop || !navToggleBtn) return;
      navDrawer.classList.toggle('open', open);
      navDrawer.setAttribute('aria-hidden', String(!open));
      navToggleBtn.setAttribute('aria-expanded', String(open));
      navBackdrop.hidden = !open;
      syncScrollLock();
    };

    if (navToggleBtn) {
      navToggleBtn.addEventListener('click', () => {
        setNavOpen(!navDrawer.classList.contains('open'));
      });
    }
    if (navBackdrop) {
      navBackdrop.addEventListener('click', () => setNavOpen(false));
    }
    const navCloseBtn = document.getElementById('navCloseBtn');
    if (navCloseBtn) {
      navCloseBtn.addEventListener('click', () => setNavOpen(false));
    }

    document.getElementById('clearApprovedBtn').addEventListener('click', () => {
      state.approved = [];
      saveState();
      render(false);
    });

    document.getElementById('toggleCreditsBtn').addEventListener('click', () => {
      state.creditSystem = state.creditSystem === 'sct' ? 'usm' : 'sct';
      saveState();
      render(false);
    });

    document.querySelectorAll('.filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.dictadoFilter = btn.dataset.filter;
        saveState();
        render(false);
      });
    });

    document.getElementById('closeDetailBtn').addEventListener('click', closeDetailModal);
    document.getElementById('detailModal').addEventListener('click', e => {
      if (e.target.id === 'detailModal') closeDetailModal();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (navDrawer && navDrawer.classList.contains('open')) setNavOpen(false);
        else if (!document.getElementById('detailModal').hidden) closeDetailModal();
      }
    });
  }

  renderLegend();
  bindEvents();
  render(false);
})();
