(() => {
  'use strict';

  const PDFJS_SCRIPTS = [
    [
      'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js',
      'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js',
    ],
    [
      'https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.min.js',
      'https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.worker.min.js',
    ],
  ];

  const TESSERACT_SCRIPTS = [
    'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
    'https://unpkg.com/tesseract.js@5/dist/tesseract.min.js',
  ];

  const DAY_LOOKUP = {
    lunes: 1,
    martes: 2,
    miercoles: 3,
    jueves: 4,
    viernes: 5,
    sabado: 6,
    domingo: 7,
  };

  // Bloques horarios USM estándar (en minutos desde 00:00)
  const USM_BLOCKS = [
    { id: '1-2',   startMin: 8 * 60 + 15,  endMin: 9 * 60 + 25 },
    { id: '3-4',   startMin: 9 * 60 + 40,  endMin: 10 * 60 + 50 },
    { id: '5-6',   startMin: 11 * 60 + 5,  endMin: 12 * 60 + 15 },
    { id: '7-8',   startMin: 12 * 60 + 30, endMin: 13 * 60 + 40 },
    { id: '9-10',  startMin: 14 * 60 + 40, endMin: 15 * 60 + 50 },
    { id: '11-12', startMin: 16 * 60 + 5,  endMin: 17 * 60 + 15 },
    { id: '13-14', startMin: 17 * 60 + 30, endMin: 18 * 60 + 40 },
    { id: '15-16', startMin: 18 * 60 + 50, endMin: 20 * 60 + 0 },
    { id: '17-18', startMin: 20 * 60 + 10, endMin: 21 * 60 + 20 },
    { id: '19-20', startMin: 21 * 60 + 30, endMin: 22 * 60 + 40 },
  ];

  const LOWER_WORDS = new Set([
    'a', 'al', 'con', 'de', 'del', 'e', 'el', 'en', 'la', 'las', 'los', 'o', 'para', 'por', 'sin', 'u', 'y', 'y/o',
  ]);

  const UPPER_TOKENS = new Set(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'USM', 'UTFSM', 'TIC', 'TI']);

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        if (existing.dataset.loaded === '1') return resolve();
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error(`No se pudo cargar ${src}`)), { once: true });
        return;
      }
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => {
        s.dataset.loaded = '1';
        resolve();
      };
      s.onerror = () => reject(new Error(`No se pudo cargar ${src}`));
      document.head.appendChild(s);
    });
  }

  async function ensurePdfJs() {
    if (window.pdfjsLib && window.pdfjsWorker) return window.pdfjsLib;
    for (const pair of PDFJS_SCRIPTS) {
      try {
        await loadScript(pair[0]);
        await loadScript(pair[1]);
        if (window.pdfjsLib) return window.pdfjsLib;
      } catch {
        // Probar siguiente CDN
      }
    }
    throw new Error('No se pudo cargar el lector de PDF. Revisa tu conexión a internet.');
  }

  async function ensureTesseract() {
    if (window.Tesseract && typeof window.Tesseract.createWorker === 'function') {
      return window.Tesseract;
    }
    for (const src of TESSERACT_SCRIPTS) {
      try {
        await loadScript(src);
        if (window.Tesseract && typeof window.Tesseract.createWorker === 'function') {
          return window.Tesseract;
        }
      } catch {
        // Probar siguiente CDN
      }
    }
    throw new Error('No se pudo cargar el módulo de lectura OCR para este PDF.');
  }

  function stripAccents(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function parseDayWord(text) {
    const clean = stripAccents(text).toLowerCase().replace(/[^a-z]/g, '');
    return DAY_LOOKUP[clean] || null;
  }

  function toSpanishTitleCase(raw) {
    const clean = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    let prevEndedSentence = true;
    return clean
      .split(' ')
      .map((word, idx) => {
        const bare = word.replace(/^[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+|[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+$/g, '');
        const upperBare = bare.toUpperCase();
        const isFirst = idx === 0 || prevEndedSentence;
        prevEndedSentence = /[:!?]$/.test(word);

        if (UPPER_TOKENS.has(upperBare)) {
          return word.toUpperCase();
        }
        const lower = word.toLocaleLowerCase('es-CL');
        if (!isFirst && LOWER_WORDS.has(lower)) {
          return lower;
        }
        return lower.replace(/[a-záéíóúüñ]/i, ch => ch.toLocaleUpperCase('es-CL'));
      })
      .join(' ');
  }

  function formatProfessorName(raw) {
    const clean = String(raw || '')
      .replace(/[|—–_~`^"';,]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean || clean.length < 3 || !/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{2,}/.test(clean)) return '';
    return toSpanishTitleCase(clean);
  }

  function cleanRoomText(raw) {
    let s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    // Quitar prefijo "sala" o error OCR común "cala" y puntuación suelta
    s = s.replace(/^[—–\-.,:;\s]+/, '');
    s = s.replace(/^[sc]ala\b[:.\s-]*/i, '');
    s = s.replace(/^[—–\-.,:;\s]+/, '');
    // Corregir artefactos frecuentes de OCR en sufijos de campus (-SJ leído como -S), -5], -5), -SJ], -5J, -5)
    s = s.replace(/-[S5]J?[\]\)}]+/g, '-SJ');
    s = s.replace(/-5[JI]\b/g, '-SJ');
    s = s.replace(/-[S5]I\b/g, '-SJ');
    s = s.replace(/-5(?=\s|$)/g, '-SJ');
    // Corregir O/I/L confundidos con 0/1 dentro del código numérico de sala (ej. AOL1-SJ -> A011-SJ)
    s = s.replace(/\b([A-Z])([0-9OILl]{2,4})(?=-|\s|$)/g, (_, bldg, code) => {
      if (!/\d/.test(code)) return `${bldg}${code}`;
      const fixed = code.replace(/O/g, '0').replace(/[ILl]/g, '1');
      return `${bldg}${fixed}`;
    });
    s = s.replace(/\s+[.,;:"']+$/, '');
    return s.trim();
  }

  function normalizeOcrSigla(token) {
    const raw = String(token || '').trim().replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
    // Siglas USM tienen prefijo de 2-5 letras + 2-5 dígitos (ej. CIV222, HMN31425, MAT021).
    // Exigir al menos 2 letras reales en el prefijo para no confundir salas como K101, A011 o F310.
    const m = raw.match(/^([A-Za-z][A-Za-z01|]{1,4}?)(\d{2,5}[A-Za-z]?)$/);
    if (!m) return null;
    const rawPrefix = m[1];
    const realLetters = (rawPrefix.match(/[A-Za-z]/g) || []).length;
    if (realLetters < 2) return null;
    const prefix = rawPrefix.replace(/[1l|]/g, 'I').replace(/0/g, 'O').toUpperCase();
    const numPart = m[2].toUpperCase();
    if (!/^[A-Z]{2,5}$/.test(prefix)) return null;
    return `${prefix}${numPart}`;
  }

  function isCourseSigla(token) {
    return Boolean(normalizeOcrSigla(token));
  }

  function parseBlockFromTextAndTime(leftText) {
    const clean = String(leftText || '').replace(/\s+/g, ' ').trim();

    // 1. Intentar por rango de hora (HH:MM-HH:MM), muy robusto incluso con OCR
    let timeResult = null;
    const timeMatch = clean.match(/(\d{1,2})\s*[:.]\s*(\d{2})\s*[-–—]\s*(\d{1,2})\s*[:.]\s*(\d{2})/);
    if (timeMatch) {
      const sMin = Number(timeMatch[1]) * 60 + Number(timeMatch[2]);
      const eMin = Number(timeMatch[3]) * 60 + Number(timeMatch[4]);
      let bestStart = -1;
      let bestStartDiff = Infinity;
      let bestEnd = -1;
      let bestEndDiff = Infinity;
      for (let i = 0; i < USM_BLOCKS.length; i++) {
        const sd = Math.abs(USM_BLOCKS[i].startMin - sMin);
        if (sd < bestStartDiff) {
          bestStartDiff = sd;
          bestStart = i;
        }
        const ed = Math.abs(USM_BLOCKS[i].endMin - eMin);
        if (ed < bestEndDiff) {
          bestEndDiff = ed;
          bestEnd = i;
        }
      }
      if (bestStart >= 0 && bestStartDiff <= 25 && bestEnd >= bestStart && bestEndDiff <= 25) {
        timeResult = {
          blockId: USM_BLOCKS[bestStart].id,
          span: Math.max(1, bestEnd - bestStart + 1),
        };
      }
    }

    // 2. Intentar por lista de números de bloque (ej. "3-4-5-6", "11-12-13-14", "1-2")
    let numResult = null;
    const withoutTime = clean.replace(/\(?\d{1,2}\s*[:.]\s*\d{2}\s*[-–—]\s*\d{1,2}\s*[:.]\s*\d{2}\)?/g, ' ');
    const blockSeqMatch = withoutTime.match(/\b(\d{1,2}(?:\s*[-–]\s*\d{1,2})+)\b/);
    if (blockSeqMatch) {
      const nums = blockSeqMatch[1]
        .split(/[-–]/)
        .map(n => Number(n.trim()))
        .filter(n => Number.isFinite(n) && n >= 1 && n <= 20);
      const isConsecutive =
        nums.length >= 2 &&
        nums[0] % 2 === 1 &&
        nums[nums.length - 1] % 2 === 0 &&
        nums.every((v, idx) => idx === 0 || v === nums[idx - 1] + 1);
      if (isConsecutive) {
        const first = nums[0];
        const last = nums[nums.length - 1];
        const startPairIdx = Math.floor((first - 1) / 2);
        const endPairIdx = Math.floor((last - 1) / 2);
        if (startPairIdx >= 0 && startPairIdx < USM_BLOCKS.length && endPairIdx >= startPairIdx) {
          numResult = {
            blockId: USM_BLOCKS[startPairIdx].id,
            span: Math.max(1, endPairIdx - startPairIdx + 1),
          };
        }
      }
    }

    // Priorizar secuencia consecutiva de bloques (en SIGA, ej. "3-4-5-6" puede traer solo la hora del último bloque)
    // y usar el rango horario como respaldo cuando OCR no leyó bien los números de bloque.
    return numResult || timeResult;
  }

  function normalizeMatchKey(str) {
    return stripAccents(str)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function detectAuxCourseInfo(course) {
    const rawName = String(course.name || '').trim();
    const norm = stripAccents(rawName).toLowerCase();

    let match = norm.match(/^ayudantia(?:\s+de)?\s*[:\-–—]?\s+(.+)$/);
    if (!match) match = norm.match(/^ayud\.?(?:\s+de)?\s*[:\-–—]?\s+(.+)$/);
    if (match) {
      const baseNameNorm = normalizeMatchKey(match[1]);
      const baseSigla = /^[A-Z]{2,5}\d{2,5}Y$/i.test(course.sigla || '')
        ? course.sigla.slice(0, -1).toUpperCase()
        : '';
      return { auxType: 'Ayudantía', baseNameNorm, baseSigla };
    }

    match = norm.match(/^laboratorio(?:\s+de)?\s*[:\-–—]?\s+(.+)$/);
    if (!match) match = norm.match(/^lab\.?(?:\s+de)?\s*[:\-–—]?\s+(.+)$/);
    if (match) {
      const baseNameNorm = normalizeMatchKey(match[1]);
      const baseSigla = /^[A-Z]{2,5}\d{2,5}L$/i.test(course.sigla || '')
        ? course.sigla.slice(0, -1).toUpperCase()
        : '';
      return { auxType: 'Laboratorio', baseNameNorm, baseSigla };
    }

    return null;
  }

  function normalizeRoomMatchKey(room) {
    return String(room || '')
      .trim()
      .replace(/^sala\s+/i, '')
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  function mergeAdjacentImportedSlots(courses) {
    const blockIdxMap = new Map(USM_BLOCKS.map((b, i) => [b.id, i]));
    for (const course of courses) {
      if (!Array.isArray(course.slots) || course.slots.length < 2) continue;
      const byDay = new Map();
      for (const s of course.slots) {
        const startIdx = blockIdxMap.get(s.blockId);
        if (startIdx == null) continue;
        const day = Number(s.day);
        if (!byDay.has(day)) byDay.set(day, []);
        const span = Math.min(Math.max(1, Number(s.span) || 1), USM_BLOCKS.length - startIdx);
        byDay.get(day).push({
          slot: s,
          startIdx,
          endIdx: startIdx + span,
          typeKey: String(s.type || '').trim().toLowerCase(),
          roomKey: normalizeRoomMatchKey(s.room),
        });
      }

      const merged = [];
      for (const entries of byDay.values()) {
        entries.sort((a, b) => a.startIdx - b.startIdx || a.endIdx - b.endIdx);
        const dayList = [];
        for (const entry of entries) {
          const prev = dayList.find(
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
            prev.slot.blockId = USM_BLOCKS[newStart].id;
            prev.slot.span = newEnd - newStart;
            if (!prev.slot.room && entry.slot.room) prev.slot.room = entry.slot.room;
          } else {
            dayList.push({ ...entry, slot: { ...entry.slot } });
          }
        }
        for (const item of dayList) merged.push(item.slot);
      }
      course.slots = merged;
    }
    return courses;
  }

  function mergeAuxCoursesIntoMain(courses) {
    const mains = [];
    const auxItems = [];

    for (const c of courses) {
      const info = detectAuxCourseInfo(c);
      if (info) {
        auxItems.push({ course: c, info });
      } else {
        mains.push(c);
      }
    }

    const unmatchedAux = [];
    for (const { course: auxCourse, info } of auxItems) {
      const target =
        mains.find(m => info.baseNameNorm && normalizeMatchKey(m.name) === info.baseNameNorm) ||
        mains.find(m => info.baseSigla && String(m.sigla || '').toUpperCase() === info.baseSigla);

      if (target) {
        for (const s of auxCourse.slots) {
          const dup = target.slots.find(
            ex => ex.day === s.day && ex.blockId === s.blockId && ex.span === s.span
          );
          if (dup) {
            dup.type = info.auxType;
            if (!dup.room && s.room) dup.room = s.room;
          } else {
            target.slots.push({ ...s, type: info.auxType });
          }
        }
      } else {
        // Sin ramo principal en el mismo PDF: conservar como ramo con sus bloques tipados
        // y guardar metadatos para intentar fusionar si el usuario agrega sobre un horario existente
        unmatchedAux.push({
          ...auxCourse,
          auxType: info.auxType,
          auxBaseName: info.baseNameNorm,
          slots: auxCourse.slots.map(s => ({ ...s, type: info.auxType })),
        });
      }
    }

    return [...mains, ...unmatchedAux];
  }

  function median(arr, fallback) {
    if (!arr.length) return fallback;
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function groupItemsIntoLines(items, yTol = 8) {
    if (!items.length) return [];
    const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
    const lines = [];
    for (const it of sorted) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(it.y - last.y) <= yTol) {
        last.items.push(it);
        last.y = (last.y * (last.items.length - 1) + it.y) / last.items.length;
      } else {
        lines.push({ y: it.y, items: [it] });
      }
    }
    for (const ln of lines) {
      ln.items.sort((a, b) => a.x - b.x);
      ln.text = ln.items.map(i => i.text).join(' ').replace(/\s+/g, ' ').trim();
    }
    return lines;
  }

  async function extractNativePageItems(pdf) {
    const pages = [];
    let totalChars = 0;

    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const rawSpans = [];

      for (const raw of tc.items) {
        const str = String(raw.str || '');
        if (!str.trim()) continue;
        totalChars += str.trim().length;
        const x = Number(raw.transform[4]) || 0;
        const yBaseline = vp.height - (Number(raw.transform[5]) || 0);
        const w = Math.max(0, Number(raw.width) || 0);
        const h = Math.max(5, Math.abs(Number(raw.height) || Number(raw.transform[3]) || 9));
        rawSpans.push({
          x,
          xEnd: x + w,
          y: yBaseline - h * 0.8,
          yEnd: yBaseline + h * 0.2,
          yBaseline,
          h,
          str,
        });
      }

      // 1) Agrupar spans nativos que comparten la misma línea base
      rawSpans.sort((a, b) => a.yBaseline - b.yBaseline || a.x - b.x);
      const spanLines = [];
      for (const sp of rawSpans) {
        const last = spanLines[spanLines.length - 1];
        const lineTol = last ? Math.max(2, Math.min(last.h, sp.h) * 0.45) : 3;
        if (last && Math.abs(sp.yBaseline - last.yBaseline) <= lineTol) {
          last.spans.push(sp);
        } else {
          spanLines.push({ yBaseline: sp.yBaseline, h: sp.h, spans: [sp] });
        }
      }

      // 2) Fusionar runs pegados (ej. Chrome/Android divide acentos: "Mi"+"é"+"rcoles", "MEC"+"Á"+"NICA", "INGENIER"+"Í"+"A")
      const items = [];
      for (const sl of spanLines) {
        sl.spans.sort((a, b) => a.x - b.x);
        const fused = [];
        for (const sp of sl.spans) {
          const prev = fused[fused.length - 1];
          if (prev) {
            const gap = sp.x - prev.xEnd;
            const minH = Math.min(prev.h, sp.h);
            const touchTol = Math.max(1.4, minH * 0.25);
            const prevEndsSpace = /\s$/.test(prev.str);
            const curStartsSpace = /^\s/.test(sp.str);
            const isSplitAccent =
              /^[ÁÉÍÓÚÜÑáéíóúüñ]$/.test(sp.str.trim()) ||
              /^[ÁÉÍÓÚÜÑáéíóúüñ]$/.test(prev.str.trim());
            const effectiveTol = isSplitAccent ? Math.max(touchTol, minH * 0.55) : touchTol;
            if (!prevEndsSpace && !curStartsSpace && gap <= effectiveTol && gap >= -minH * 0.6) {
              prev.str += sp.str;
              prev.xEnd = Math.max(prev.xEnd, sp.xEnd);
              prev.y = Math.min(prev.y, sp.y);
              prev.yEnd = Math.max(prev.yEnd, sp.yEnd);
              continue;
            }
          }
          fused.push({ ...sp });
        }

        // 3) Dividir en palabras limpias por espacios reales preservando posiciones
        for (const run of fused) {
          const trimmed = run.str.trim();
          if (!trimmed) continue;
          const tokens = trimmed.split(/\s+/).filter(Boolean);
          const runW = Math.max(0, run.xEnd - run.x);
          if (tokens.length === 1) {
            items.push({
              page: p,
              x: run.x,
              xEnd: run.xEnd,
              y: run.y,
              yEnd: run.yEnd,
              pageW: vp.width,
              pageH: vp.height,
              text: tokens[0],
            });
          } else {
            const totalLen = Math.max(1, trimmed.length);
            let offset = 0;
            for (const tok of tokens) {
              const pos = trimmed.indexOf(tok, offset);
              const relStart = Math.max(0, pos) / totalLen;
              const relEnd = (Math.max(0, pos) + tok.length) / totalLen;
              items.push({
                page: p,
                x: run.x + runW * relStart,
                xEnd: run.x + runW * relEnd,
                y: run.y,
                yEnd: run.yEnd,
                pageW: vp.width,
                pageH: vp.height,
                text: tok,
              });
              offset = Math.max(0, pos) + tok.length;
            }
          }
        }
      }

      pages.push({ page: p, width: vp.width, height: vp.height, items });
    }
    return { pages, totalChars };
  }

  async function extractOcrPageItems(pdf, onProgress) {
    if (onProgress) onProgress('Cargando lector de texto (OCR)…');
    const Tesseract = await ensureTesseract();
    const worker = await Tesseract.createWorker('spa');
    const pages = [];

    try {
      for (let p = 1; p <= pdf.numPages; p++) {
        if (onProgress) onProgress(`Reconociendo texto (página ${p} de ${pdf.numPages})…`);
        const page = await pdf.getPage(p);
        const scale = 3.0;
        const vp = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;

        const { data } = await worker.recognize(canvas);
        const items = [];
        for (const w of data.words || []) {
          const text = String(w.text || '').trim();
          if (!text) continue;
          const b = w.bbox || {};
          items.push({
            page: p,
            x: Number(b.x0) || 0,
            xEnd: Number(b.x1) || 0,
            y: Number(b.y0) || 0,
            yEnd: Number(b.y1) || 0,
            pageW: canvas.width,
            pageH: canvas.height,
            text,
          });
        }
        pages.push({ page: p, width: canvas.width, height: canvas.height, items });
      }
    } finally {
      try { await worker.terminate(); } catch {}
    }
    return pages;
  }

  function parseDetalleFromPages(pages) {
    if (!pages.length) return { courses: [], warnings: [], hasSaturday: false, hasSunday: false, needsExtendedBlocks: false };

    // 1. Encontrar inicio de "Detalle de horario" en la página que lo contenga (normalmente página 1)
    let startPage = 1;
    let startYNorm = 0;
    let foundDetalleHeader = false;

    for (const pg of pages) {
      const leftLines = groupItemsIntoLines(
        pg.items.filter(it => it.x < pg.width * 0.35 && it.y > pg.height * 0.08),
        Math.max(2.5, pg.height * 0.0052)
      );
      for (const ln of leftLines) {
        const norm = stripAccents(ln.text).toLowerCase();
        if (/detalle\s+de\s+horario/.test(norm)) {
          startPage = pg.page;
          startYNorm = ln.y / pg.height;
          foundDetalleHeader = true;
          break;
        }
      }
      if (foundDetalleHeader) break;
    }

    // 2. Recopilar elementos válidos del bloque "Detalle de horario" por página
    const activePages = [];
    for (const pg of pages) {
      if (pg.page < startPage) continue;
      const minY = pg.page === startPage && foundDetalleHeader
        ? pg.height * (startYNorm + 0.022)
        : pg.height * 0.042;
      // Permitir texto hasta 0.958 para no cortar encabezados de día al final de la página (ej. "Miércoles")
      const maxYDefault = pg.height * 0.958;

      // Detectar pie legal de SIGA ("La información presentada en SIGA...") o pie de impresión URL
      let stopY = maxYDefault;
      const allLines = groupItemsIntoLines(pg.items, Math.max(2.5, pg.height * 0.0052));
      for (const ln of allLines) {
        if (ln.y <= minY) continue;
        const norm = stripAccents(ln.text).toLowerCase();
        if (
          /informaci\s*o\s*n\s+presentada\s+en\s+siga/.test(norm) ||
          /presentada\s+en\s+siga\s+es\s+referencial/.test(norm) ||
          /documentaci\s*o\s*n\s+oficial\s+es\s+emitida/.test(norm) ||
          /secretar\s*i\s*a\s+de\s+estudios/.test(norm) ||
          /federico\s+santa\s+mar/.test(norm) ||
          (ln.y > pg.height * 0.94 && (/https?:\/\/|siga\.usm\.cl|\b\d+\/\d+\b/.test(norm)))
        ) {
          stopY = Math.min(stopY, ln.y - pg.height * 0.008);
        }
      }

      const items = pg.items.filter(it => it.y >= minY && it.y <= stopY);
      activePages.push({ ...pg, items });
    }

    // 3. Auto-calibrar límites de columnas usando proporciones normalizadas (x / pageW)
    const allItems = activePages.flatMap(pg => pg.items);
    const timeEndNorms = [];
    const siglaStartNorms = [];
    const parStartNorms = [];
    const campusStartNorms = [];
    let parHeaderNorm = null;
    let deptHeaderNorm = null;
    let profHeaderNorm = null;

    for (const it of allItems) {
      const xn = it.x / it.pageW;
      const xen = it.xEnd / it.pageW;
      if (/^\(?\d{1,2}[:.]\d{2}[-–—]\d{1,2}[:.]\d{2}\)?$/.test(it.text) && xn < 0.25) {
        timeEndNorms.push(xen);
      }
      if (isCourseSigla(it.text) && xn >= 0.07 && xn <= 0.30) {
        siglaStartNorms.push(xn);
      }
      if (/^\d{1,3}$/.test(it.text) && xn >= 0.34 && xn <= 0.72) {
        parStartNorms.push(xn);
      }
      const normWord = stripAccents(it.text).toLowerCase();
      if ((normWord === 'santiago' || normWord === 'casa' || normWord === 'vina' || normWord === 'concepcion' || normWord === 'vitacura' || normWord === 'campus/sede') && xn >= 0.60 && xn <= 0.94) {
        campusStartNorms.push(xn);
      }
      if (/^par\.?$/.test(normWord) && xn >= 0.34 && xn <= 0.72) {
        parHeaderNorm = xn;
      }
      if (normWord === 'departamento' && xn >= 0.40 && xn <= 0.78) {
        deptHeaderNorm = xn;
      }
      if (normWord === 'profesor' && xn >= 0.50 && xn <= 0.86) {
        profHeaderNorm = xn;
      }
    }

    const xSigla = median(siglaStartNorms, 0.128);
    // Límite estricto entre columna izquierda (Bloque/Hora) y Asignatura (SIGLA y "sala"): siempre < xSigla
    const xTimeEnd = median(timeEndNorms, xSigla - 0.015);
    const xCourseStart = xTimeEnd < xSigla - 0.004
      ? (xTimeEnd + xSigla) / 2
      : xSigla - 0.008;
    const xParStart = (parStartNorms.length ? median(parStartNorms, 0.408) : (parHeaderNorm ?? 0.408)) - 0.012;
    const xCampusStart = median(campusStartNorms, 0.785) - 0.012;
    // En el encabezado "Profesor" viene centrado en su columna; el nombre del profesor va alineado a la izquierda
    const xProfDefault = Math.max(xParStart + 0.19, xCampusStart - 0.165);
    const xProfStart = profHeaderNorm != null
      ? Math.max(xParStart + 0.16, Math.min(profHeaderNorm - 0.055, xProfDefault))
      : (deptHeaderNorm != null ? Math.max(deptHeaderNorm + 0.11, xProfDefault) : xProfDefault);

    // 4. Extraer entradas secuencialmente conservando el día entre páginas
    let currentDay = null;
    const rawEntries = [];

    for (const pg of activePages) {
      const yTol = Math.max(2.5, pg.height * 0.0052);

      // Filtrar encabezado de tabla ("Bloque | Asignatura | Par. | Departamento | Profesor | Campus/Sede | Jornada")
      const headerCandidates = groupItemsIntoLines(pg.items, yTol);
      let tableHeaderY = -1;
      for (const ln of headerCandidates) {
        const norm = stripAccents(ln.text).toLowerCase();
        if (
          (norm.includes('departamento') && (norm.includes('campus') || norm.includes('asignatura') || norm.includes('profesor'))) ||
          (norm.includes('bloque') && norm.includes('asignatura'))
        ) {
          tableHeaderY = Math.max(tableHeaderY, ln.y + pg.height * 0.01);
        }
      }

      const bodyItems = tableHeaderY > 0
        ? pg.items.filter(it => it.y > tableHeaderY)
        : pg.items;

      // Recolectar eventos verticales: encabezados de día y anclas de asignatura (SIGLA en x ≈ xSigla)
      const events = [];

      for (const it of bodyItems) {
        const xn = it.x / pg.width;
        if (xn < xCourseStart + 0.01) {
          const dayId = parseDayWord(it.text);
          if (dayId) {
            events.push({ kind: 'day', dayId, y: it.y });
            continue;
          }
        }
        if (xn >= xSigla - 0.018 && xn <= xSigla + 0.032) {
          // Ignorar tokens que van justo después de "sala"/"cala" en la misma línea
          const precededBySala = bodyItems.some(
            other =>
              other !== it &&
              Math.abs(other.y - it.y) <= yTol &&
              other.x < it.x &&
              it.x - other.xEnd < pg.width * 0.035 &&
              /^[sc]ala$/i.test(other.text.trim())
          );
          if (precededBySala) continue;
          const normSigla = normalizeOcrSigla(it.text);
          if (normSigla) {
            events.push({ kind: 'course', sigla: normSigla, y: it.y });
          }
        }
      }

      events.sort((a, b) => a.y - b.y);

      // Deduplicar eventos muy cercanos en Y del mismo tipo
      const cleanEvents = [];
      for (const ev of events) {
        const prev = cleanEvents[cleanEvents.length - 1];
        if (prev && prev.kind === ev.kind && Math.abs(prev.y - ev.y) < pg.height * 0.01) {
          continue;
        }
        cleanEvents.push(ev);
      }

      for (let i = 0; i < cleanEvents.length; i++) {
        const ev = cleanEvents[i];
        if (ev.kind === 'day') {
          currentDay = ev.dayId;
          continue;
        }
        if (ev.kind !== 'course') continue;

        const yTop = ev.y - pg.height * 0.008;
        const nextEv = cleanEvents[i + 1];
        const yBottom = nextEv ? nextEv.y - pg.height * 0.005 : pg.height;

        const band = bodyItems.filter(it => it.y >= yTop && it.y <= yBottom);
        const leftItems = band.filter(it => (it.x / pg.width) < xCourseStart);
        const courseItems = band.filter(it => {
          const xn = it.x / pg.width;
          return xn >= xCourseStart && xn < xParStart;
        });
        const profItems = band.filter(it => {
          const xn = it.x / pg.width;
          return xn >= xProfStart && xn < xCampusStart;
        });

        const leftText = groupItemsIntoLines(leftItems, yTol).map(l => l.text).join(' ');
        const parsedBlock = parseBlockFromTextAndTime(leftText);

        // Separar líneas de asignatura y sala
        const courseLines = groupItemsIntoLines(courseItems, yTol);
        const nameLines = [];
        let room = '';
        let passedStatusLine = false;

        for (const ln of courseLines) {
          const t = ln.text.trim();
          if (!t) continue;
          const isSalaLine = /^[—–\-.\s]*[sc]ala\b/i.test(t);
          if (isSalaLine) {
            room = cleanRoomText(t);
          } else if (room || passedStatusLine) {
            // Línea posterior a "(Inscrita)" o continuación de la sala
            room = cleanRoomText(room ? `${room} ${t}` : t);
          } else {
            nameLines.push(t);
            if (/\(\s*(?:pre[\s-]?)?inscrit[ao]s?\s*\)/i.test(t) || /\(\s*ins\.?\s*\)/i.test(t)) {
              passedStatusLine = true;
            }
          }
        }

        const fullCourseText = nameLines.join(' ').replace(/\s+/g, ' ').trim();
        // Quitar "(Inscrita)" / "(Pre-Inscrita)" / "(Ins)"
        const withoutStatus = fullCourseText
          .replace(/\(\s*(?:pre[\s-]?)?inscrit[ao]s?\s*\)/gi, '')
          .replace(/\(\s*ins\.?\s*\)/gi, '')
          .trim();

        // Extraer nombre limpio después de "SIGLA -"
        let courseName = withoutStatus;
        const siglaPrefixRe = new RegExp(`^${ev.sigla}\\s*[-–—:]?\\s*`, 'i');
        courseName = courseName.replace(siglaPrefixRe, '').trim();
        if (courseName === withoutStatus) {
          courseName = courseName.replace(/^[A-Z0-9]{2,6}\s*[-–—]\s*/i, '').trim();
        }
        // Quitar cualquier guion residual al inicio
        courseName = courseName.replace(/^[-–—:\s]+/, '').trim();
        courseName = toSpanishTitleCase(courseName) || ev.sigla;

        const profRaw = groupItemsIntoLines(profItems, yTol).map(l => l.text).join(' ');
        const professor = formatProfessorName(profRaw);

        if (currentDay && parsedBlock) {
          rawEntries.push({
            sigla: ev.sigla,
            name: courseName,
            professor,
            day: currentDay,
            blockId: parsedBlock.blockId,
            span: parsedBlock.span,
            room,
          });
        }
      }
    }

    // 5. Agrupar entradas por sigla en asignaturas con sus bloques
    const bySigla = new Map();
    let hasSaturday = false;
    let hasSunday = false;
    let needsExtendedBlocks = false;

    for (const entry of rawEntries) {
      if (entry.day === 6) hasSaturday = true;
      if (entry.day === 7) {
        hasSunday = true;
        continue; // Mi Horario muestra Lunes–Sábado
      }
      if (entry.blockId === '17-18' || entry.blockId === '19-20') {
        needsExtendedBlocks = true;
      }

      let course = bySigla.get(entry.sigla);
      if (!course) {
        course = {
          sigla: entry.sigla,
          name: entry.name,
          professor: entry.professor || '',
          slots: [],
        };
        bySigla.set(entry.sigla, course);
      } else {
        // Quedarse con el nombre más completo y profesor si faltaba
        if (entry.name.length > course.name.length) course.name = entry.name;
        if (!course.professor && entry.professor) course.professor = entry.professor;
      }

      // Evitar duplicados exactos
      const exists = course.slots.some(
        s => s.day === entry.day && s.blockId === entry.blockId && s.span === entry.span
      );
      if (!exists) {
        course.slots.push({
          day: entry.day,
          blockId: entry.blockId,
          span: entry.span,
          type: 'Cátedra',
          room: entry.room || '',
        });
      }
    }

    const warnings = [];
    if (hasSunday) {
      warnings.push('Se omitieron bloques del domingo porque el tablero muestra hasta el sábado.');
    }

    const mergedCourses = mergeAdjacentImportedSlots(mergeAuxCoursesIntoMain(Array.from(bySigla.values())));

    return {
      courses: mergedCourses,
      warnings,
      hasSaturday,
      hasSunday,
      needsExtendedBlocks,
    };
  }

  async function parseSigaPdfFile(file, onProgress) {
    if (!file) throw new Error('No se seleccionó ningún archivo.');
    if (onProgress) onProgress('Abriendo PDF de SIGA…');

    const pdfjsLib = await ensurePdfJs();
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;

    if (onProgress) onProgress('Leyendo contenido del PDF…');
    const native = await extractNativePageItems(pdf);
    let result = null;
    let usedOcr = false;

    if (native.totalChars >= 40) {
      result = parseDetalleFromPages(native.pages);
    }

    // Si el PDF fue generado con "Microsoft Print to PDF" (texto vectorizado sin capa de texto), usar OCR
    if (!result || !result.courses.length) {
      usedOcr = true;
      const ocrPages = await extractOcrPageItems(pdf, onProgress);
      result = parseDetalleFromPages(ocrPages);
    }

    if (!result || !result.courses.length) {
      throw new Error('No se encontraron asignaturas de SIGA en este PDF. Verifica que sea el documento «Horario Personal / Detalle de horario».');
    }

    return {
      ...result,
      usedOcr,
      totalSlots: result.courses.reduce((acc, c) => acc + c.slots.length, 0),
    };
  }

  window.SigaPdfImporter = {
    parseSigaPdfFile,
    // Expuesto para pruebas automatizadas
    _parseDetalleFromPages: parseDetalleFromPages,
  };
})();
