(() => {
  'use strict';

  const STORAGE_KEY = 'horario-uni-state-v3';

  const DAYS = [
    { id: 1, name: 'Lunes' },
    { id: 2, name: 'Martes' },
    { id: 3, name: 'Miércoles' },
    { id: 4, name: 'Jueves' },
    { id: 5, name: 'Viernes' },
    { id: 6, name: 'Sábado' },
  ];

  const BLOCKS = [
    { id: '1-2',   label: '1-2',   time: '08:15 - 09:25' },
    { id: '3-4',   label: '3-4',   time: '09:40 - 10:50' },
    { id: '5-6',   label: '5-6',   time: '11:05 - 12:15' },
    { id: '7-8',   label: '7-8',   time: '12:30 - 13:40' },
    { id: '9-10',  label: '9-10',  time: '14:40 - 15:50', afterLunch: true },
    { id: '11-12', label: '11-12', time: '16:05 - 17:15' },
    { id: '13-14', label: '13-14', time: '17:30 - 18:40' },
    { id: '15-16', label: '15-16', time: '18:50 - 20:00' },
  ];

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
    showProfessor: true,
    courses: [],
  };

  let state = loadState();
  let selectedColor = PALETTE[0];
  let selectedSlotType = 'Cátedra';
  let toastTimer = null;

  // Estado temporal de drag & drop
  let dragPayload = null; // { kind: 'course', courseId } | { kind: 'slot', courseId, slotId }

  /* ===========================
     Utilidades
     =========================== */
  function cloneDefault() {
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return cloneDefault();
      const parsed = JSON.parse(raw);
      return {
        ...cloneDefault(),
        ...parsed,
        courses: Array.isArray(parsed.courses) ? parsed.courses : [],
      };
    } catch {
      return cloneDefault();
    }
  }

  function saveState() {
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

  function getVisibleDays() {
    return DAYS.filter(d => (d.id === 6 ? state.showSaturday : true));
  }

  function clearDragHighlight() {
    document.querySelectorAll('.slot-cell.drag-over').forEach(td => {
      td.classList.remove('drag-over');
      td.style.removeProperty('--drop-color');
      td.style.removeProperty('--drop-bg');
    });
  }

  /* ===========================
     Renderizado
     =========================== */
  function render() {
    document.documentElement.setAttribute('data-theme', state.theme);

    const titleEl = document.getElementById('displayTitle');
    if (titleEl) titleEl.textContent = state.title || 'Mi Horario Universitario';

    const subEl = document.getElementById('displaySubtitle');
    if (subEl) {
      subEl.textContent = state.subtitle || '';
      subEl.style.display = state.subtitle ? 'block' : 'none';
    }

    const totalCourses = state.courses.length;
    const totalBlocks = state.courses.reduce((acc, c) => acc + (c.slots ? c.slots.length : 0), 0);
    const statsEl = document.getElementById('summaryStats');
    if (statsEl) {
      statsEl.textContent = `${totalCourses} ${totalCourses === 1 ? 'asignatura' : 'asignaturas'} · ${totalBlocks} ${totalBlocks === 1 ? 'bloque' : 'bloques'}`;
    }
    const metaEl = document.getElementById('scheduleMeta');
    if (metaEl) {
      metaEl.textContent = `${totalCourses} ${totalCourses === 1 ? 'ramo' : 'ramos'} · ${totalBlocks} ${totalBlocks === 1 ? 'bloque' : 'bloques'}`;
    }

    renderCourseList();
    renderTable();
    renderLegend();
    syncControls();
  }

  function renderCourseList() {
    const listEl = document.getElementById('courseList');
    const emptyEl = document.getElementById('emptyCourses');
    const dragHint = document.getElementById('dragHint');
    if (!listEl) return;
    listEl.innerHTML = '';

    if (!state.courses.length) {
      if (emptyEl) emptyEl.hidden = false;
      if (dragHint) dragHint.hidden = true;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;
    if (dragHint) dragHint.hidden = false;

    for (const course of state.courses) {
      const slotCount = course.slots ? course.slots.length : 0;
      const item = document.createElement('div');
      item.className = 'course-item';
      item.draggable = true;
      item.title = 'Arrastra a cualquier bloque del horario';

      item.innerHTML = `
        <span class="drag-grip" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="9" cy="6" r="1.8"/><circle cx="15" cy="6" r="1.8"/>
            <circle cx="9" cy="12" r="1.8"/><circle cx="15" cy="12" r="1.8"/>
            <circle cx="9" cy="18" r="1.8"/><circle cx="15" cy="18" r="1.8"/>
          </svg>
        </span>
        <span class="course-dot" style="background:${escapeHtml(course.color)}"></span>
        <div class="course-item-info">
          <div class="course-item-title">${escapeHtml(course.name)}</div>
          ${course.professor ? `<div class="course-item-meta">${escapeHtml(course.professor)}</div>` : ''}
          <div class="course-item-slots">${slotCount} ${slotCount === 1 ? 'bloque' : 'bloques'} en horario</div>
        </div>
        <div class="course-item-actions">
          <button type="button" class="icon-btn add-slot-quick-btn" title="Agregar a un bloque" aria-label="Agregar bloque de ${escapeHtml(course.name)}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>
          <button type="button" class="icon-btn edit-course-btn" title="Editar asignatura" aria-label="Editar ${escapeHtml(course.name)}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
        </div>
      `;

      item.addEventListener('dragstart', e => {
        dragPayload = { kind: 'course', courseId: course.id };
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('text/plain', course.id);
        item.classList.add('dragging');
      });

      item.addEventListener('dragend', () => {
        item.classList.remove('dragging');
        dragPayload = null;
        clearDragHighlight();
      });

      item.querySelector('.add-slot-quick-btn').addEventListener('click', e => {
        e.stopPropagation();
        openSlotModal({
          courseId: course.id,
          slotId: null,
          day: 1,
          blockId: BLOCKS[0].id,
          type: 'Cátedra',
          room: '',
          showPositionPickers: true,
        });
      });

      item.querySelector('.edit-course-btn').addEventListener('click', e => {
        e.stopPropagation();
        openCourseModal(course.id);
      });

      listEl.appendChild(item);
    }
  }

  function renderTable() {
    const thead = document.getElementById('scheduleHead');
    const tbody = document.getElementById('scheduleBody');
    if (!thead || !tbody) return;

    const visibleDays = getVisibleDays();

    // Encabezado fijo: Hora | Bloques | Lunes | Martes | Miércoles | Jueves | Viernes (+ Sábado opc.)
    thead.innerHTML = '';
    const headRow = document.createElement('tr');
    headRow.innerHTML = `
      <th class="col-hora">Hora</th>
      <th class="col-bloques">Bloques</th>
      ${visibleDays.map(d => `<th>${escapeHtml(d.name)}</th>`).join('')}
    `;
    thead.appendChild(headRow);

    // Indexar eventos por clave `${dayId}::${blockId}`
    const cellMap = new Map();
    for (const course of state.courses) {
      for (const slot of course.slots || []) {
        const key = `${slot.day}::${slot.blockId}`;
        if (!cellMap.has(key)) cellMap.set(key, []);
        cellMap.get(key).push({ course, slot });
      }
    }

    let totalConflicts = 0;
    tbody.innerHTML = '';

    for (const blk of BLOCKS) {
      const tr = document.createElement('tr');
      if (blk.afterLunch) tr.className = 'after-lunch';

      const tdHora = document.createElement('td');
      tdHora.className = 'cell-hora';
      tdHora.textContent = blk.time;
      tr.appendChild(tdHora);

      const tdBloque = document.createElement('td');
      tdBloque.className = 'cell-bloque';
      tdBloque.textContent = blk.label;
      tr.appendChild(tdBloque);

      for (const day of visibleDays) {
        const td = document.createElement('td');
        td.className = 'slot-cell';
        td.dataset.day = String(day.id);
        td.dataset.block = blk.id;

        const container = document.createElement('div');
        container.className = 'cell-events';

        const entries = cellMap.get(`${day.id}::${blk.id}`) || [];
        const hasConflict = entries.length > 1;
        if (hasConflict) totalConflicts += entries.length - 1;

        for (const { course, slot } of entries) {
          const colors = getEventColors(course.color);
          const card = document.createElement('div');
          card.className = `event-block style-${state.cardStyle}${hasConflict ? ' has-conflict' : ''}`;
          card.draggable = true;
          card.style.setProperty('--ev-color', colors.color);
          card.style.setProperty('--ev-bg', colors.bg);
          card.style.setProperty('--ev-border', colors.border);
          card.style.setProperty('--ev-text', colors.text);

          const parts = [];
          if (state.showType && slot.type) {
            parts.push(`<div class="event-top-row"><span class="event-type-badge">${escapeHtml(slot.type)}</span></div>`);
          }
          parts.push(`<div class="event-title">${escapeHtml(course.name)}</div>`);
          if (state.showRoom && slot.room) {
            parts.push(`<div class="event-details"><span class="event-chip">Sala ${escapeHtml(slot.room)}</span></div>`);
          }
          if (state.showProfessor && course.professor) {
            parts.push(`<div class="event-prof">${escapeHtml(course.professor)}</div>`);
          }

          card.innerHTML = parts.join('');

          card.addEventListener('dragstart', e => {
            e.stopPropagation();
            dragPayload = { kind: 'slot', courseId: course.id, slotId: slot.id };
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', slot.id);
            card.classList.add('dragging');
          });

          card.addEventListener('dragend', () => {
            card.classList.remove('dragging');
            dragPayload = null;
            clearDragHighlight();
          });

          card.addEventListener('click', e => {
            e.stopPropagation();
            openSlotModal({
              courseId: course.id,
              slotId: slot.id,
              day: Number(slot.day),
              blockId: slot.blockId,
              type: slot.type || 'Cátedra',
              room: slot.room || '',
              showPositionPickers: true,
            });
          });

          container.appendChild(card);
        }

        // Eventos Drag & Drop sobre la celda
        td.addEventListener('dragover', e => {
          if (!dragPayload) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = dragPayload.kind === 'slot' ? 'move' : 'copy';

          const course = state.courses.find(c => c.id === dragPayload.courseId);
          if (course) {
            const colors = getEventColors(course.color);
            td.style.setProperty('--drop-color', colors.color);
            td.style.setProperty('--drop-bg', colors.bg);
          }
          td.classList.add('drag-over');
        });

        td.addEventListener('dragleave', e => {
          if (!td.contains(e.relatedTarget)) {
            td.classList.remove('drag-over');
            td.style.removeProperty('--drop-color');
            td.style.removeProperty('--drop-bg');
          }
        });

        td.addEventListener('drop', e => {
          if (!dragPayload) return;
          e.preventDefault();
          const payload = { ...dragPayload };
          dragPayload = null;
          clearDragHighlight();

          if (payload.kind === 'course') {
            // Al soltar desde la barra lateral: solo preguntar Sala y Tipo (Cátedra / Lab / Ayudantía)
            openSlotModal({
              courseId: payload.courseId,
              slotId: null,
              day: day.id,
              blockId: blk.id,
              type: 'Cátedra',
              room: '',
              showPositionPickers: false,
            });
          } else if (payload.kind === 'slot') {
            const course = state.courses.find(c => c.id === payload.courseId);
            const slot = course && (course.slots || []).find(s => s.id === payload.slotId);
            if (!slot) return;
            slot.day = day.id;
            slot.blockId = blk.id;
            saveState();
            render();
            showToast(`Movido a ${day.name} · Bloque ${blk.label}`);
          }
        });

        td.appendChild(container);
        tr.appendChild(td);
      }

      tbody.appendChild(tr);
    }

    const badge = document.getElementById('conflictBadge');
    if (badge) {
      if (totalConflicts > 0) {
        badge.hidden = false;
        const textEl = document.getElementById('conflictText');
        if (textEl) {
          textEl.textContent = totalConflicts === 1 ? '1 tope de horario' : `${totalConflicts} topes de horario`;
        }
      } else {
        badge.hidden = true;
      }
    }
  }

  function renderLegend() {
    const legend = document.getElementById('scheduleLegend');
    if (!legend) return;
    legend.innerHTML = '';

    const usedCourses = state.courses.filter(c => c.slots && c.slots.length > 0);
    for (const c of usedCourses) {
      const item = document.createElement('div');
      item.className = 'legend-item';
      item.innerHTML = `
        <span class="legend-dot" style="background:${escapeHtml(c.color)}"></span>
        <span class="legend-name">${escapeHtml(c.name)}</span>
        ${c.professor ? `<span>· ${escapeHtml(c.professor)}</span>` : ''}
      `;
      legend.appendChild(item);
    }
  }

  function syncControls() {
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
    const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = val; };

    setVal('scheduleTitleInput', state.title);
    setVal('scheduleSubtitleInput', state.subtitle);
    setChk('showSaturday', state.showSaturday);
    setChk('optShowType', state.showType);
    setChk('optShowRoom', state.showRoom);
    setChk('optShowProfessor', state.showProfessor);

    document.querySelectorAll('#themeSegmented button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.theme === state.theme);
    });
    document.querySelectorAll('#cardStyleSegmented button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.style === state.cardStyle);
    });
  }

  /* ===========================
     Modal 1: Asignatura (nombre, profesor, color)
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
    setTimeout(() => {
      const nameInput = document.getElementById('courseName');
      if (nameInput) nameInput.focus();
    }, 40);
  }

  function closeCourseModal() {
    const modal = document.getElementById('courseModal');
    if (modal) modal.hidden = true;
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
      showToast('Asignatura creada. Arrástrala a un bloque');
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
     Modal 2: Bloque (solo Sala y Tipo al soltar)
     =========================== */
  function setSelectedSlotType(type) {
    selectedSlotType = type;
    document.querySelectorAll('#slotTypeSegmented button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.type === type);
    });
  }

  function openSlotModal({ courseId, slotId, day, blockId, type, room, showPositionPickers }) {
    const course = state.courses.find(c => c.id === courseId);
    const modal = document.getElementById('slotModal');
    if (!course || !modal) return;

    const dayObj = DAYS.find(d => d.id === Number(day)) || DAYS[0];
    const blkObj = BLOCKS.find(b => b.id === blockId) || BLOCKS[0];

    document.getElementById('slotCourseDot').style.background = course.color;
    document.getElementById('slotModalTitle').textContent = slotId ? 'Editar bloque' : 'Detalles del bloque';
    document.getElementById('slotCourseName').textContent = course.name;
    document.getElementById('slotContextPill').textContent = `${dayObj.name} · Bloque ${blkObj.label} (${blkObj.time})`;
    document.getElementById('slotCourseId').value = course.id;
    document.getElementById('slotId').value = slotId || '';
    document.getElementById('slotRoomInput').value = room || '';
    document.getElementById('slotDaySelect').value = String(dayObj.id);
    document.getElementById('slotBlockSelect').value = blkObj.id;
    setSelectedSlotType(type || 'Cátedra');

    document.getElementById('slotPositionRow').hidden = !showPositionPickers;
    document.getElementById('slotContextPill').hidden = Boolean(showPositionPickers);
    document.getElementById('deleteSlotBtn').hidden = !slotId;
    document.getElementById('saveSlotBtn').textContent = slotId ? 'Guardar cambios' : 'Agregar';

    modal.hidden = false;
    setTimeout(() => {
      const roomInput = document.getElementById('slotRoomInput');
      if (roomInput) roomInput.focus();
    }, 40);
  }

  function closeSlotModal() {
    const modal = document.getElementById('slotModal');
    if (modal) modal.hidden = true;
  }

  function handleSaveSlot(e) {
    e.preventDefault();
    const courseId = document.getElementById('slotCourseId').value;
    const slotId = document.getElementById('slotId').value;
    const day = Number(document.getElementById('slotDaySelect').value);
    const blockId = document.getElementById('slotBlockSelect').value;
    const room = document.getElementById('slotRoomInput').value.trim();

    const course = state.courses.find(c => c.id === courseId);
    if (!course) return;
    if (!Array.isArray(course.slots)) course.slots = [];

    if (day === 6) state.showSaturday = true;

    if (slotId) {
      const existing = course.slots.find(s => s.id === slotId);
      if (existing) {
        existing.day = day;
        existing.blockId = blockId;
        existing.type = selectedSlotType;
        existing.room = room;
      }
      showToast('Bloque actualizado');
    } else {
      course.slots.push({
        id: uid('s'),
        day,
        blockId,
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
    const courseId = document.getElementById('slotCourseId').value;
    const slotId = document.getElementById('slotId').value;
    const course = state.courses.find(c => c.id === courseId);
    if (!course || !slotId) return;
    course.slots = (course.slots || []).filter(s => s.id !== slotId);
    saveState();
    render();
    closeSlotModal();
    showToast('Bloque eliminado');
  }

  /* ===========================
     Exportar / Importar
     =========================== */
  async function exportPng() {
    const target = document.getElementById('scheduleExportArea');
    if (typeof window.html2canvas !== 'function') {
      showToast('No se pudo cargar el exportador PNG. Usa PDF / Imprimir.');
      return;
    }

    const btn = document.getElementById('exportPngBtn');
    const prevText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = 'Generando...';

    try {
      const canvas = await window.html2canvas(target, {
        scale: 2,
        backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--bg-surface').trim() || '#ffffff',
        useCORS: true,
        logging: false,
      });
      const link = document.createElement('a');
      const safeName = (state.title || 'horario')
        .toLowerCase()
        .replace(/[^a-z0-9áéíóúñ_-]+/gi, '-')
        .replace(/^-|-$/g, '');
      link.download = `${safeName || 'horario'}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      showToast('Horario descargado en PNG');
    } catch {
      showToast('Error al generar la imagen. Intenta con PDF / Imprimir.');
    } finally {
      btn.disabled = false;
      btn.innerHTML = prevText;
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
                .map(s => ({
                  id: s.id || uid('s'),
                  day: Number(s.day) || 1,
                  blockId: s.blockId,
                  type: s.type || 'Cátedra',
                  room: s.room || '',
                }))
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
     Inicialización
     =========================== */
  function populateSelects() {
    const daySel = document.getElementById('slotDaySelect');
    if (daySel) {
      daySel.innerHTML = '';
      for (const d of DAYS) {
        daySel.add(new Option(d.name, String(d.id)));
      }
    }

    const blkSel = document.getElementById('slotBlockSelect');
    if (blkSel) {
      blkSel.innerHTML = '';
      for (const b of BLOCKS) {
        blkSel.add(new Option(`Bloque ${b.label} (${b.time})`, b.id));
      }
    }
  }

  function bindEvents() {
    const on = (id, ev, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(ev, fn);
    };

    // Tabs sidebar
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => {
          b.classList.remove('active');
          b.setAttribute('aria-selected', 'false');
        });
        document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        const panel = document.getElementById(`tab-${btn.dataset.tab}`);
        if (panel) panel.classList.add('active');
      });
    });

    // Sidebar móvil
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    const closeSidebar = () => {
      if (sidebar) sidebar.classList.remove('open');
      if (backdrop) backdrop.classList.remove('open');
    };
    on('openSidebarBtn', 'click', () => {
      if (sidebar) sidebar.classList.add('open');
      if (backdrop) backdrop.classList.add('open');
    });
    on('closeSidebarBtn', 'click', closeSidebar);
    on('sidebarBackdrop', 'click', closeSidebar);

    // Modal de asignatura
    on('addCourseBtn', 'click', () => openCourseModal());
    on('closeModalBtn', 'click', closeCourseModal);
    on('cancelModalBtn', 'click', closeCourseModal);
    on('courseModal', 'click', e => {
      if (e.target.id === 'courseModal') closeCourseModal();
    });
    on('courseCustomColor', 'input', e => setSelectedColor(e.target.value));
    on('courseForm', 'submit', handleSaveCourse);
    on('deleteCourseBtn', 'click', handleDeleteCourse);

    // Modal de bloque
    on('closeSlotModalBtn', 'click', closeSlotModal);
    on('cancelSlotModalBtn', 'click', closeSlotModal);
    on('slotModal', 'click', e => {
      if (e.target.id === 'slotModal') closeSlotModal();
    });
    document.querySelectorAll('#slotTypeSegmented button').forEach(btn => {
      btn.addEventListener('click', () => setSelectedSlotType(btn.dataset.type));
    });
    on('slotForm', 'submit', handleSaveSlot);
    on('deleteSlotBtn', 'click', handleDeleteSlot);

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        const slotModal = document.getElementById('slotModal');
        const courseModal = document.getElementById('courseModal');
        if (slotModal && !slotModal.hidden) closeSlotModal();
        else if (courseModal && !courseModal.hidden) closeCourseModal();
      }
    });

    // Personalización
    on('scheduleTitleInput', 'input', e => {
      state.title = e.target.value;
      saveState();
      render();
    });
    on('scheduleSubtitleInput', 'input', e => {
      state.subtitle = e.target.value;
      saveState();
      render();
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
      optShowProfessor: 'showProfessor',
    };
    for (const [elId, key] of Object.entries(toggleMap)) {
      on(elId, 'change', e => {
        state[key] = e.target.checked;
        saveState();
        render();
      });
    }

    // Datos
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

    on('exportPngBtn', 'click', exportPng);
    on('printBtn', 'click', () => window.print());
  }

  populateSelects();
  initColorSwatches();
  bindEvents();
  render();
})();
