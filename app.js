(() => {
  'use strict';

  const STORAGE_KEY = 'horario-uni-state-v1';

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

  const SAMPLE_COURSES = [
    {
      id: 'sample-1',
      name: 'Cálculo Diferencial',
      section: 'P-01',
      room: 'A-201',
      professor: 'Prof. Andrés Morales',
      color: '#4f46e5',
      slots: [
        { day: 1, start: '08:30', end: '10:00', room: '' },
        { day: 3, start: '08:30', end: '10:00', room: '' },
      ],
    },
    {
      id: 'sample-2',
      name: 'Programación I',
      section: 'P-02',
      room: 'Lab-3',
      professor: 'Prof. Camila Rojas',
      color: '#0ea5e9',
      slots: [
        { day: 1, start: '10:15', end: '11:45', room: 'B-104' },
        { day: 4, start: '10:15', end: '11:45', room: 'Lab-3' },
      ],
    },
    {
      id: 'sample-3',
      name: 'Física Mecánica',
      section: 'P-01',
      room: 'C-302',
      professor: 'Prof. Diego Herrera',
      color: '#10b981',
      slots: [
        { day: 2, start: '08:30', end: '10:00', room: '' },
        { day: 5, start: '08:30', end: '10:00', room: '' },
      ],
    },
    {
      id: 'sample-4',
      name: 'Álgebra Lineal',
      section: 'P-03',
      room: 'A-105',
      professor: 'Prof. Sofía Vargas',
      color: '#f59e0b',
      slots: [
        { day: 2, start: '11:30', end: '13:00', room: '' },
        { day: 4, start: '14:00', end: '15:30', room: '' },
      ],
    },
    {
      id: 'sample-5',
      name: 'Inglés Técnico',
      section: 'P-04',
      room: 'D-210',
      professor: 'Prof. Laura Méndez',
      color: '#f43f5e',
      slots: [
        { day: 3, start: '14:30', end: '16:00', room: '' },
      ],
    },
    {
      id: 'sample-6',
      name: 'Taller de Diseño',
      section: 'P-01',
      room: 'Taller 2',
      professor: 'Prof. Javier Silva',
      color: '#8b5cf6',
      slots: [
        { day: 5, start: '10:30', end: '12:30', room: '' },
      ],
    },
  ];

  const DEFAULT_STATE = {
    title: 'Mi Horario Universitario',
    subtitle: 'Semestre 2027-1',
    theme: 'light',
    cardStyle: 'soft',
    showSaturday: false,
    showSunday: false,
    startHour: 8,
    endHour: 19,
    showTime: true,
    showRoom: true,
    showSection: true,
    showProfessor: true,
    courses: SAMPLE_COURSES,
  };

  let state = loadState();
  let selectedColor = PALETTE[0];
  let toastTimer = null;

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

  function uid() {
    return 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function toMinutes(timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + m;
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

  function darkenHex(hex, amount) {
    const { r, g, b } = hexToRgb(hex);
    const f = 1 - amount;
    return `rgb(${Math.round(r * f)}, ${Math.round(g * f)}, ${Math.round(b * f)})`;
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

    // Títulos
    document.getElementById('displayTitle').textContent = state.title || 'Mi Horario Universitario';
    const subEl = document.getElementById('displaySubtitle');
    subEl.textContent = state.subtitle || '';
    subEl.style.display = state.subtitle ? 'block' : 'none';

    // Estadísticas
    const totalCourses = state.courses.length;
    const totalBlocks = state.courses.reduce((acc, c) => acc + c.slots.length, 0);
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
    listEl.innerHTML = '';

    if (!state.courses.length) {
      emptyEl.hidden = false;
      return;
    }
    emptyEl.hidden = true;

    for (const course of state.courses) {
      const item = document.createElement('div');
      item.className = 'course-item';
      item.addEventListener('click', () => openCourseModal(course.id));

      const slotsSummary = course.slots
        .map(s => {
          const d = DAYS.find(day => day.id === Number(s.day));
          return `${d ? d.short : ''} ${s.start}–${s.end}`;
        })
        .join(' · ');

      const metaParts = [];
      if (course.section) metaParts.push(`Par. ${escapeHtml(course.section)}`);
      if (course.room) metaParts.push(`Sala ${escapeHtml(course.room)}`);
      if (course.professor) metaParts.push(escapeHtml(course.professor));

      item.innerHTML = `
        <span class="course-dot" style="background:${escapeHtml(course.color)}"></span>
        <div class="course-item-info">
          <div class="course-item-title">${escapeHtml(course.name)}</div>
          ${metaParts.length ? `<div class="course-item-meta">${metaParts.map(p => `<span>${p}</span>`).join('')}</div>` : ''}
          <div class="course-item-slots">${escapeHtml(slotsSummary)}</div>
        </div>
      `;
      listEl.appendChild(item);
    }
  }

  function renderGrid() {
    const grid = document.getElementById('scheduleGrid');
    const visibleDays = getVisibleDays();
    const hourHeight = 60;
    const startHour = Number(state.startHour);
    const endHour = Number(state.endHour);
    const totalHours = Math.max(1, endHour - startHour);
    const totalHeight = totalHours * hourHeight;

    grid.innerHTML = '';
    grid.style.setProperty('--hour-height', `${hourHeight}px`);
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
      lbl.style.top = `${(h - startHour) * hourHeight}px`;
      if (h === endHour) lbl.style.transform = 'translateY(-100%)';
      timeCol.appendChild(lbl);
    }
    grid.appendChild(timeCol);

    // Agrupar eventos por día
    const byDay = new Map();
    for (const day of visibleDays) byDay.set(day.id, []);

    for (const course of state.courses) {
      for (const slot of course.slots) {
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
      col.style.height = `${totalHeight}px`;
      col.title = `Haz clic para agregar una asignatura el ${day.name}`;

      col.addEventListener('click', e => {
        if (e.target !== col) return;
        const rect = col.getBoundingClientRect();
        const offsetY = Math.max(0, e.clientY - rect.top);
        const clickedMinutes = startHour * 60 + Math.floor((offsetY / hourHeight) * 60 / 30) * 30;
        const endMinutes = Math.min(23 * 60 + 30, clickedMinutes + 90);
        const startStr = `${pad(Math.floor(clickedMinutes / 60))}:${pad(clickedMinutes % 60)}`;
        const endStr = `${pad(Math.floor(endMinutes / 60))}:${pad(endMinutes % 60)}`;
        openCourseModal(null, { day: day.id, start: startStr, end: endStr });
      });

      const { laidOut, conflicts } = layoutDayEvents(byDay.get(day.id));
      totalConflicts += conflicts;

      for (const ev of laidOut) {
        const minLimit = startHour * 60;
        const maxLimit = endHour * 60;
        const clampedStart = Math.max(minLimit, ev.startMin);
        const clampedEnd = Math.min(maxLimit, ev.endMin);
        if (clampedEnd <= clampedStart) continue;

        const topPx = ((clampedStart - minLimit) / 60) * hourHeight;
        const heightPx = Math.max(26, ((clampedEnd - clampedStart) / 60) * hourHeight);
        const widthPct = 100 / ev.totalCols;
        const leftPct = ev.col * widthPct;

        const colors = getEventColors(ev.course.color);
        const room = ev.slot.room || ev.course.room || '';

        const block = document.createElement('div');
        block.className = `event-block style-${state.cardStyle}${ev.hasConflict ? ' has-conflict' : ''}`;
        block.style.top = `${topPx + 2}px`;
        block.style.height = `${heightPx - 4}px`;
        block.style.left = `calc(${leftPct}% + 3px)`;
        block.style.width = `calc(${widthPct}% - 6px)`;
        block.style.setProperty('--ev-color', colors.color);
        block.style.setProperty('--ev-bg', colors.bg);
        block.style.setProperty('--ev-border', colors.border);
        block.style.setProperty('--ev-text', colors.text);

        const parts = [];
        if (state.showTime) {
          parts.push(`<div class="event-time">${escapeHtml(ev.slot.start)} – ${escapeHtml(ev.slot.end)}</div>`);
        }
        parts.push(`<div class="event-title">${escapeHtml(ev.course.name)}</div>`);

        const chips = [];
        if (state.showRoom && room) {
          chips.push(`<span class="event-chip">Sala ${escapeHtml(room)}</span>`);
        }
        if (state.showSection && ev.course.section) {
          chips.push(`<span class="event-chip">Par. ${escapeHtml(ev.course.section)}</span>`);
        }
        if (chips.length) {
          parts.push(`<div class="event-details">${chips.join('')}</div>`);
        }

        if (state.showProfessor && ev.course.professor) {
          parts.push(`<div class="event-prof">${escapeHtml(ev.course.professor)}</div>`);
        }

        block.innerHTML = parts.join('');
        block.addEventListener('click', e => {
          e.stopPropagation();
          openCourseModal(ev.course.id);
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

  function renderLegend() {
    const legend = document.getElementById('scheduleLegend');
    legend.innerHTML = '';

    for (const c of state.courses) {
      const item = document.createElement('div');
      item.className = 'legend-item';
      const extra = [];
      if (c.section) extra.push(`Par. ${escapeHtml(c.section)}`);
      if (c.professor) extra.push(escapeHtml(c.professor));
      item.innerHTML = `
        <span class="legend-dot" style="background:${escapeHtml(c.color)}"></span>
        <span class="legend-name">${escapeHtml(c.name)}</span>
        ${extra.length ? `<span>· ${extra.join(' · ')}</span>` : ''}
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
    document.getElementById('optShowRoom').checked = state.showRoom;
    document.getElementById('optShowSection').checked = state.showSection;
    document.getElementById('optShowProfessor').checked = state.showProfessor;

    document.querySelectorAll('#themeSegmented button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.theme === state.theme);
    });
    document.querySelectorAll('#cardStyleSegmented button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.style === state.cardStyle);
    });
  }

  /* ===========================
     Modal de asignaturas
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

  function createSlotRow(slot = { day: 1, start: '08:30', end: '10:00', room: '' }) {
    const row = document.createElement('div');
    row.className = 'slot-row';

    const dayOptions = DAYS.map(
      d => `<option value="${d.id}" ${Number(slot.day) === d.id ? 'selected' : ''}>${d.name}</option>`
    ).join('');

    row.innerHTML = `
      <select class="input slot-day" aria-label="Día">${dayOptions}</select>
      <input type="time" class="input slot-start" value="${escapeHtml(slot.start)}" required aria-label="Hora inicio" />
      <input type="time" class="input slot-end" value="${escapeHtml(slot.end)}" required aria-label="Hora fin" />
      <input type="text" class="input slot-room" value="${escapeHtml(slot.room || '')}" placeholder="Sala opc." maxlength="25" aria-label="Sala específica" />
      <button type="button" class="icon-btn remove-slot-btn" title="Quitar bloque" aria-label="Quitar bloque">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    `;

    row.querySelector('.remove-slot-btn').addEventListener('click', () => {
      const container = document.getElementById('slotsContainer');
      if (container.children.length > 1) {
        row.remove();
      } else {
        showToast('La asignatura debe tener al menos un bloque.');
      }
    });

    return row;
  }

  function openCourseModal(courseId = null, presetSlot = null) {
    const modal = document.getElementById('courseModal');
    const formError = document.getElementById('formError');
    const slotsContainer = document.getElementById('slotsContainer');
    const deleteBtn = document.getElementById('deleteCourseBtn');

    formError.hidden = true;
    slotsContainer.innerHTML = '';

    if (courseId) {
      const course = state.courses.find(c => c.id === courseId);
      if (!course) return;
      document.getElementById('modalTitle').textContent = 'Editar asignatura';
      document.getElementById('courseId').value = course.id;
      document.getElementById('courseName').value = course.name;
      document.getElementById('courseSection').value = course.section || '';
      document.getElementById('courseRoom').value = course.room || '';
      document.getElementById('courseProfessor').value = course.professor || '';
      setSelectedColor(course.color || PALETTE[0]);
      course.slots.forEach(s => slotsContainer.appendChild(createSlotRow(s)));
      deleteBtn.hidden = false;
    } else {
      document.getElementById('modalTitle').textContent = 'Nueva asignatura';
      document.getElementById('courseId').value = '';
      document.getElementById('courseName').value = '';
      document.getElementById('courseSection').value = '';
      document.getElementById('courseRoom').value = '';
      document.getElementById('courseProfessor').value = '';
      const nextColor = PALETTE[state.courses.length % PALETTE.length];
      setSelectedColor(nextColor);
      slotsContainer.appendChild(
        createSlotRow(presetSlot || { day: 1, start: '08:30', end: '10:00', room: '' })
      );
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
    const section = document.getElementById('courseSection').value.trim();
    const room = document.getElementById('courseRoom').value.trim();
    const professor = document.getElementById('courseProfessor').value.trim();

    if (!name) {
      formError.textContent = 'Por favor ingresa el nombre de la asignatura.';
      formError.hidden = false;
      return;
    }

    const slotRows = Array.from(document.querySelectorAll('#slotsContainer .slot-row'));
    const slots = [];

    for (const row of slotRows) {
      const day = Number(row.querySelector('.slot-day').value);
      const start = row.querySelector('.slot-start').value;
      const end = row.querySelector('.slot-end').value;
      const slotRoom = row.querySelector('.slot-room').value.trim();

      if (!start || !end || toMinutes(end) <= toMinutes(start)) {
        formError.textContent = 'La hora de término debe ser posterior a la hora de inicio en todos los bloques.';
        formError.hidden = false;
        return;
      }

      if (day === 6) state.showSaturday = true;
      if (day === 7) state.showSunday = true;

      slots.push({ day, start, end, room: slotRoom });
    }

    // Ajustar rango horario automáticamente si el bloque queda fuera
    for (const s of slots) {
      const sh = Math.floor(toMinutes(s.start) / 60);
      const eh = Math.ceil(toMinutes(s.end) / 60);
      if (sh < state.startHour) state.startHour = Math.max(6, sh);
      if (eh > state.endHour) state.endHour = Math.min(23, eh);
    }

    const courseData = {
      id: id || uid(),
      name,
      section,
      room,
      professor,
      color: selectedColor,
      slots,
    };

    if (id) {
      const idx = state.courses.findIndex(c => c.id === id);
      if (idx !== -1) state.courses[idx] = courseData;
      showToast('Asignatura actualizada');
    } else {
      state.courses.push(courseData);
      showToast('Asignatura agregada');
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
        state = {
          ...structuredClone(DEFAULT_STATE),
          ...parsed,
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
  function populateHourSelects() {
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

    // Modal
    document.getElementById('addCourseBtn').addEventListener('click', () => openCourseModal());
    document.getElementById('closeModalBtn').addEventListener('click', closeCourseModal);
    document.getElementById('cancelModalBtn').addEventListener('click', closeCourseModal);
    document.getElementById('courseModal').addEventListener('click', e => {
      if (e.target.id === 'courseModal') closeCourseModal();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !document.getElementById('courseModal').hidden) {
        closeCourseModal();
      }
    });

    document.getElementById('addSlotBtn').addEventListener('click', () => {
      const container = document.getElementById('slotsContainer');
      const last = container.lastElementChild;
      const preset = last
        ? {
            day: Math.min(7, Number(last.querySelector('.slot-day').value) + 2 > 5 ? 3 : Number(last.querySelector('.slot-day').value) + 2),
            start: last.querySelector('.slot-start').value,
            end: last.querySelector('.slot-end').value,
            room: '',
          }
        : { day: 1, start: '08:30', end: '10:00', room: '' };
      container.appendChild(createSlotRow(preset));
    });

    document.getElementById('courseCustomColor').addEventListener('input', e => {
      setSelectedColor(e.target.value);
    });

    document.getElementById('courseForm').addEventListener('submit', handleSaveCourse);
    document.getElementById('deleteCourseBtn').addEventListener('click', handleDeleteCourse);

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
      optShowRoom: 'showRoom',
      optShowSection: 'showSection',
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

    // Acciones de datos
    const loadSample = () => {
      state.courses = structuredClone(SAMPLE_COURSES);
      state.startHour = 8;
      state.endHour = 19;
      saveState();
      render();
      showToast('Horario de ejemplo cargado');
    };
    document.getElementById('loadSampleBtn').addEventListener('click', loadSample);
    document.getElementById('loadSampleBtnEmpty').addEventListener('click', loadSample);

    document.getElementById('clearAllBtn').addEventListener('click', () => {
      if (!state.courses.length) return;
      if (confirm('¿Seguro que deseas borrar todas las asignaturas del horario?')) {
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

  populateHourSelects();
  initColorSwatches();
  bindEvents();
  render();
})();
