(() => {
  'use strict';

  const STORAGE_KEY = 'horario-uni-state-v2';
  const HOUR_HEIGHT = 60;
  const DEFAULT_DURATION_MIN = 90;

  const DAYS = [
    { id: 1, name: 'Lunes', short: 'Lun' },
    { id: 2, name: 'Martes', short: 'Mar' },
    { id: 3, name: 'Miércoles', short: 'Mié' },
    { id: 4, name: 'Jueves', short: 'Jue' },
    { id: 5, name: 'Viernes', short: 'Vie' },
    { id: 6, name: 'Sábado', short: 'Sáb' },
    { id: 7, name: 'Domingo', short: 'Dom' },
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
    showSunday: false,
    startHour: 8,
    endHour: 20,
    showTime: true,
    showType: true,
    showRoom: true,
    showProfessor: true,
    courses: [],
  };

  let state = loadState();
  let selectedColor = PALETTE[0];
  let selectedSlotType = 'Cátedra';
  let toastTimer = null;

  // Estado temporal de drag & drop y resize
  let dragPayload = null; // { kind: 'course', courseId } | { kind: 'slot', courseId, slotId, durationMin }
  let activePreviewEl = null;
  let suppressNextBlockClick = false;

  /* ===========================
     Utilidades
     =========================== */
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(DEFAULT_STATE),
        ...parsed,
        courses: Array.isArray(parsed.courses) ? parsed.courses : [],
      };
    } catch {
      return structuredClone(DEFAULT_STATE);
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function uid(prefix = 'id') {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function toMinutes(timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + m;
  }

  function minutesToTime(totalMin) {
    const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMin));
    return `${pad(Math.floor(clamped / 60))}:${pad(clamped % 60)}`;
  }

  function snapMinutes(min, step = 15) {
    return Math.round(min / step) * step;
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    const full = clean.length === 3
      ? clean.split('').map(c => c + c).join('')
      : clean;
    const num = parseInt(full, 16);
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
    return DAYS.filter(d => {
      if (d.id === 6) return state.showSaturday;
      if (d.id === 7) return state.showSunday;
      return true;
    });
  }

  function clearDropPreview() {
    if (activePreviewEl && activePreviewEl.parentNode) {
      activePreviewEl.remove();
    }
    activePreviewEl = null;
    document.querySelectorAll('.day-col.drag-over').forEach(c => c.classList.remove('drag-over'));
  }

  /* ===========================
     Cálculo de solapamientos
     =========================== */
  function layoutDayEvents(events) {
    if (!events.length) return { laidOut: [], conflicts: 0 };

    const sorted = [...events].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
    const groups = [];
    let currentGroup = [];
    let groupEnd = -1;

    for (const ev of sorted) {
      if (!currentGroup.length || ev.startMin < groupEnd) {
        currentGroup.push(ev);
        groupEnd = Math.max(groupEnd, ev.endMin);
      } else {
        groups.push(currentGroup);
        currentGroup = [ev];
        groupEnd = ev.endMin;
      }
    }
    if (currentGroup.length) groups.push(currentGroup);

    let conflicts = 0;
    const laidOut = [];

    for (const group of groups) {
      const cols = [];
      for (const ev of group) {
        let placed = false;
        for (let i = 0; i < cols.length; i++) {
          if (cols[i] <= ev.startMin) {
            cols[i] = ev.endMin;
            ev._col = i;
            placed = true;
            break;
          }
        }
        if (!placed) {
          ev._col = cols.length;
          cols.push(ev.endMin);
        }
      }
      const totalCols = cols.length;
      const hasConflict = totalCols > 1;
      if (hasConflict) conflicts += group.length - 1;

      for (const ev of group) {
        laidOut.push({
          ...ev,
          col: ev._col,
          totalCols,
          hasConflict,
        });
      }
    }

    return { laidOut, conflicts };
  }

  /* ===========================
     Renderizado
     =========================== */
  function render() {
    document.documentElement.setAttribute('data-theme', state.theme);

    document.getElementById('displayTitle').textContent = state.title || 'Mi Horario Universitario';
    const subEl = document.getElementById('displaySubtitle');
    subEl.textContent = state.subtitle || '';
    subEl.style.display = state.subtitle ? 'block' : 'none';

    const totalCourses = state.courses.length;
    const totalBlocks = state.courses.reduce((acc, c) => acc + (c.slots ? c.slots.length : 0), 0);
    document.getElementById('summaryStats').textContent =
      `${totalCourses} ${totalCourses === 1 ? 'asignatura' : 'asignaturas'} · ${totalBlocks} ${totalBlocks === 1 ? 'bloque' : 'bloques'}`;
    document.getElementById('scheduleMeta').textContent =
      `${totalCourses} ${totalCourses === 1 ? 'ramo' : 'ramos'} · ${totalBlocks} ${totalBlocks === 1 ? 'bloque' : 'bloques'}`;

    renderCourseList();
    renderGrid();
    renderLegend();
    syncControls();
  }

  function renderCourseList() {
    const listEl = document.getElementById('courseList');
    const emptyEl = document.getElementById('emptyCourses');
    const dragHint = document.getElementById('dragHint');
    listEl.innerHTML = '';

    if (!state.courses.length) {
      emptyEl.hidden = false;
      dragHint.hidden = true;
      return;
    }
    emptyEl.hidden = true;
    dragHint.hidden = false;

    for (const course of state.courses) {
      const slotCount = course.slots ? course.slots.length : 0;
      const item = document.createElement('div');
      item.className = 'course-item';
      item.draggable = true;
      item.title = 'Arrastra al horario para ubicar un bloque';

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
          <button type="button" class="icon-btn add-slot-quick-btn" title="Agregar bloque manual" aria-label="Agregar bloque de ${escapeHtml(course.name)}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>
          <button type="button" class="icon-btn edit-course-btn" title="Editar asignatura" aria-label="Editar ${escapeHtml(course.name)}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
        </div>
      `;

      item.addEventListener('dragstart', e => {
        dragPayload = { kind: 'course', courseId: course.id, durationMin: DEFAULT_DURATION_MIN };
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('text/plain', course.id);
        item.classList.add('dragging');
      });

      item.addEventListener('dragend', () => {
        item.classList.remove('dragging');
        dragPayload = null;
        clearDropPreview();
      });

      item.querySelector('.add-slot-quick-btn').addEventListener('click', e => {
        e.stopPropagation();
        const startMin = state.startHour * 60 + 30;
        openSlotModal({
          courseId: course.id,
          slotId: null,
          day: 1,
          start: minutesToTime(startMin),
          end: minutesToTime(startMin + DEFAULT_DURATION_MIN),
          type: 'Cátedra',
          room: '',
        });
      });

      item.querySelector('.edit-course-btn').addEventListener('click', e => {
        e.stopPropagation();
        openCourseModal(course.id);
      });

      listEl.appendChild(item);
    }
  }

  function renderGrid() {
    const grid = document.getElementById('scheduleGrid');
    const visibleDays = getVisibleDays();
    const startHour = Number(state.startHour);
    const endHour = Number(state.endHour);
    const totalHours = Math.max(1, endHour - startHour);
    const totalHeight = totalHours * HOUR_HEIGHT;

    grid.innerHTML = '';
    grid.style.setProperty('--hour-height', `${HOUR_HEIGHT}px`);
    grid.style.gridTemplateColumns = `var(--time-col-width) repeat(${visibleDays.length}, minmax(0, 1fr))`;

    // Esquina superior izquierda
    const corner = document.createElement('div');
    corner.className = 'grid-corner';
    grid.appendChild(corner);

    // Encabezados de días
    for (const day of visibleDays) {
      const dh = document.createElement('div');
      dh.className = 'day-header';
      dh.textContent = day.name;
      grid.appendChild(dh);
    }

    // Columna de horas
    const timeCol = document.createElement('div');
    timeCol.className = 'time-col';
    timeCol.style.height = `${totalHeight}px`;

    for (let h = startHour; h <= endHour; h++) {
      const lbl = document.createElement('div');
      lbl.className = 'time-label';
      lbl.textContent = `${pad(h)}:00`;
      lbl.style.top = `${(h - startHour) * HOUR_HEIGHT}px`;
      if (h === endHour) lbl.style.transform = 'translateY(-100%)';
      timeCol.appendChild(lbl);
    }
    grid.appendChild(timeCol);

    // Agrupar eventos por día
    const byDay = new Map();
    for (const day of visibleDays) byDay.set(day.id, []);

    for (const course of state.courses) {
      for (const slot of course.slots || []) {
        const dayId = Number(slot.day);
        if (!byDay.has(dayId)) continue;
        byDay.get(dayId).push({
          course,
          slot,
          startMin: toMinutes(slot.start),
          endMin: toMinutes(slot.end),
        });
      }
    }

    let totalConflicts = 0;

    // Columnas por día
    for (const day of visibleDays) {
      const col = document.createElement('div');
      col.className = 'day-col';
      col.dataset.day = String(day.id);
      col.style.height = `${totalHeight}px`;

      // Drag & Drop sobre la columna del día
      col.addEventListener('dragover', e => {
        if (!dragPayload) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = dragPayload.kind === 'slot' ? 'move' : 'copy';

        const course = state.courses.find(c => c.id === dragPayload.courseId);
        if (!course) return;

        const rect = col.getBoundingClientRect();
        const offsetY = Math.max(0, e.clientY - rect.top);
        const rawMin = startHour * 60 + (offsetY / HOUR_HEIGHT) * 60;
        const dur = dragPayload.durationMin || DEFAULT_DURATION_MIN;
        const maxStart = endHour * 60 - Math.min(dur, 30);
        const snappedStart = Math.max(startHour * 60, Math.min(maxStart, snapMinutes(rawMin, 15)));
        const snappedEnd = Math.min(endHour * 60, snappedStart + dur);

        document.querySelectorAll('.day-col.drag-over').forEach(c => {
          if (c !== col) c.classList.remove('drag-over');
        });
        col.classList.add('drag-over');

        if (!activePreviewEl) {
          activePreviewEl = document.createElement('div');
          activePreviewEl.className = 'drop-preview';
        }
        if (activePreviewEl.parentNode !== col) {
          col.appendChild(activePreviewEl);
        }

        const colors = getEventColors(course.color);
        const topPx = ((snappedStart - startHour * 60) / 60) * HOUR_HEIGHT;
        const heightPx = Math.max(28, ((snappedEnd - snappedStart) / 60) * HOUR_HEIGHT);
        activePreviewEl.style.top = `${topPx + 2}px`;
        activePreviewEl.style.height = `${heightPx - 4}px`;
        activePreviewEl.style.setProperty('--preview-color', colors.color);
        activePreviewEl.style.setProperty('--preview-bg', colors.bg);
        activePreviewEl.innerHTML = `
          <span class="drop-preview-time">${minutesToTime(snappedStart)} – ${minutesToTime(snappedEnd)}</span>
          <span class="drop-preview-title">${escapeHtml(course.name)}</span>
        `;
      });

      col.addEventListener('dragleave', e => {
        if (!col.contains(e.relatedTarget)) {
          col.classList.remove('drag-over');
          if (activePreviewEl && activePreviewEl.parentNode === col) {
            activePreviewEl.remove();
            activePreviewEl = null;
          }
        }
      });

      col.addEventListener('drop', e => {
        if (!dragPayload) return;
        e.preventDefault();
        const payload = { ...dragPayload };
        clearDropPreview();

        const rect = col.getBoundingClientRect();
        const offsetY = Math.max(0, e.clientY - rect.top);
        const rawMin = startHour * 60 + (offsetY / HOUR_HEIGHT) * 60;
        const dur = payload.durationMin || DEFAULT_DURATION_MIN;
        const maxStart = endHour * 60 - Math.min(dur, 30);
        const snappedStart = Math.max(startHour * 60, Math.min(maxStart, snapMinutes(rawMin, 15)));
        const snappedEnd = Math.min(endHour * 60, snappedStart + dur);

        if (payload.kind === 'course') {
          // Al soltar desde la barra lateral: pedir sala y tipo (Cátedra / Laboratorio / Ayudantía)
          openSlotModal({
            courseId: payload.courseId,
            slotId: null,
            day: day.id,
            start: minutesToTime(snappedStart),
            end: minutesToTime(snappedEnd),
            type: 'Cátedra',
            room: '',
          });
        } else if (payload.kind === 'slot') {
          // Mover un bloque ya existente a otro día/hora
          const course = state.courses.find(c => c.id === payload.courseId);
          if (!course) return;
          const slot = (course.slots || []).find(s => s.id === payload.slotId);
          if (!slot) return;
          slot.day = day.id;
          slot.start = minutesToTime(snappedStart);
          slot.end = minutesToTime(snappedEnd);
          saveState();
          render();
          showToast('Bloque movido');
        }
      });

      const { laidOut, conflicts } = layoutDayEvents(byDay.get(day.id));
      totalConflicts += conflicts;

      for (const ev of laidOut) {
        const minLimit = startHour * 60;
        const maxLimit = endHour * 60;
        const clampedStart = Math.max(minLimit, ev.startMin);
        const clampedEnd = Math.min(maxLimit, ev.endMin);
        if (clampedEnd <= clampedStart) continue;

        const topPx = ((clampedStart - minLimit) / 60) * HOUR_HEIGHT;
        const heightPx = Math.max(28, ((clampedEnd - clampedStart) / 60) * HOUR_HEIGHT);
        const widthPct = 100 / ev.totalCols;
        const leftPct = ev.col * widthPct;

        const colors = getEventColors(ev.course.color);

        const block = document.createElement('div');
        block.className = `event-block style-${state.cardStyle}${ev.hasConflict ? ' has-conflict' : ''}`;
        block.draggable = true;
        block.style.top = `${topPx + 2}px`;
        block.style.height = `${heightPx - 4}px`;
        block.style.left = `calc(${leftPct}% + 3px)`;
        block.style.width = `calc(${widthPct}% - 6px)`;
        block.style.setProperty('--ev-color', colors.color);
        block.style.setProperty('--ev-bg', colors.bg);
        block.style.setProperty('--ev-border', colors.border);
        block.style.setProperty('--ev-text', colors.text);

        const parts = [];
        const hasTime = state.showTime;
        const hasType = state.showType && ev.slot.type;
        if (hasTime || hasType) {
          parts.push(`
            <div class="event-top-row">
              ${hasTime ? `<span class="event-time">${escapeHtml(ev.slot.start)} – ${escapeHtml(ev.slot.end)}</span>` : '<span></span>'}
              ${hasType ? `<span class="event-type-badge">${escapeHtml(ev.slot.type)}</span>` : ''}
            </div>
          `);
        }

        parts.push(`<div class="event-title">${escapeHtml(ev.course.name)}</div>`);

        if (state.showRoom && ev.slot.room) {
          parts.push(`<div class="event-details"><span class="event-chip">Sala ${escapeHtml(ev.slot.room)}</span></div>`);
        }

        if (state.showProfessor && ev.course.professor) {
          parts.push(`<div class="event-prof">${escapeHtml(ev.course.professor)}</div>`);
        }

        parts.push('<div class="resize-handle" title="Arrastra para ajustar la duración"></div>');

        block.innerHTML = parts.join('');

        // Arrastrar bloque existente para reubicarlo
        block.addEventListener('dragstart', e => {
          dragPayload = {
            kind: 'slot',
            courseId: ev.course.id,
            slotId: ev.slot.id,
            durationMin: Math.max(30, ev.endMin - ev.startMin),
          };
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', ev.slot.id);
          block.classList.add('dragging');
        });

        block.addEventListener('dragend', () => {
          block.classList.remove('dragging');
          dragPayload = null;
          clearDropPreview();
        });

        // Redimensionar duración desde el borde inferior
        const resizeHandle = block.querySelector('.resize-handle');
        resizeHandle.addEventListener('mousedown', e => {
          e.stopPropagation();
          e.preventDefault();
          startResize(e, ev.course.id, ev.slot.id, ev.startMin, ev.endMin, block);
        });

        // Clic para editar sala / tipo / horario o eliminar el bloque
        block.addEventListener('click', e => {
          e.stopPropagation();
          if (suppressNextBlockClick) {
            suppressNextBlockClick = false;
            return;
          }
          openSlotModal({
            courseId: ev.course.id,
            slotId: ev.slot.id,
            day: Number(ev.slot.day),
            start: ev.slot.start,
            end: ev.slot.end,
            type: ev.slot.type || 'Cátedra',
            room: ev.slot.room || '',
          });
        });

        col.appendChild(block);
      }

      grid.appendChild(col);
    }

    const badge = document.getElementById('conflictBadge');
    if (totalConflicts > 0) {
      badge.hidden = false;
      document.getElementById('conflictText').textContent =
        totalConflicts === 1 ? '1 tope de horario' : `${totalConflicts} topes de horario`;
    } else {
      badge.hidden = true;
    }
  }

  function startResize(startEvent, courseId, slotId, startMin, origEndMin, blockEl) {
    const startY = startEvent.clientY;
    const minLimit = Number(state.startHour) * 60;
    const maxLimit = Number(state.endHour) * 60;
    let currentEndMin = origEndMin;
    let moved = false;
    blockEl.draggable = false;

    const onMove = e => {
      if (Math.abs(e.clientY - startY) > 3) moved = true;
      const deltaY = e.clientY - startY;
      const deltaMin = (deltaY / HOUR_HEIGHT) * 60;
      currentEndMin = Math.max(startMin + 30, Math.min(maxLimit, snapMinutes(origEndMin + deltaMin, 15)));
      const clampedStart = Math.max(minLimit, startMin);
      const newHeight = Math.max(28, ((currentEndMin - clampedStart) / 60) * HOUR_HEIGHT);
      blockEl.style.height = `${newHeight - 4}px`;
      const timeEl = blockEl.querySelector('.event-time');
      if (timeEl) {
        timeEl.textContent = `${minutesToTime(startMin)} – ${minutesToTime(currentEndMin)}`;
      }
    };

    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      blockEl.draggable = true;
      if (moved) {
        suppressNextBlockClick = true;
        setTimeout(() => { suppressNextBlockClick = false; }, 0);
      }
      if (currentEndMin !== origEndMin) {
        const course = state.courses.find(c => c.id === courseId);
        const slot = course && (course.slots || []).find(s => s.id === slotId);
        if (slot) {
          slot.end = minutesToTime(currentEndMin);
          saveState();
          render();
        }
      }
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  function renderLegend() {
    const legend = document.getElementById('scheduleLegend');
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
    document.getElementById('scheduleTitleInput').value = state.title;
    document.getElementById('scheduleSubtitleInput').value = state.subtitle;
    document.getElementById('showSaturday').checked = state.showSaturday;
    document.getElementById('showSunday').checked = state.showSunday;
    document.getElementById('startHourSelect').value = String(state.startHour);
    document.getElementById('endHourSelect').value = String(state.endHour);
    document.getElementById('optShowTime').checked = state.showTime;
    document.getElementById('optShowType').checked = state.showType;
    document.getElementById('optShowRoom').checked = state.showRoom;
    document.getElementById('optShowProfessor').checked = state.showProfessor;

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
    document.getElementById('courseCustomColor').value = color;
    document.querySelectorAll('#colorSwatches .swatch').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.color.toLowerCase() === color.toLowerCase());
    });
  }

  function openCourseModal(courseId = null) {
    const modal = document.getElementById('courseModal');
    const formError = document.getElementById('formError');
    const deleteBtn = document.getElementById('deleteCourseBtn');

    formError.hidden = true;

    if (courseId) {
      const course = state.courses.find(c => c.id === courseId);
      if (!course) return;
      document.getElementById('modalTitle').textContent = 'Editar asignatura';
      document.getElementById('courseId').value = course.id;
      document.getElementById('courseName').value = course.name;
      document.getElementById('courseProfessor').value = course.professor || '';
      setSelectedColor(course.color || PALETTE[0]);
      deleteBtn.hidden = false;
    } else {
      document.getElementById('modalTitle').textContent = 'Nueva asignatura';
      document.getElementById('courseId').value = '';
      document.getElementById('courseName').value = '';
      document.getElementById('courseProfessor').value = '';
      setSelectedColor(PALETTE[state.courses.length % PALETTE.length]);
      deleteBtn.hidden = true;
    }

    modal.hidden = false;
    setTimeout(() => document.getElementById('courseName').focus(), 40);
  }

  function closeCourseModal() {
    document.getElementById('courseModal').hidden = true;
  }

  function handleSaveCourse(e) {
    e.preventDefault();
    const formError = document.getElementById('formError');
    const id = document.getElementById('courseId').value.trim();
    const name = document.getElementById('courseName').value.trim();
    const professor = document.getElementById('courseProfessor').value.trim();

    if (!name) {
      formError.textContent = 'Por favor ingresa el nombre de la asignatura.';
      formError.hidden = false;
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
      showToast('Asignatura creada. Arrástrala al horario');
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
     Modal 2: Bloque (tipo + sala)
     =========================== */
  function setSelectedSlotType(type) {
    selectedSlotType = type;
    document.querySelectorAll('#slotTypeSegmented button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.type === type);
    });
  }

  function openSlotModal({ courseId, slotId, day, start, end, type, room }) {
    const course = state.courses.find(c => c.id === courseId);
    if (!course) return;

    document.getElementById('slotFormError').hidden = true;
    document.getElementById('slotCourseDot').style.background = course.color;
    document.getElementById('slotModalTitle').textContent = slotId ? 'Editar bloque' : 'Ubicar en horario';
    document.getElementById('slotCourseName').textContent = course.name;
    document.getElementById('slotCourseId').value = course.id;
    document.getElementById('slotId').value = slotId || '';
    document.getElementById('slotRoomInput').value = room || '';
    document.getElementById('slotDaySelect').value = String(day);
    document.getElementById('slotStartInput').value = start;
    document.getElementById('slotEndInput').value = end;
    setSelectedSlotType(type || 'Cátedra');

    document.getElementById('deleteSlotBtn').hidden = !slotId;
    document.getElementById('saveSlotBtn').textContent = slotId ? 'Guardar cambios' : 'Agregar bloque';

    document.getElementById('slotModal').hidden = false;
    setTimeout(() => document.getElementById('slotRoomInput').focus(), 40);
  }

  function closeSlotModal() {
    document.getElementById('slotModal').hidden = true;
  }

  function handleSaveSlot(e) {
    e.preventDefault();
    const errEl = document.getElementById('slotFormError');
    const courseId = document.getElementById('slotCourseId').value;
    const slotId = document.getElementById('slotId').value;
    const day = Number(document.getElementById('slotDaySelect').value);
    const start = document.getElementById('slotStartInput').value;
    const end = document.getElementById('slotEndInput').value;
    const room = document.getElementById('slotRoomInput').value.trim();

    if (!start || !end || toMinutes(end) <= toMinutes(start)) {
      errEl.textContent = 'La hora de término debe ser posterior a la hora de inicio.';
      errEl.hidden = false;
      return;
    }

    const course = state.courses.find(c => c.id === courseId);
    if (!course) return;
    if (!Array.isArray(course.slots)) course.slots = [];

    if (day === 6) state.showSaturday = true;
    if (day === 7) state.showSunday = true;

    const sh = Math.floor(toMinutes(start) / 60);
    const eh = Math.ceil(toMinutes(end) / 60);
    if (sh < state.startHour) state.startHour = Math.max(6, sh);
    if (eh > state.endHour) state.endHour = Math.min(23, eh);

    if (slotId) {
      const existing = course.slots.find(s => s.id === slotId);
      if (existing) {
        existing.day = day;
        existing.start = start;
        existing.end = end;
        existing.type = selectedSlotType;
        existing.room = room;
      }
      showToast('Bloque actualizado');
    } else {
      course.slots.push({
        id: uid('s'),
        day,
        start,
        end,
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
        // Asegurar IDs en bloques importados
        const normalizedCourses = parsed.courses.map(c => ({
          id: c.id || uid('c'),
          name: c.name || 'Asignatura',
          professor: c.professor || '',
          color: c.color || PALETTE[0],
          slots: Array.isArray(c.slots)
            ? c.slots.map(s => ({
                id: s.id || uid('s'),
                day: Number(s.day) || 1,
                start: s.start || '08:30',
                end: s.end || '10:00',
                type: s.type || 'Cátedra',
                room: s.room || '',
              }))
            : [],
        }));
        state = {
          ...structuredClone(DEFAULT_STATE),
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
    const startSel = document.getElementById('startHourSelect');
    const endSel = document.getElementById('endHourSelect');
    startSel.innerHTML = '';
    endSel.innerHTML = '';
    for (let h = 6; h <= 22; h++) {
      startSel.add(new Option(`${pad(h)}:00`, String(h)));
    }
    for (let h = 8; h <= 23; h++) {
      endSel.add(new Option(`${pad(h)}:00`, String(h)));
    }

    const daySel = document.getElementById('slotDaySelect');
    daySel.innerHTML = '';
    for (const d of DAYS) {
      daySel.add(new Option(d.name, String(d.id)));
    }
  }

  function bindEvents() {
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
        document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
      });
    });

    // Sidebar móvil
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    const closeSidebar = () => {
      sidebar.classList.remove('open');
      backdrop.classList.remove('open');
    };
    document.getElementById('openSidebarBtn').addEventListener('click', () => {
      sidebar.classList.add('open');
      backdrop.classList.add('open');
    });
    document.getElementById('closeSidebarBtn').addEventListener('click', closeSidebar);
    backdrop.addEventListener('click', closeSidebar);

    // Modal de asignatura
    document.getElementById('addCourseBtn').addEventListener('click', () => openCourseModal());
    document.getElementById('closeModalBtn').addEventListener('click', closeCourseModal);
    document.getElementById('cancelModalBtn').addEventListener('click', closeCourseModal);
    document.getElementById('courseModal').addEventListener('click', e => {
      if (e.target.id === 'courseModal') closeCourseModal();
    });
    document.getElementById('courseCustomColor').addEventListener('input', e => {
      setSelectedColor(e.target.value);
    });
    document.getElementById('courseForm').addEventListener('submit', handleSaveCourse);
    document.getElementById('deleteCourseBtn').addEventListener('click', handleDeleteCourse);

    // Modal de bloque
    document.getElementById('closeSlotModalBtn').addEventListener('click', closeSlotModal);
    document.getElementById('cancelSlotModalBtn').addEventListener('click', closeSlotModal);
    document.getElementById('slotModal').addEventListener('click', e => {
      if (e.target.id === 'slotModal') closeSlotModal();
    });
    document.querySelectorAll('#slotTypeSegmented button').forEach(btn => {
      btn.addEventListener('click', () => setSelectedSlotType(btn.dataset.type));
    });
    document.getElementById('slotForm').addEventListener('submit', handleSaveSlot);
    document.getElementById('deleteSlotBtn').addEventListener('click', handleDeleteSlot);

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (!document.getElementById('slotModal').hidden) closeSlotModal();
        else if (!document.getElementById('courseModal').hidden) closeCourseModal();
      }
    });

    // Personalización
    document.getElementById('scheduleTitleInput').addEventListener('input', e => {
      state.title = e.target.value;
      saveState();
      render();
    });
    document.getElementById('scheduleSubtitleInput').addEventListener('input', e => {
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
      showSunday: 'showSunday',
      optShowTime: 'showTime',
      optShowType: 'showType',
      optShowRoom: 'showRoom',
      optShowProfessor: 'showProfessor',
    };
    for (const [elId, key] of Object.entries(toggleMap)) {
      document.getElementById(elId).addEventListener('change', e => {
        state[key] = e.target.checked;
        saveState();
        render();
      });
    }

    document.getElementById('startHourSelect').addEventListener('change', e => {
      const val = Number(e.target.value);
      state.startHour = Math.min(val, state.endHour - 1);
      saveState();
      render();
    });

    document.getElementById('endHourSelect').addEventListener('change', e => {
      const val = Number(e.target.value);
      state.endHour = Math.max(val, state.startHour + 1);
      saveState();
      render();
    });

    // Datos
    document.getElementById('clearAllBtn').addEventListener('click', () => {
      if (!state.courses.length) return;
      if (confirm('¿Seguro que deseas borrar todas las asignaturas y bloques del horario?')) {
        state.courses = [];
        saveState();
        render();
        showToast('Horario limpiado');
      }
    });

    document.getElementById('exportJsonBtn').addEventListener('click', exportJson);
    document.getElementById('importJsonInput').addEventListener('change', e => {
      importJson(e.target.files[0]);
      e.target.value = '';
    });

    document.getElementById('exportPngBtn').addEventListener('click', exportPng);
    document.getElementById('printBtn').addEventListener('click', () => window.print());
  }

  populateSelects();
  initColorSwatches();
  bindEvents();
  render();
})();
