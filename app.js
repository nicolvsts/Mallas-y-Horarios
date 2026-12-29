(() => {
  'use strict';

  const STORAGE_KEY = 'horario-uni-state-v3';
  const BLOCK_HEIGHT = 96;
  const WHEEL_ITEM_H = 38;

  const DAYS = [
    { id: 1, name: 'Lunes' },
    { id: 2, name: 'Martes' },
    { id: 3, name: 'Miércoles' },
    { id: 4, name: 'Jueves' },
    { id: 5, name: 'Viernes' },
    { id: 6, name: 'Sábado' },
  ];

  const BASE_BLOCK_COUNT = 8;

  const BLOCKS = [
    { id: '1-2',   label: '1-2',   time: '08:15 - 09:25' },
    { id: '3-4',   label: '3-4',   time: '09:40 - 10:50' },
    { id: '5-6',   label: '5-6',   time: '11:05 - 12:15' },
    { id: '7-8',   label: '7-8',   time: '12:30 - 13:40' },
    { id: '9-10',  label: '9-10',  time: '14:40 - 15:50', afterLunch: true },
    { id: '11-12', label: '11-12', time: '16:05 - 17:15' },
    { id: '13-14', label: '13-14', time: '17:30 - 18:40' },
    { id: '15-16', label: '15-16', time: '18:50 - 20:00' },
    { id: '17-18', label: '17-18', time: '20:10 - 21:20' },
    { id: '19-20', label: '19-20', time: '21:30 - 22:40' },
  ];

  const BLOCK_INDEX = new Map(BLOCKS.map((b, i) => [b.id, i]));

  const PALETTE = [
    '#4f46e5', // Índigo
    '#0ea5e9', // Celeste
    '#10b981', // Esmeralda
    '#f59e0b', // Ámbar
    '#f43f5e', // Rosa coral
    '#8b5cf6', // Violeta
    '#14b8a6', // Turquesa
    '#ec4899', // Fucsia
    '#6366f1', // Lavanda intenso
    '#f97316', // Naranja
  ];

  const DEFAULT_STATE = {
    title: 'Mi Horario Universitario',
    subtitle: '',
    theme: 'light',
    cardStyle: 'soft',
    showSaturday: false,
    showType: true,
    showRoom: true,
    courses: [],
  };

  let state = loadState();
  let selectedColor = PALETTE[0];
  let selectedSlotType = 'Cátedra';
  let toastTimer = null;

  // Estado del modal de bloque y ruletas
  let slotModalState = {
    originalCourseId: null,
    courseId: null,
    slotId: null,
    dayId: 1,
    blockId: BLOCKS[0].id,
    span: 1,
    useWheels: true,
  };

  // Estado temporal de drag & drop, redimensionado y compartir
  let dragPayload = null;
  let suppressNextBlockClick = false;
  let pendingShare = null; // { file, blob, blobUrl, filename }
  let pendingSigaImport = null; // resultado parseado pendiente de confirmar reemplazo/fusión

  /* ===========================
     Bloqueo de scroll de fondo cuando hay ventanas/menús abiertos
     =========================== */
  function syncScrollLock() {
    const drawer = document.getElementById('navDrawer');
    const drawerOpen = Boolean(drawer && drawer.classList.contains('open'));
    const modalIds = [
      'coursesManagerModal',
      'courseModal',
      'slotModal',
      'customizeModal',
      'exportReadyModal',
      'importProgressModal',
      'importConfirmModal',
    ];
    const anyModalOpen = modalIds.some(id => {
      const el = document.getElementById(id);
      return el && !el.hidden;
    });
    const lock = drawerOpen || anyModalOpen;
    document.documentElement.classList.toggle('scroll-locked', lock);
    document.body.classList.toggle('scroll-locked', lock);
  }

  /* ===========================
     Utilidades
     =========================== */
  function cloneDefault() {
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }

  function normalizeRoomKey(room) {
    return String(room || '')
      .trim()
      .replace(/^sala\s+/i, '')
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  function mergeAdjacentSlotsInCourse(course) {
    if (!course || !Array.isArray(course.slots) || course.slots.length < 2) return 0;

    const byDay = new Map();
    const other = [];
    for (const s of course.slots) {
      const startIdx = BLOCK_INDEX.get(s.blockId);
      if (startIdx == null) {
        other.push(s);
        continue;
      }
      const day = Number(s.day);
      if (!byDay.has(day)) byDay.set(day, []);
      const span = Math.min(Math.max(1, Number(s.span) || 1), BLOCKS.length - startIdx);
      byDay.get(day).push({
        slot: s,
        startIdx,
        endIdx: startIdx + span,
        typeKey: String(s.type || '').trim().toLowerCase(),
        roomKey: normalizeRoomKey(s.room),
      });
    }

    let mergedCount = 0;
    const result = [...other];

    for (const entries of byDay.values()) {
      entries.sort((a, b) => a.startIdx - b.startIdx || a.endIdx - b.endIdx);
      const dayMerged = [];

      for (const entry of entries) {
        const prev = dayMerged.find(
          item =>
            item.typeKey === entry.typeKey &&
            item.roomKey === entry.roomKey &&
            entry.startIdx <= item.endIdx &&
            entry.endIdx >= item.startIdx
        );
        if (prev) {
          const newStart = Math.min(prev.startIdx, entry.startIdx);
          const newEnd = Math.max(prev.endIdx, entry.endIdx);
          prev.startIdx = newStart;
          prev.endIdx = newEnd;
          prev.slot.blockId = BLOCKS[newStart].id;
          prev.slot.span = newEnd - newStart;
          if (!prev.slot.room && entry.slot.room) prev.slot.room = entry.slot.room;
          mergedCount++;
        } else {
          dayMerged.push({ ...entry, slot: { ...entry.slot } });
        }
      }

      for (const item of dayMerged) result.push(item.slot);
    }

    course.slots = result;
    return mergedCount;
  }

  function mergeAllAdjacentSlots(coursesList = state.courses) {
    let total = 0;
    for (const c of coursesList || []) {
      total += mergeAdjacentSlotsInCourse(c);
    }
    return total;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return cloneDefault();
      const parsed = JSON.parse(raw);
      const loaded = {
        ...cloneDefault(),
        ...parsed,
        courses: Array.isArray(parsed.courses) ? parsed.courses : [],
      };
      mergeAllAdjacentSlots(loaded.courses);
      return loaded;
    } catch {
      return cloneDefault();
    }
  }

  function saveState() {
    mergeAllAdjacentSlots(state.courses);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignorar si almacenamiento local no está disponible
    }
  }

  function uid(prefix = 'id') {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function hexToRgb(hex) {
    const clean = (hex || '#4f46e5').replace('#', '');
    const full = clean.length === 3
      ? clean.split('').map(c => c + c).join('')
      : clean;
    const num = parseInt(full, 16) || 0;
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255,
    };
  }

  function darkenHex(hex, amount) {
    const { r, g, b } = hexToRgb(hex);
    const f = 1 - amount;
    return `rgb(${Math.round(r * f)}, ${Math.round(g * f)}, ${Math.round(b * f)})`;
  }

  function getEventColors(hex) {
    const { r, g, b } = hexToRgb(hex);
    const isDark = state.theme === 'dark';
    return {
      color: hex,
      bg: isDark ? `rgba(${r}, ${g}, ${b}, 0.22)` : `rgba(${r}, ${g}, ${b}, 0.13)`,
      border: isDark ? `rgba(${r}, ${g}, ${b}, 0.48)` : `rgba(${r}, ${g}, ${b}, 0.35)`,
      text: isDark ? '#f3f4f6' : darkenHex(hex, 0.38),
    };
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str ?? '';
    return div.innerHTML;
  }

  function formatProfessor(name) {
    const clean = String(name || '').trim();
    if (!clean) return '';
    if (/^prof\.?\s+/i.test(clean)) {
      return clean.replace(/^prof\.?\s+/i, 'Prof. ');
    }
    return `Prof. ${clean}`;
  }

  function getVisibleDays() {
    return DAYS.filter(d => (d.id === 6 ? state.showSaturday : true));
  }

  function getVisibleBlocks() {
    let needed = BASE_BLOCK_COUNT;
    for (const c of state.courses) {
      for (const s of c.slots || []) {
        const idx = BLOCK_INDEX.get(s.blockId);
        if (idx == null) continue;
        const end = idx + Math.max(1, Number(s.span) || 1);
        if (end > needed) needed = Math.min(BLOCKS.length, end);
      }
    }
    return BLOCKS.slice(0, needed);
  }

  function getClampedSpan(startIdx, rawSpan) {
    const span = Math.max(1, Number(rawSpan) || 1);
    const maxLen = Math.max(BASE_BLOCK_COUNT, getVisibleBlocks().length);
    return Math.min(span, Math.max(1, BLOCKS.length - startIdx), Math.max(1, maxLen - startIdx));
  }

  function getBlockRangeLabel(startIdx, span) {
    const first = BLOCKS[startIdx];
    const last = BLOCKS[Math.min(BLOCKS.length - 1, startIdx + span - 1)];
    if (!first || !last) return '';
    return span === 1 ? `Bloque ${first.label}` : `Bloques ${first.label} a ${last.label}`;
  }

  function clearDragHighlight() {
    document.querySelectorAll('.slot-cell.drag-over, .slot-cell.resize-target').forEach(el => {
      el.classList.remove('drag-over', 'resize-target');
      el.style.removeProperty('--drop-color');
      el.style.removeProperty('--drop-bg');
    });
  }

  /* ===========================
     Menús desplegables (☰ y Compartir)
     =========================== */
  function setNavOpen(open) {
    const drawer = document.getElementById('navDrawer');
    const backdrop = document.getElementById('navBackdrop');
    const toggle = document.getElementById('navToggleBtn');
    if (!drawer || !backdrop || !toggle) return;
    if (open) setExportPopoverOpen(false);
    drawer.classList.toggle('open', open);
    drawer.setAttribute('aria-hidden', String(!open));
    toggle.setAttribute('aria-expanded', String(open));
    backdrop.hidden = !open;
    syncScrollLock();
  }

  function setExportPopoverOpen(open) {
    const menu = document.getElementById('exportPopover');
    const toggle = document.getElementById('exportToggleBtn');
    if (!menu || !toggle) return;
    if (open) setNavOpen(false);
    menu.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }

  /* ===========================
     Cálculo de solapamientos por día
     =========================== */
  function layoutDayEvents(events) {
    if (!events.length) return [];

    const sorted = [...events].sort((a, b) => a.startIdx - b.startIdx || b.endIdx - a.endIdx);
    const groups = [];
    let currentGroup = [];
    let groupEnd = -1;

    for (const ev of sorted) {
      if (!currentGroup.length || ev.startIdx < groupEnd) {
        currentGroup.push(ev);
        groupEnd = Math.max(groupEnd, ev.endIdx);
      } else {
        groups.push(currentGroup);
        currentGroup = [ev];
        groupEnd = ev.endIdx;
      }
    }
    if (currentGroup.length) groups.push(currentGroup);

    const laidOut = [];
    for (const group of groups) {
      const cols = [];
      for (const ev of group) {
        let placed = false;
        for (let i = 0; i < cols.length; i++) {
          if (cols[i] <= ev.startIdx) {
            cols[i] = ev.endIdx;
            ev._col = i;
            placed = true;
            break;
          }
        }
        if (!placed) {
          ev._col = cols.length;
          cols.push(ev.endIdx);
        }
      }
      const totalCols = cols.length;
      const hasConflict = totalCols > 1;
      for (const ev of group) {
        laidOut.push({ ...ev, col: ev._col, totalCols, hasConflict });
      }
    }
    return laidOut;
  }

  /* ===========================
     Renderizado
     =========================== */
  function render() {
    document.documentElement.setAttribute('data-theme', state.theme);

    const totalCourses = state.courses.length;
    const totalBlocks = state.courses.reduce(
      (acc, c) => acc + (c.slots || []).reduce((sAcc, s) => sAcc + (Number(s.span) || 1), 0),
      0
    );

    const statsEl = document.getElementById('summaryStats');
    if (statsEl) {
      statsEl.textContent = `${totalCourses} ${totalCourses === 1 ? 'asignatura' : 'asignaturas'} · ${totalBlocks} ${totalBlocks === 1 ? 'bloque' : 'bloques'}`;
    }

    // Botón "Añadir bloque" opaco e inactivo hasta que exista al menos 1 asignatura
    const addSlotBtn = document.getElementById('openAddSlotBtn');
    if (addSlotBtn) {
      const noCourses = totalCourses === 0;
      addSlotBtn.disabled = noCourses;
      addSlotBtn.setAttribute('aria-disabled', String(noCourses));
    }

    renderSidebarCourses();
    renderManagerCourses();
    renderBoard();
    renderLegend();
    syncControls();
  }

  function renderSidebarCourses() {
    const listEl = document.getElementById('courseList');
    const emptyEl = document.getElementById('emptyCourses');
    if (!listEl) return;
    listEl.innerHTML = '';

    if (!state.courses.length) {
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;

    for (const course of state.courses) {
      const profLabel = formatProfessor(course.professor);
      const colors = getEventColors(course.color);
      const item = document.createElement('div');
      item.className = `course-item style-${state.cardStyle}`;
      item.style.setProperty('--ev-color', colors.color);
      item.style.setProperty('--ev-bg', colors.bg);
      item.style.setProperty('--ev-border', colors.border);
      item.style.setProperty('--ev-text', colors.text);
      item.draggable = true;
      item.setAttribute('role', 'button');
      item.tabIndex = 0;
      item.title = 'Clic para editar · Arrastra al horario';
      item.setAttribute('aria-label', `Editar ${course.name}`);

      item.innerHTML = `
        <span class="drag-grip" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="9" cy="6" r="1.8"/><circle cx="15" cy="6" r="1.8"/>
            <circle cx="9" cy="12" r="1.8"/><circle cx="15" cy="12" r="1.8"/>
            <circle cx="9" cy="18" r="1.8"/><circle cx="15" cy="18" r="1.8"/>
          </svg>
        </span>
        <div class="course-item-info">
          <div class="course-item-title">${escapeHtml(course.name)}</div>
          ${profLabel ? `<div class="course-item-meta">${escapeHtml(profLabel)}</div>` : ''}
        </div>
      `;

      let wasDragged = false;

      item.addEventListener('dragstart', e => {
        wasDragged = true;
        dragPayload = { kind: 'course', courseId: course.id };
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('text/plain', course.id);
        item.classList.add('dragging');
      });

      item.addEventListener('dragend', () => {
        item.classList.remove('dragging');
        dragPayload = null;
        clearDragHighlight();
        setTimeout(() => { wasDragged = false; }, 0);
      });

      item.addEventListener('click', () => {
        if (wasDragged) return;
        openCourseModal(course.id);
      });

      item.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openCourseModal(course.id);
        }
      });

      listEl.appendChild(item);
    }
  }

  function renderManagerCourses() {
    const listEl = document.getElementById('modalCourseList');
    const emptyEl = document.getElementById('modalEmptyCourses');
    if (!listEl) return;
    listEl.innerHTML = '';

    if (!state.courses.length) {
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;

    for (const course of state.courses) {
      const profLabel = formatProfessor(course.professor);
      const colors = getEventColors(course.color);
      const item = document.createElement('div');
      item.className = `course-item style-${state.cardStyle}`;
      item.style.setProperty('--ev-color', colors.color);
      item.style.setProperty('--ev-bg', colors.bg);
      item.style.setProperty('--ev-border', colors.border);
      item.style.setProperty('--ev-text', colors.text);
      item.setAttribute('role', 'button');
      item.tabIndex = 0;
      item.title = 'Clic para editar asignatura';
      item.setAttribute('aria-label', `Editar ${course.name}`);

      item.innerHTML = `
        <div class="course-item-info">
          <div class="course-item-title">${escapeHtml(course.name)}</div>
          ${profLabel ? `<div class="course-item-meta">${escapeHtml(profLabel)}</div>` : ''}
        </div>
      `;

      item.addEventListener('click', () => {
        closeCoursesManagerModal();
        openCourseModal(course.id);
      });

      item.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          closeCoursesManagerModal();
          openCourseModal(course.id);
        }
      });

      listEl.appendChild(item);
    }
  }

  function renderBoard() {
    const board = document.getElementById('scheduleBoard');
    if (!board) return;

    const visibleDays = getVisibleDays();
    board.innerHTML = '';
    board.style.setProperty('--block-height', `${BLOCK_HEIGHT}px`);
    board.style.gridTemplateColumns = `114px 72px repeat(${visibleDays.length}, minmax(156px, 1fr))`;

    // Encabezados fijos
    const thHora = document.createElement('div');
    thHora.className = 'board-th';
    thHora.textContent = 'Hora';
    board.appendChild(thHora);

    const thBloques = document.createElement('div');
    thBloques.className = 'board-th';
    thBloques.textContent = 'Bloques';
    board.appendChild(thBloques);

    for (const day of visibleDays) {
      const thDay = document.createElement('div');
      thDay.className = 'board-th';
      thDay.textContent = day.name;
      board.appendChild(thDay);
    }

    const visibleBlocks = getVisibleBlocks();

    // Columna fija de Horas
    const horaCol = document.createElement('div');
    horaCol.className = 'fixed-col';
    for (const blk of visibleBlocks) {
      const cell = document.createElement('div');
      cell.className = `cell-hora${blk.afterLunch ? ' after-lunch' : ''}`;
      cell.textContent = blk.time;
      horaCol.appendChild(cell);
    }
    board.appendChild(horaCol);

    // Columna fija de Bloques
    const bloqueCol = document.createElement('div');
    bloqueCol.className = 'fixed-col';
    for (const blk of visibleBlocks) {
      const cell = document.createElement('div');
      cell.className = `cell-bloque${blk.afterLunch ? ' after-lunch' : ''}`;
      cell.textContent = blk.label;
      bloqueCol.appendChild(cell);
    }
    board.appendChild(bloqueCol);

    // Agrupar bloques por día
    const byDay = new Map();
    for (const day of visibleDays) byDay.set(day.id, []);

    for (const course of state.courses) {
      for (const slot of course.slots || []) {
        const dayId = Number(slot.day);
        if (!byDay.has(dayId)) continue;
        const startIdx = BLOCK_INDEX.get(slot.blockId);
        if (startIdx == null) continue;
        const span = getClampedSpan(startIdx, slot.span);
        byDay.get(dayId).push({
          course,
          slot,
          startIdx,
          span,
          endIdx: startIdx + span,
        });
      }
    }

    // Columnas de cada día
    for (const day of visibleDays) {
      const col = document.createElement('div');
      col.className = 'day-col';
      col.dataset.day = String(day.id);

      const cellEls = [];
      for (let idx = 0; idx < visibleBlocks.length; idx++) {
        const blk = visibleBlocks[idx];
        const cell = document.createElement('div');
        cell.className = `slot-cell${blk.afterLunch ? ' after-lunch' : ''}`;
        cell.dataset.day = String(day.id);
        cell.dataset.block = blk.id;
        cell.dataset.index = String(idx);

        cell.addEventListener('dragover', e => {
          if (!dragPayload) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = dragPayload.kind === 'slot' ? 'move' : 'copy';
          const course = state.courses.find(c => c.id === dragPayload.courseId);
          if (course) {
            const colors = getEventColors(course.color);
            cell.style.setProperty('--drop-color', colors.color);
            cell.style.setProperty('--drop-bg', colors.bg);
          }
          cell.classList.add('drag-over');
        });

        cell.addEventListener('dragleave', () => {
          cell.classList.remove('drag-over');
          cell.style.removeProperty('--drop-color');
          cell.style.removeProperty('--drop-bg');
        });

        cell.addEventListener('drop', e => {
          if (!dragPayload) return;
          e.preventDefault();
          const payload = { ...dragPayload };
          dragPayload = null;
          clearDragHighlight();

          if (payload.kind === 'course') {
            openSlotModal({
              courseId: payload.courseId,
              slotId: null,
              dayId: day.id,
              blockId: blk.id,
              span: 1,
              type: 'Cátedra',
              room: '',
              useWheels: false,
            });
          } else if (payload.kind === 'slot') {
            const course = state.courses.find(c => c.id === payload.courseId);
            const slot = course && (course.slots || []).find(s => s.id === payload.slotId);
            if (!slot) return;
            slot.day = day.id;
            slot.blockId = blk.id;
            slot.span = getClampedSpan(idx, slot.span);
            saveState();
            render();
            showToast(`Movido a ${day.name} · ${getBlockRangeLabel(idx, slot.span)}`);
          }
        });

        col.appendChild(cell);
        cellEls.push(cell);
      }

      const laidOut = layoutDayEvents(byDay.get(day.id));

      for (const ev of laidOut) {
        const colors = getEventColors(ev.course.color);
        const topPx = ev.startIdx * BLOCK_HEIGHT + 4;
        const heightPx = ev.span * BLOCK_HEIGHT - 8;
        const widthPct = 100 / ev.totalCols;
        const leftPct = ev.col * widthPct;

        const card = document.createElement('div');
        card.className = `event-block style-${state.cardStyle}${ev.hasConflict ? ' has-conflict' : ''}`;
        card.draggable = true;
        card.style.top = `${topPx}px`;
        card.style.height = `${heightPx}px`;
        card.style.left = `calc(${leftPct}% + 4px)`;
        card.style.width = `calc(${widthPct}% - 8px)`;
        card.style.setProperty('--ev-color', colors.color);
        card.style.setProperty('--ev-bg', colors.bg);
        card.style.setProperty('--ev-border', colors.border);
        card.style.setProperty('--ev-text', colors.text);

        const parts = [];
        if (state.showType && ev.slot.type) {
          parts.push(`
            <div class="event-top-row">
              <span class="event-type-badge">${escapeHtml(ev.slot.type)}</span>
            </div>
          `);
        }
        parts.push(`<div class="event-title">${escapeHtml(ev.course.name)}</div>`);
        const rawRoom = String(ev.slot.room || '').trim();
        if (state.showRoom && rawRoom) {
          const roomLabel = /^sala\b/i.test(rawRoom) ? rawRoom : `Sala ${rawRoom}`;
          parts.push(`<div class="event-room">${escapeHtml(roomLabel)}</div>`);
        }

        card.innerHTML = `
          <div class="event-content">${parts.join('')}</div>
          <div class="ios-resize-handle" data-html2canvas-ignore="true" title="Arrastra hacia abajo para extender a más bloques" aria-label="Extender bloque">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M19 6 V11 A8 8 0 0 1 11 19 H6" stroke="rgba(15, 23, 42, 0.28)" stroke-width="6.5" stroke-linecap="round" />
              <path d="M19 6 V11 A8 8 0 0 1 11 19 H6" stroke="rgba(255, 255, 255, 0.92)" stroke-width="4.2" stroke-linecap="round" />
            </svg>
          </div>
        `;

        card.addEventListener('dragstart', e => {
          e.stopPropagation();
          dragPayload = { kind: 'slot', courseId: ev.course.id, slotId: ev.slot.id };
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', ev.slot.id);
          card.classList.add('dragging');
        });

        card.addEventListener('dragend', () => {
          card.classList.remove('dragging');
          dragPayload = null;
          clearDragHighlight();
        });

        const handle = card.querySelector('.ios-resize-handle');
        handle.addEventListener('pointerdown', e => {
          e.stopPropagation();
          e.preventDefault();
          startBlockResize(e, ev, card, cellEls, colors);
        });

        // Mover bloques con toque prolongado (long-press) en dispositivos táctiles
        attachTouchLongPressDrag(card, ev, colors);

        card.addEventListener('click', e => {
          e.stopPropagation();
          if (suppressNextBlockClick) {
            suppressNextBlockClick = false;
            return;
          }
          openSlotModal({
            courseId: ev.course.id,
            slotId: ev.slot.id,
            dayId: Number(ev.slot.day),
            blockId: ev.slot.blockId,
            span: ev.span,
            type: ev.slot.type || 'Cátedra',
            room: ev.slot.room || '',
            useWheels: true,
          });
        });

        col.appendChild(card);
      }

      board.appendChild(col);
    }
  }

  function startBlockResize(downEvent, ev, cardEl, dayCells, colors) {
    const startY = downEvent.clientY;
    const origSpan = ev.span;
    const maxSpan = getVisibleBlocks().length - ev.startIdx;
    let currentSpan = origSpan;
    let moved = false;

    cardEl.draggable = false;
    cardEl.classList.add('resizing');

    const liveBadge = document.createElement('div');
    liveBadge.className = 'resize-badge';
    liveBadge.textContent = getBlockRangeLabel(ev.startIdx, currentSpan);
    cardEl.appendChild(liveBadge);

    const highlightTargetCells = span => {
      dayCells.forEach((cell, idx) => {
        const active = idx >= ev.startIdx && idx < ev.startIdx + span;
        cell.classList.toggle('resize-target', active);
        if (active) cell.style.setProperty('--drop-bg', colors.bg);
        else cell.style.removeProperty('--drop-bg');
      });
    };
    highlightTargetCells(currentSpan);

    const onMove = e => {
      const deltaY = e.clientY - startY;
      if (Math.abs(deltaY) > 4) moved = true;
      const deltaBlocks = Math.round(deltaY / BLOCK_HEIGHT);
      const nextSpan = Math.max(1, Math.min(maxSpan, origSpan + deltaBlocks));
      if (nextSpan !== currentSpan) {
        currentSpan = nextSpan;
        cardEl.style.height = `${currentSpan * BLOCK_HEIGHT - 8}px`;
        liveBadge.textContent = getBlockRangeLabel(ev.startIdx, currentSpan);
        highlightTargetCells(currentSpan);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);

      cardEl.draggable = true;
      cardEl.classList.remove('resizing');
      liveBadge.remove();
      clearDragHighlight();

      if (moved) {
        suppressNextBlockClick = true;
        setTimeout(() => { suppressNextBlockClick = false; }, 0);
      }

      if (currentSpan !== origSpan) {
        const course = state.courses.find(c => c.id === ev.course.id);
        const slot = course && (course.slots || []).find(s => s.id === ev.slot.id);
        if (slot) {
          slot.span = currentSpan;
          saveState();
          render();
          showToast(`Extendido a ${getBlockRangeLabel(ev.startIdx, currentSpan)}`);
        }
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function attachTouchLongPressDrag(cardEl, ev, colors) {
    let holdTimer = null;
    let isTouchDragging = false;
    let ghostEl = null;
    let startX = 0;
    let startY = 0;
    let offsetX = 0;
    let offsetY = 0;
    let activeTargetCell = null;

    const cleanup = () => {
      clearTimeout(holdTimer);
      holdTimer = null;
      if (ghostEl) {
        ghostEl.remove();
        ghostEl = null;
      }
      cardEl.classList.remove('dragging');
      clearDragHighlight();
      activeTargetCell = null;
      isTouchDragging = false;
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };

    const findSlotCellAt = (x, y) => {
      const els = document.elementsFromPoint(x, y);
      for (const el of els) {
        if (el.classList && el.classList.contains('slot-cell')) return el;
      }
      return null;
    };

    const onTouchMove = e => {
      const touch = e.touches && e.touches[0];
      if (!touch) return;

      if (!isTouchDragging) {
        // Si movió antes de completar el toque largo, cancelar para permitir scroll normal
        if (Math.hypot(touch.clientX - startX, touch.clientY - startY) > 10) {
          cleanup();
        }
        return;
      }

      e.preventDefault();
      if (ghostEl) {
        ghostEl.style.left = `${touch.clientX - offsetX}px`;
        ghostEl.style.top = `${touch.clientY - offsetY}px`;
      }

      const cell = findSlotCellAt(touch.clientX, touch.clientY);
      if (cell !== activeTargetCell) {
        clearDragHighlight();
        activeTargetCell = cell;
        if (cell) {
          cell.style.setProperty('--drop-color', colors.color);
          cell.style.setProperty('--drop-bg', colors.bg);
          cell.classList.add('drag-over');
        }
      }
    };

    const onTouchEnd = () => {
      if (!isTouchDragging) {
        cleanup();
        return;
      }

      const targetCell = activeTargetCell;
      cleanup();
      suppressNextBlockClick = true;
      setTimeout(() => { suppressNextBlockClick = false; }, 120);

      if (targetCell) {
        const newDay = Number(targetCell.dataset.day);
        const newBlockId = targetCell.dataset.block;
        const newIdx = Number(targetCell.dataset.index);
        if (newDay && newBlockId && (newDay !== Number(ev.slot.day) || newBlockId !== ev.slot.blockId)) {
          const course = state.courses.find(c => c.id === ev.course.id);
          const slot = course && (course.slots || []).find(s => s.id === ev.slot.id);
          if (slot) {
            slot.day = newDay;
            slot.blockId = newBlockId;
            slot.span = getClampedSpan(newIdx, slot.span);
            saveState();
            render();
            const dayObj = DAYS.find(d => d.id === newDay);
            showToast(`Movido a ${dayObj ? dayObj.name : ''} · ${getBlockRangeLabel(newIdx, slot.span)}`);
          }
        }
      }
    };

    const onTouchCancel = () => cleanup();

    cardEl.addEventListener('touchstart', e => {
      if (e.target.closest('.ios-resize-handle')) return;
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      const rect = cardEl.getBoundingClientRect();
      startX = touch.clientX;
      startY = touch.clientY;
      offsetX = touch.clientX - rect.left;
      offsetY = touch.clientY - rect.top;

      window.addEventListener('touchmove', onTouchMove, { passive: false });
      window.addEventListener('touchend', onTouchEnd);
      window.addEventListener('touchcancel', onTouchCancel);

      holdTimer = setTimeout(() => {
        isTouchDragging = true;
        if (navigator.vibrate) navigator.vibrate(18);
        cardEl.classList.add('dragging');

        ghostEl = cardEl.cloneNode(true);
        ghostEl.classList.remove('dragging');
        ghostEl.classList.add('touch-drag-ghost');
        const handleClone = ghostEl.querySelector('.ios-resize-handle');
        if (handleClone) handleClone.remove();
        ghostEl.style.width = `${rect.width}px`;
        ghostEl.style.height = `${rect.height}px`;
        ghostEl.style.left = `${rect.left}px`;
        ghostEl.style.top = `${rect.top}px`;
        document.body.appendChild(ghostEl);
      }, 260);
    }, { passive: true });
  }

  function renderLegend() {
    const legend = document.getElementById('scheduleLegend');
    if (!legend) return;
    legend.innerHTML = '';

    const usedCourses = state.courses.filter(c => c.slots && c.slots.length > 0);
    for (const c of usedCourses) {
      const profLabel = formatProfessor(c.professor);
      const item = document.createElement('div');
      item.className = 'legend-item';
      item.innerHTML = `
        <span class="legend-dot" style="background:${escapeHtml(c.color)}"></span>
        <span class="legend-name">${escapeHtml(c.name)}</span>
        ${profLabel ? `<span>· ${escapeHtml(profLabel)}</span>` : ''}
      `;
      legend.appendChild(item);
    }
  }

  function syncControls() {
    const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = val; };

    setChk('showSaturday', state.showSaturday);
    setChk('optShowType', state.showType);
    setChk('optShowRoom', state.showRoom);

    document.querySelectorAll('#themeSegmented button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.theme === state.theme);
    });
    document.querySelectorAll('#cardStyleSegmented button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.style === state.cardStyle);
    });
  }

  /* ===========================
     Ruletas estilo iOS (Wheel Pickers)
     =========================== */
  function buildWheel(scrollerEl, items, selectedValue, onSelect) {
    if (!scrollerEl) return;
    scrollerEl.innerHTML = '';

    const topSpacer = document.createElement('div');
    topSpacer.className = 'wheel-spacer';
    scrollerEl.appendChild(topSpacer);

    const itemEls = [];
    items.forEach((item, idx) => {
      const div = document.createElement('div');
      div.className = 'wheel-item';
      div.setAttribute('role', 'option');
      div.dataset.value = String(item.value);
      div.textContent = item.label;
      div.addEventListener('click', () => {
        if (scrollerEl._suppressClick) {
          scrollerEl._suppressClick = false;
          return;
        }
        scrollerEl.scrollTo({ top: idx * WHEEL_ITEM_H, behavior: 'smooth' });
      });
      scrollerEl.appendChild(div);
      itemEls.push(div);
    });

    const bottomSpacer = document.createElement('div');
    bottomSpacer.className = 'wheel-spacer';
    scrollerEl.appendChild(bottomSpacer);

    const updateVisuals = () => {
      const rawIdx = scrollerEl.scrollTop / WHEEL_ITEM_H;
      const clampedIdx = Math.max(0, Math.min(items.length - 1, Math.round(rawIdx)));
      for (let i = 0; i < itemEls.length; i++) {
        const dist = Math.abs(i - rawIdx);
        const opacity = Math.max(0.18, 1 - dist * 0.36);
        const scale = Math.max(0.84, 1 - dist * 0.08);
        itemEls[i].style.opacity = opacity.toFixed(2);
        itemEls[i].style.transform = `scale(${scale.toFixed(3)})`;
        itemEls[i].setAttribute('aria-selected', String(i === clampedIdx));
      }
      if (items[clampedIdx]) {
        onSelect(items[clampedIdx].value);
      }
    };

    scrollerEl.onscroll = updateVisuals;

    // Rueda del mouse paso a paso en PC
    scrollerEl.onwheel = e => {
      e.preventDefault();
      const dir = e.deltaY > 0 ? 1 : -1;
      const currentIdx = Math.round(scrollerEl.scrollTop / WHEEL_ITEM_H);
      const nextIdx = Math.max(0, Math.min(items.length - 1, currentIdx + dir));
      scrollerEl.scrollTo({ top: nextIdx * WHEEL_ITEM_H, behavior: 'smooth' });
    };

    // Arrastrar verticalmente con mouse en PC
    scrollerEl.onmousedown = e => {
      if (e.button !== 0) return;
      const startY = e.clientY;
      const startScrollTop = scrollerEl.scrollTop;
      let dragged = false;
      scrollerEl.classList.add('is-dragging');

      const onMove = mv => {
        const dy = mv.clientY - startY;
        if (Math.abs(dy) > 4) dragged = true;
        scrollerEl.scrollTop = startScrollTop - dy;
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        scrollerEl.classList.remove('is-dragging');
        if (dragged) {
          scrollerEl._suppressClick = true;
          setTimeout(() => { scrollerEl._suppressClick = false; }, 50);
          const snapIdx = Math.max(0, Math.min(items.length - 1, Math.round(scrollerEl.scrollTop / WHEEL_ITEM_H)));
          scrollerEl.scrollTo({ top: snapIdx * WHEEL_ITEM_H, behavior: 'smooth' });
        }
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };

    const startIdx = Math.max(0, items.findIndex(it => String(it.value) === String(selectedValue)));
    requestAnimationFrame(() => {
      scrollerEl.scrollTop = startIdx * WHEEL_ITEM_H;
      updateVisuals();
    });
  }

  /* ===========================
     Modal 1: Gestor de Asignaturas
     =========================== */
  function openCoursesManagerModal() {
    const modal = document.getElementById('coursesManagerModal');
    if (modal) {
      modal.hidden = false;
      syncScrollLock();
    }
  }

  function closeCoursesManagerModal() {
    const modal = document.getElementById('coursesManagerModal');
    if (modal) {
      modal.hidden = true;
      syncScrollLock();
    }
  }

  /* ===========================
     Modal 2: Crear / editar asignatura
     =========================== */
  function initColorSwatches() {
    const container = document.getElementById('colorSwatches');
    if (!container) return;
    container.innerHTML = '';
    for (const color of PALETTE) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch';
      btn.style.background = color;
      btn.dataset.color = color;
      btn.title = color;
      btn.addEventListener('click', () => setSelectedColor(color));
      container.appendChild(btn);
    }
  }

  function setSelectedColor(color) {
    selectedColor = color;
    const customInput = document.getElementById('courseCustomColor');
    if (customInput) customInput.value = color;
    document.querySelectorAll('#colorSwatches .swatch').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.color.toLowerCase() === color.toLowerCase());
    });
  }

  function openCourseModal(courseId = null) {
    const modal = document.getElementById('courseModal');
    if (!modal) return;
    const formError = document.getElementById('formError');
    const deleteBtn = document.getElementById('deleteCourseBtn');

    if (formError) formError.hidden = true;

    if (courseId) {
      const course = state.courses.find(c => c.id === courseId);
      if (!course) return;
      document.getElementById('modalTitle').textContent = 'Editar asignatura';
      document.getElementById('courseId').value = course.id;
      document.getElementById('courseName').value = course.name;
      document.getElementById('courseProfessor').value = course.professor || '';
      setSelectedColor(course.color || PALETTE[0]);
      if (deleteBtn) deleteBtn.hidden = false;
    } else {
      document.getElementById('modalTitle').textContent = 'Nueva asignatura';
      document.getElementById('courseId').value = '';
      document.getElementById('courseName').value = '';
      document.getElementById('courseProfessor').value = '';
      setSelectedColor(PALETTE[state.courses.length % PALETTE.length]);
      if (deleteBtn) deleteBtn.hidden = true;
    }

    modal.hidden = false;
    syncScrollLock();
    setTimeout(() => {
      const nameInput = document.getElementById('courseName');
      if (nameInput) nameInput.focus();
    }, 40);
  }

  function closeCourseModal() {
    const modal = document.getElementById('courseModal');
    if (modal) {
      modal.hidden = true;
      syncScrollLock();
    }
  }

  function handleSaveCourse(e) {
    e.preventDefault();
    const formError = document.getElementById('formError');
    const id = document.getElementById('courseId').value.trim();
    const name = document.getElementById('courseName').value.trim();
    const professor = document.getElementById('courseProfessor').value.trim();

    if (!name) {
      if (formError) {
        formError.textContent = 'Por favor ingresa el nombre de la asignatura.';
        formError.hidden = false;
      }
      return;
    }

    if (id) {
      const existing = state.courses.find(c => c.id === id);
      if (existing) {
        existing.name = name;
        existing.professor = professor;
        existing.color = selectedColor;
      }
      showToast('Asignatura actualizada');
    } else {
      state.courses.push({
        id: uid('c'),
        name,
        professor,
        color: selectedColor,
        slots: [],
      });
      showToast('Asignatura creada');
    }

    saveState();
    render();
    closeCourseModal();
  }

  function handleDeleteCourse() {
    const id = document.getElementById('courseId').value;
    if (!id) return;
    state.courses = state.courses.filter(c => c.id !== id);
    saveState();
    render();
    closeCourseModal();
    showToast('Asignatura eliminada');
  }

  /* ===========================
     Modal 3: Añadir / editar bloque
     =========================== */
  function setSelectedSlotType(type) {
    selectedSlotType = type;
    document.querySelectorAll('#slotTypeSegmented button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.type === type);
    });
  }

  function openSlotModal({ courseId, slotId, dayId, blockId, span, type, room, useWheels }) {
    if (!state.courses.length) return;
    const modal = document.getElementById('slotModal');
    if (!modal) return;

    const targetCourse = state.courses.find(c => c.id === courseId) || state.courses[0];
    const visibleDays = getVisibleDays();
    const validDay = visibleDays.find(d => d.id === Number(dayId)) || visibleDays[0];
    const validBlk = BLOCKS.find(b => b.id === blockId) || BLOCKS[0];

    slotModalState = {
      originalCourseId: slotId ? targetCourse.id : null,
      courseId: targetCourse.id,
      slotId: slotId || null,
      dayId: validDay.id,
      blockId: validBlk.id,
      span: Math.max(1, Number(span) || 1),
      useWheels: Boolean(useWheels),
    };

    // Poblar selector de asignaturas
    const courseSel = document.getElementById('slotCourseSelect');
    courseSel.innerHTML = '';
    for (const c of state.courses) {
      courseSel.add(new Option(c.name, c.id));
    }
    courseSel.value = targetCourse.id;

    document.getElementById('slotId').value = slotId || '';
    document.getElementById('slotRoomInput').value = room || '';
    setSelectedSlotType(type || 'Cátedra');

    const contextPill = document.getElementById('slotContextPill');
    const courseGroup = document.getElementById('slotCourseSelectGroup');
    const wheelsSection = document.getElementById('slotWheelsSection');

    if (useWheels) {
      contextPill.hidden = true;
      courseGroup.hidden = false;
      wheelsSection.hidden = false;
    } else {
      contextPill.textContent = `${targetCourse.name} · ${validDay.name} · Bloque ${validBlk.label} (${validBlk.time})`;
      contextPill.hidden = false;
      courseGroup.hidden = true;
      wheelsSection.hidden = true;
    }

    document.getElementById('deleteSlotBtn').hidden = !slotId;
    document.getElementById('saveSlotBtn').textContent = slotId ? 'Guardar' : 'Agregar';

    modal.hidden = false;
    syncScrollLock();

    if (useWheels) {
      buildWheel(
        document.getElementById('dayWheel'),
        visibleDays.map(d => ({ value: d.id, label: d.name })),
        validDay.id,
        val => { slotModalState.dayId = Number(val); }
      );
      buildWheel(
        document.getElementById('blockWheel'),
        getVisibleBlocks().map(b => ({ value: b.id, label: b.label })),
        validBlk.id,
        val => { slotModalState.blockId = String(val); }
      );
    }

    setTimeout(() => {
      const roomInput = document.getElementById('slotRoomInput');
      if (roomInput && !useWheels) roomInput.focus();
    }, 40);
  }

  function closeSlotModal() {
    const modal = document.getElementById('slotModal');
    if (modal) {
      modal.hidden = true;
      syncScrollLock();
    }
  }

  function handleSaveSlot(e) {
    e.preventDefault();
    const courseId = slotModalState.useWheels
      ? document.getElementById('slotCourseSelect').value
      : slotModalState.courseId;
    const slotId = slotModalState.slotId;
    const day = Number(slotModalState.dayId);
    const blockId = slotModalState.blockId;
    const startIdx = BLOCK_INDEX.get(blockId) ?? 0;
    const span = getClampedSpan(startIdx, slotModalState.span);
    const room = document.getElementById('slotRoomInput').value.trim();

    const targetCourse = state.courses.find(c => c.id === courseId);
    if (!targetCourse) return;
    if (!Array.isArray(targetCourse.slots)) targetCourse.slots = [];

    if (slotId) {
      // Si el usuario cambió la asignatura al editar el bloque, moverlo de ramo
      if (slotModalState.originalCourseId && slotModalState.originalCourseId !== courseId) {
        const oldCourse = state.courses.find(c => c.id === slotModalState.originalCourseId);
        if (oldCourse) {
          oldCourse.slots = (oldCourse.slots || []).filter(s => s.id !== slotId);
        }
        targetCourse.slots.push({
          id: slotId,
          day,
          blockId,
          span,
          type: selectedSlotType,
          room,
        });
      } else {
        const existing = targetCourse.slots.find(s => s.id === slotId);
        if (existing) {
          existing.day = day;
          existing.blockId = blockId;
          existing.span = span;
          existing.type = selectedSlotType;
          existing.room = room;
        }
      }
      showToast('Bloque actualizado');
    } else {
      targetCourse.slots.push({
        id: uid('s'),
        day,
        blockId,
        span: 1,
        type: selectedSlotType,
        room,
      });
      showToast(`${selectedSlotType} agregada al horario`);
    }

    saveState();
    render();
    closeSlotModal();
  }

  function handleDeleteSlot() {
    const courseId = slotModalState.originalCourseId || slotModalState.courseId;
    const slotId = slotModalState.slotId;
    const course = state.courses.find(c => c.id === courseId);
    if (!course || !slotId) return;
    course.slots = (course.slots || []).filter(s => s.id !== slotId);
    saveState();
    render();
    closeSlotModal();
    showToast('Bloque eliminado');
  }

  /* ===========================
     Modal 4: Personalizar
     =========================== */
  function openCustomizeModal() {
    const modal = document.getElementById('customizeModal');
    if (modal) {
      modal.hidden = false;
      syncScrollLock();
    }
  }

  function closeCustomizeModal() {
    const modal = document.getElementById('customizeModal');
    if (modal) {
      modal.hidden = true;
      syncScrollLock();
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

    const modal = document.getElementById('exportReadyModal');
    if (modal) {
      modal.hidden = false;
      syncScrollLock();
    }
  }

  function closeExportReadyModal() {
    const modal = document.getElementById('exportReadyModal');
    if (modal) {
      modal.hidden = true;
      syncScrollLock();
    }
    if (pendingShare && pendingShare.blobUrl) {
      const oldUrl = pendingShare.blobUrl;
      setTimeout(() => URL.revokeObjectURL(oldUrl), 30000);
    }
    pendingShare = null;
  }

  /* ===========================
     Descargar imagen completa y Compartir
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

  async function generateSchedulePngBlob() {
    const target = document.getElementById('scheduleExportArea');
    const ready = await ensureHtml2Canvas();
    if (!target || !ready) {
      showToast('No se pudo cargar el generador de imágenes.');
      return null;
    }

    const exportWidth = state.showSaturday ? 1320 : 1140;
    const bgSurface = getComputedStyle(document.documentElement).getPropertyValue('--bg-surface').trim() || '#ffffff';

    // Clon fuera de pantalla con ancho completo de escritorio para exportar todo el horario sin recortes en móvil
    const wrapper = document.createElement('div');
    wrapper.style.position = 'fixed';
    wrapper.style.left = '-10000px';
    wrapper.style.top = '0';
    wrapper.style.width = `${exportWidth}px`;
    wrapper.style.zIndex = '-1';
    wrapper.style.pointerEvents = 'none';

    const clone = target.cloneNode(true);
    clone.removeAttribute('id');
    clone.style.width = `${exportWidth}px`;
    clone.style.maxWidth = 'none';
    clone.style.margin = '0';
    clone.style.boxShadow = 'none';

    const cloneScroll = clone.querySelector('.schedule-scroll');
    if (cloneScroll) {
      cloneScroll.style.overflow = 'visible';
      cloneScroll.scrollLeft = 0;
    }
    const cloneBoard = clone.querySelector('.schedule-board');
    if (cloneBoard) {
      cloneBoard.style.width = '100%';
      cloneBoard.style.minWidth = '0';
    }
    clone.querySelectorAll('.ios-resize-handle, .resize-badge').forEach(el => el.remove());

    wrapper.appendChild(clone);
    document.body.appendChild(wrapper);

    try {
      const canvas = await window.html2canvas(clone, {
        scale: 2,
        width: exportWidth,
        windowWidth: exportWidth + 40,
        scrollX: 0,
        scrollY: 0,
        backgroundColor: bgSurface,
        useCORS: true,
        logging: false,
      });

      const filename = 'mi-horario.png';

      let blob = await new Promise(resolve => {
        if (canvas.toBlob) canvas.toBlob(resolve, 'image/png');
        else resolve(null);
      });
      if (!blob) {
        blob = dataUrlToBlob(canvas.toDataURL('image/png'));
      }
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
        title: 'Mi Horario',
      });
      return { ok: true, aborted: false };
    } catch (err) {
      if (err && err.name === 'AbortError') return { ok: false, aborted: true };
      // Reintento minimalista para navegadores como Samsung Internet que rechazan title + files
      try {
        await navigator.share({ files: [file] });
        return { ok: true, aborted: false };
      } catch (err2) {
        if (err2 && err2.name === 'AbortError') return { ok: false, aborted: true };
        return { ok: false, aborted: false, error: err2 };
      }
    }
  }

  async function handleExportImage(shouldShare) {
    setExportPopoverOpen(false);
    showToast('Generando imagen completa...');
    try {
      const result = await generateSchedulePngBlob();
      if (!result || !result.blob) {
        showToast('No se pudo generar la imagen.');
        return;
      }

      if (!shouldShare) {
        triggerBlobDownload(result.blob, result.filename);
        showToast('Horario descargado como imagen');
        return;
      }

      // Compartir solo desde memoria temporal (NO guarda una copia extra en Descargas)
      const file = new File([result.blob], result.filename, { type: 'image/png' });
      const canShareFiles = Boolean(navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] })));

      if (canShareFiles) {
        const res = await tryNativeShareFile(file);
        if (res.ok || res.aborted) return;

        // Si el navegador (ej. Samsung Internet) venció el gesto durante html2canvas,
        // abrir la vista lista con botón directo de 0ms para lanzar el menú nativo.
        openExportReadyModal(file, result.blob, result.filename);
        return;
      }

      // Fallback en navegadores de escritorio que no soportan compartir archivos
      triggerBlobDownload(result.blob, result.filename);
      showToast('Imagen descargada (compartir archivos no disponible en este navegador)');
    } catch {
      showToast('Error al generar la imagen del horario');
    }
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mi-horario.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Respaldo JSON exportado');
  }

  function importJson(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed.courses)) throw new Error('Formato inválido');
        const validBlockIds = new Set(BLOCKS.map(b => b.id));
        const normalizedCourses = parsed.courses.map(c => ({
          id: c.id || uid('c'),
          name: c.name || 'Asignatura',
          professor: c.professor || '',
          color: c.color || PALETTE[0],
          slots: Array.isArray(c.slots)
            ? c.slots
                .filter(s => validBlockIds.has(s.blockId))
                .map(s => {
                  const idx = BLOCK_INDEX.get(s.blockId) ?? 0;
                  return {
                    id: s.id || uid('s'),
                    day: Number(s.day) || 1,
                    blockId: s.blockId,
                    span: getClampedSpan(idx, s.span),
                    type: s.type || 'Cátedra',
                    room: s.room || '',
                  };
                })
            : [],
        }));
        state = {
          ...cloneDefault(),
          ...parsed,
          courses: normalizedCourses,
        };
        saveState();
        render();
        showToast('Horario importado correctamente');
      } catch {
        showToast('El archivo JSON no tiene un formato válido.');
      }
    };
    reader.readAsText(file);
  }

  /* ===========================
     Importar horario SIGA (PDF)
     =========================== */
  function normalizeCourseKey(name) {
    return String(name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function pickNextColor(usedColors) {
    for (const c of PALETTE) {
      if (!usedColors.has(c.toLowerCase())) {
        usedColors.add(c.toLowerCase());
        return c;
      }
    }
    return PALETTE[usedColors.size % PALETTE.length];
  }

  function setImportProgressOpen(open, statusText = '') {
    const modal = document.getElementById('importProgressModal');
    const txt = document.getElementById('importProgressText');
    if (txt && statusText) txt.textContent = statusText;
    if (modal) modal.hidden = !open;
    syncScrollLock();
  }

  function openImportConfirmModal(parsed) {
    pendingSigaImport = parsed;
    const modal = document.getElementById('importConfirmModal');
    const summary = document.getElementById('importConfirmSummary');
    if (summary) {
      const nCourses = parsed.courses.length;
      const nSlots = parsed.totalSlots;
      summary.textContent = `Se encontraron ${nCourses} ${nCourses === 1 ? 'asignatura' : 'asignaturas'} y ${nSlots} ${nSlots === 1 ? 'bloque' : 'bloques'} en el PDF.`;
    }
    if (modal) modal.hidden = false;
    syncScrollLock();
  }

  function closeImportConfirmModal() {
    pendingSigaImport = null;
    const modal = document.getElementById('importConfirmModal');
    if (modal) modal.hidden = true;
    syncScrollLock();
  }

  function applyImportedSchedule(parsed, mode) {
    if (!parsed || !Array.isArray(parsed.courses) || !parsed.courses.length) return;

    const usedColors = new Set(
      mode === 'merge' ? state.courses.map(c => String(c.color || '').toLowerCase()) : []
    );

    if (mode === 'replace') {
      state.courses = parsed.courses.map(imp => ({
        id: uid('course'),
        name: imp.name,
        professor: imp.professor || '',
        color: pickNextColor(usedColors),
        slots: (imp.slots || []).map(s => ({
          id: uid('slot'),
          day: Number(s.day),
          blockId: s.blockId,
          span: Math.max(1, Number(s.span) || 1),
          type: s.type || 'Cátedra',
          room: s.room || '',
        })),
      }));
    } else {
      const byName = new Map(state.courses.map(c => [normalizeCourseKey(c.name), c]));
      for (const imp of parsed.courses) {
        const key = normalizeCourseKey(imp.name);
        let existing = byName.get(key);
        if (!existing && imp.auxBaseName) {
          existing = byName.get(normalizeCourseKey(imp.auxBaseName));
        }
        if (!existing) {
          existing = {
            id: uid('course'),
            name: imp.name,
            professor: imp.professor || '',
            color: pickNextColor(usedColors),
            slots: [],
          };
          state.courses.push(existing);
          byName.set(key, existing);
        } else if (!existing.professor && imp.professor) {
          existing.professor = imp.professor;
        }

        if (!Array.isArray(existing.slots)) existing.slots = [];
        for (const s of imp.slots || []) {
          const dup = existing.slots.some(
            ex => Number(ex.day) === Number(s.day) && ex.blockId === s.blockId && Number(ex.span || 1) === Number(s.span || 1)
          );
          if (!dup) {
            existing.slots.push({
              id: uid('slot'),
              day: Number(s.day),
              blockId: s.blockId,
              span: Math.max(1, Number(s.span) || 1),
              type: s.type || '',
              room: s.room || '',
            });
          }
        }
      }
    }

    if (parsed.hasSaturday) {
      state.showSaturday = true;
    }

    saveState();
    render();

    const nCourses = parsed.courses.length;
    const nSlots = parsed.totalSlots;
    const actionLabel = mode === 'replace' ? 'Horario importado' : 'Horario agregado';
    const warnSuffix = parsed.warnings && parsed.warnings.length ? ` · ${parsed.warnings[0]}` : '';
    showToast(`${actionLabel}: ${nCourses} ${nCourses === 1 ? 'asignatura' : 'asignaturas'} · ${nSlots} ${nSlots === 1 ? 'bloque' : 'bloques'}${warnSuffix}`);
  }

  async function handleSigaPdfFileSelected(file) {
    if (!file) return;
    if (!window.SigaPdfImporter || typeof window.SigaPdfImporter.parseSigaPdfFile !== 'function') {
      showToast('El importador de PDF aún no está listo. Intenta de nuevo.');
      return;
    }

    const importBtn = document.getElementById('importSigaPdfBtn');
    if (importBtn) importBtn.disabled = true;
    setImportProgressOpen(true, 'Abriendo PDF de SIGA…');

    try {
      const parsed = await window.SigaPdfImporter.parseSigaPdfFile(file, msg => {
        setImportProgressOpen(true, msg);
      });
      setImportProgressOpen(false);

      const hasExisting = state.courses.length > 0;
      if (!hasExisting) {
        applyImportedSchedule(parsed, 'replace');
      } else {
        openImportConfirmModal(parsed);
      }
    } catch (err) {
      setImportProgressOpen(false);
      const msg = err && err.message ? err.message : 'No se pudo leer el archivo PDF.';
      showToast(msg);
    } finally {
      if (importBtn) importBtn.disabled = false;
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

    // Menú lateral ☰
    on('navToggleBtn', 'click', () => {
      const drawer = document.getElementById('navDrawer');
      setNavOpen(!(drawer && drawer.classList.contains('open')));
    });
    on('navCloseBtn', 'click', () => setNavOpen(false));
    on('navBackdrop', 'click', () => setNavOpen(false));
    on('openCustomizeBtn', 'click', () => {
      setNavOpen(false);
      openCustomizeModal();
    });

    // Botones centrales de la barra superior
    on('openCoursesBtn', 'click', () => {
      setNavOpen(false);
      setExportPopoverOpen(false);
      openCoursesManagerModal();
    });

    on('openAddSlotBtn', 'click', () => {
      if (!state.courses.length) return;
      setNavOpen(false);
      setExportPopoverOpen(false);
      openSlotModal({
        courseId: state.courses[0].id,
        slotId: null,
        dayId: 1,
        blockId: BLOCKS[0].id,
        span: 1,
        type: 'Cátedra',
        room: '',
        useWheels: true,
      });
    });

    on('importSigaPdfBtn', 'click', () => {
      setNavOpen(false);
      setExportPopoverOpen(false);
      const input = document.getElementById('importSigaPdfInput');
      if (input) {
        input.value = '';
        input.click();
      }
    });

    on('importSigaPdfInput', 'change', e => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) handleSigaPdfFileSelected(file);
    });

    on('closeImportConfirmBtn', 'click', closeImportConfirmModal);
    on('importCancelBtn', 'click', closeImportConfirmModal);
    on('importConfirmModal', 'click', e => {
      if (e.target.id === 'importConfirmModal') closeImportConfirmModal();
    });
    on('importReplaceBtn', 'click', () => {
      const data = pendingSigaImport;
      closeImportConfirmModal();
      if (data) applyImportedSchedule(data, 'replace');
    });
    on('importMergeBtn', 'click', () => {
      const data = pendingSigaImport;
      closeImportConfirmModal();
      if (data) applyImportedSchedule(data, 'merge');
    });

    // Menú exportar / compartir
    on('exportToggleBtn', 'click', e => {
      e.stopPropagation();
      const menu = document.getElementById('exportPopover');
      setExportPopoverOpen(menu ? menu.hidden : false);
    });
    on('downloadPngOption', 'click', () => handleExportImage(false));
    on('sendPngOption', 'click', () => handleExportImage(true));
    document.addEventListener('click', e => {
      const menu = document.getElementById('exportPopover');
      const toggle = document.getElementById('exportToggleBtn');
      if (menu && !menu.hidden && !menu.contains(e.target) && (!toggle || !toggle.contains(e.target))) {
        setExportPopoverOpen(false);
      }
    });

    // Modal Gestor de Asignaturas
    on('closeCoursesManagerBtn', 'click', closeCoursesManagerModal);
    on('coursesManagerModal', 'click', e => {
      if (e.target.id === 'coursesManagerModal') closeCoursesManagerModal();
    });
    on('addCourseBtn', 'click', () => {
      closeCoursesManagerModal();
      openCourseModal();
    });

    // Modal Crear / editar asignatura
    on('closeModalBtn', 'click', closeCourseModal);
    on('cancelModalBtn', 'click', closeCourseModal);
    on('courseModal', 'click', e => {
      if (e.target.id === 'courseModal') closeCourseModal();
    });
    on('courseCustomColor', 'input', e => setSelectedColor(e.target.value));
    on('courseForm', 'submit', handleSaveCourse);
    on('deleteCourseBtn', 'click', handleDeleteCourse);

    // Modal Añadir / editar bloque
    on('slotCourseSelect', 'change', e => {
      slotModalState.courseId = e.target.value;
    });
    on('cancelSlotModalBtn', 'click', closeSlotModal);
    on('slotModal', 'click', e => {
      if (e.target.id === 'slotModal') closeSlotModal();
    });
    document.querySelectorAll('#slotTypeSegmented button').forEach(btn => {
      btn.addEventListener('click', () => setSelectedSlotType(btn.dataset.type));
    });
    on('slotForm', 'submit', handleSaveSlot);
    on('deleteSlotBtn', 'click', handleDeleteSlot);

    // Modal Personalizar
    on('closeCustomizeModalBtn', 'click', closeCustomizeModal);
    on('customizeModal', 'click', e => {
      if (e.target.id === 'customizeModal') closeCustomizeModal();
    });
    document.querySelectorAll('#themeSegmented button').forEach(btn => {
      btn.addEventListener('click', () => {
        state.theme = btn.dataset.theme;
        saveState();
        render();
      });
    });
    document.querySelectorAll('#cardStyleSegmented button').forEach(btn => {
      btn.addEventListener('click', () => {
        state.cardStyle = btn.dataset.style;
        saveState();
        render();
      });
    });

    const toggleMap = {
      showSaturday: 'showSaturday',
      optShowType: 'showType',
      optShowRoom: 'showRoom',
    };
    for (const [elId, key] of Object.entries(toggleMap)) {
      on(elId, 'change', e => {
        state[key] = e.target.checked;
        saveState();
        render();
      });
    }

    on('clearAllBtn', 'click', () => {
      if (!state.courses.length) return;
      if (confirm('¿Seguro que deseas borrar todas las asignaturas y bloques del horario?')) {
        state.courses = [];
        saveState();
        render();
        showToast('Horario limpiado');
      }
    });
    on('exportJsonBtn', 'click', exportJson);
    on('importJsonInput', 'change', e => {
      importJson(e.target.files[0]);
      e.target.value = '';
    });

    // Modal Compartir directo (respaldo 0ms para navegadores estrictos)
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

    // Bloquear scroll táctil del fondo sobre el backdrop de los modales y menú lateral
    document.querySelectorAll('.modal-overlay, #navBackdrop').forEach(overlay => {
      overlay.addEventListener('touchmove', e => {
        if (!e.target.closest('.modal-body') && !e.target.closest('.wheel-scroller')) {
          e.preventDefault();
        }
      }, { passive: false });
    });

    // Escape cierra lo que esté abierto
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      const exportPopover = document.getElementById('exportPopover');
      const drawer = document.getElementById('navDrawer');
      const exportReady = document.getElementById('exportReadyModal');
      const importConfirm = document.getElementById('importConfirmModal');
      const slotModal = document.getElementById('slotModal');
      const courseModal = document.getElementById('courseModal');
      const mgrModal = document.getElementById('coursesManagerModal');
      const custModal = document.getElementById('customizeModal');

      if (exportPopover && !exportPopover.hidden) setExportPopoverOpen(false);
      else if (importConfirm && !importConfirm.hidden) closeImportConfirmModal();
      else if (exportReady && !exportReady.hidden) closeExportReadyModal();
      else if (slotModal && !slotModal.hidden) closeSlotModal();
      else if (courseModal && !courseModal.hidden) closeCourseModal();
      else if (mgrModal && !mgrModal.hidden) closeCoursesManagerModal();
      else if (custModal && !custModal.hidden) closeCustomizeModal();
      else if (drawer && drawer.classList.contains('open')) setNavOpen(false);
    });
  }

  initColorSwatches();
  bindEvents();
  render();
})();
