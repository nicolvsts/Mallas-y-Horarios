(() => {
  'use strict';

  const ROMAN_PAIRS = [
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];

  function toRoman(num) {
    let n = Math.max(1, Math.floor(Number(num) || 1));
    let out = '';
    for (const [val, sym] of ROMAN_PAIRS) {
      while (n >= val) {
        out += sym;
        n -= val;
      }
    }
    return out;
  }

  function getSemesterParity(semNum) {
    return Number(semNum) % 2 === 1 ? 'Impar' : 'Par';
  }

  function isParityCompatible(course, semNum) {
    const d = course && course.dictado;
    if (d === 'Impar') return Number(semNum) % 2 === 1;
    if (d === 'Par') return Number(semNum) % 2 === 0;
    return true; // 'Ambos', 'Según oferta', 'No especificado'
  }

  function isCivoe(course) {
    return Boolean(course && /^CIVOE/i.test(course.sigla));
  }

  function isCapstone(course) {
    return Boolean(course && /^CIVOP/i.test(course.sigla));
  }

  function isAnnualOnly(course) {
    return Boolean(course && (course.dictado === 'Impar' || course.dictado === 'Par'));
  }

  /**
   * Evalúa si se cumplen los prerrequisitos (OR de grupos AND) y correquisitos.
   */
  function getUnmetPrereqs(course, completedBeforeSet, sameSemSet) {
    const groups = course.prereqGroups || [];
    let prereqMet = groups.length === 0;
    let bestMissing = [];

    if (!prereqMet) {
      for (const group of groups) {
        const missing = group.filter(sigla => !completedBeforeSet.has(sigla));
        if (missing.length === 0) {
          prereqMet = true;
          bestMissing = [];
          break;
        }
        if (!bestMissing.length || missing.length < bestMissing.length) {
          bestMissing = missing;
        }
      }
    }

    const coreqs = course.coreqs || [];
    const missingCoreqs = coreqs.filter(
      sigla => !completedBeforeSet.has(sigla) && !(sameSemSet && sameSemSet.has(sigla))
    );

    return {
      met: prereqMet && missingCoreqs.length === 0,
      missingPrereqs: prereqMet ? [] : bestMissing,
      missingCoreqs,
    };
  }

  /**
   * Evalúa alertas suaves (sin bloquear) y avisos informativos sobre una malla personalizada.
   */
  function evaluatePlanWarnings({ courses, approvedSiglas, placements, maxSct }) {
    const limit = Math.max(1, Number(maxSct) || 35);
    const approvedSet = new Set(approvedSiglas || []);
    const bySigla = new Map(courses.map(c => [c.sigla, c]));

    const courseWarnings = {};
    const semesterStats = {};
    const bySemester = new Map();

    for (const [sigla, rawSem] of Object.entries(placements || {})) {
      if (approvedSet.has(sigla) || !bySigla.has(sigla)) continue;
      const sem = Math.max(1, Math.floor(Number(rawSem) || 1));
      if (!bySemester.has(sem)) bySemester.set(sem, []);
      bySemester.get(sem).push(sigla);
    }

    const sortedSems = Array.from(bySemester.keys()).sort((a, b) => a - b);
    const completedBefore = new Set(approvedSet);
    let totalCourseAlerts = 0;

    for (const sem of sortedSems) {
      const siglasInSem = bySemester.get(sem);
      const sameSemSet = new Set(siglasInSem);
      let sct = 0;

      for (const sigla of siglasInSem) {
        const course = bySigla.get(sigla);
        if (!course) continue;
        sct += Number(course.sct) || 0;

        const warns = [];
        const reqCheck = getUnmetPrereqs(course, completedBefore, sameSemSet);
        if (!reqCheck.met) {
          const parts = [];
          if (reqCheck.missingPrereqs.length) {
            parts.push(`Falta prerrequisito: ${reqCheck.missingPrereqs.join(' + ')}`);
          }
          if (reqCheck.missingCoreqs.length) {
            parts.push(`Falta correquisito: ${reqCheck.missingCoreqs.join(' + ')}`);
          }
          warns.push({ kind: 'prereq', text: parts.join(' · ') });
        }

        if (!isParityCompatible(course, sem)) {
          warns.push({
            kind: 'parity',
            text: `Se dicta en semestre ${course.dictado} (esta columna es ${getSemesterParity(sem)})`,
          });
        }

        if (warns.length) {
          courseWarnings[sigla] = warns;
          totalCourseAlerts += warns.length;
        }
      }

      const overLimit = sct > limit;
      semesterStats[sem] = {
        sct,
        count: siglasInSem.length,
        overLimit,
        diff: overLimit ? sct - limit : 0,
      };

      for (const sigla of siglasInSem) completedBefore.add(sigla);
    }

    const semesterWarnings = [];
    for (const sem of sortedSems) {
      const st = semesterStats[sem];
      if (st && st.overLimit) {
        semesterWarnings.push({
          sem,
          text: `Semestre ${toRoman(sem)}: ${st.sct} / ${limit} SCT (+${st.diff} SCT sobre el máximo)`,
        });
      }
    }

    // Avisos informativos (CIVOE y asignaturas con paridad No especificado)
    const notices = [];
    const pendingCourses = courses.filter(c => !approvedSet.has(c.sigla));
    const hasCivoe = pendingCourses.some(c => isCivoe(c));
    if (hasCivoe) {
      notices.push({
        type: 'civoe',
        title: 'Optativos de Especialidad (CIVOE)',
        message:
          'Si bien CIVOE1 y CIVOE2 no tienen prerrequisitos formales, se sugiere consultar en el departamento la oferta de optativos vigente y su elegibilidad. El optimizador los distribuye desde el Semestre VII en adelante.',
      });
    }

    const unspecifiedCourses = pendingCourses.filter(c => c.dictado === 'No especificado');
    if (unspecifiedCourses.length) {
      const list = unspecifiedCourses.map(c => `${c.sigla} (${c.name})`).join(', ');
      notices.push({
        type: 'unspecified',
        title: 'Paridad no especificada',
        message: `La paridad de las siguientes asignaturas no estaba especificada: ${list}. Se asumió semestral. Revisar en SIGA o consultar en el departamento a cargo.`,
      });
    }

    return {
      courseWarnings,
      semesterStats,
      semesterWarnings,
      notices,
      totalWarnings: totalCourseAlerts + semesterWarnings.length,
    };
  }

  /**
   * Calcula la distancia crítica consciente de paridad (Impar/Par) y el número
   * de descendientes pendientes para priorizar cuellos de botella.
   */
  function buildPriorityTables(courses, approvedSet) {
    const pendingSet = new Set(courses.filter(c => !approvedSet.has(c.sigla)).map(c => c.sigla));
    const bySigla = new Map(courses.map(c => [c.sigla, c]));

    const children = new Map();
    for (const s of pendingSet) children.set(s, new Set());

    for (const c of courses) {
      if (!pendingSet.has(c.sigla)) continue;
      const groups = c.prereqGroups || [];
      if (!groups.length) continue;

      // Si algún grupo OR ya está satisfecho por los aprobados, no bloquea ningún ramo pendiente
      const alreadySatisfied = groups.some(g => g.every(req => approvedSet.has(req)));
      if (alreadySatisfied) continue;

      // Tomar el grupo con menos requisitos pendientes para modelar la ruta más corta
      let bestGroup = null;
      let bestMissingCount = Infinity;
      for (const g of groups) {
        const missing = g.filter(req => !approvedSet.has(req));
        if (missing.length < bestMissingCount) {
          bestMissingCount = missing.length;
          bestGroup = missing;
        }
      }
      if (bestGroup) {
        for (const req of bestGroup) {
          if (children.has(req)) children.get(req).add(c.sigla);
        }
      }
    }

    // Memoización de dp[sigla][parityIdx] donde parityIdx: 1 = Impar, 0 = Par
    const dp = new Map();
    const visiting = new Set();

    function calcDp(sigla, parityIdx) {
      const key = `${sigla}:${parityIdx}`;
      if (dp.has(key)) return dp.get(key);
      if (visiting.has(key)) return 1; // guardia anti-ciclo
      visiting.add(key);

      let best = 1;
      const kids = children.get(sigla);
      if (kids && kids.size) {
        for (const kidSigla of kids) {
          const kid = bySigla.get(kidSigla);
          if (!kid) continue;
          const nextParity = 1 - parityIdx;
          const canNext =
            kid.dictado === 'Impar'
              ? nextParity === 1
              : kid.dictado === 'Par'
                ? nextParity === 0
                : true;
          const step = canNext ? 1 : 2;
          const targetParity = canNext ? nextParity : parityIdx;
          const cand = step + calcDp(kidSigla, targetParity);
          if (cand > best) best = cand;
        }
      }

      visiting.delete(key);
      dp.set(key, best);
      return best;
    }

    const descCount = new Map();
    for (const s of pendingSet) {
      calcDp(s, 1);
      calcDp(s, 0);

      const seen = new Set();
      const stack = Array.from(children.get(s) || []);
      while (stack.length) {
        const cur = stack.pop();
        if (seen.has(cur)) continue;
        seen.add(cur);
        for (const nxt of children.get(cur) || []) {
          if (!seen.has(nxt)) stack.push(nxt);
        }
      }
      descCount.set(s, seen.size);
    }

    return {
      getCrit(sigla, semNum) {
        return dp.get(`${sigla}:${Number(semNum) % 2}`) || 1;
      },
      getDesc(sigla) {
        return descCount.get(sigla) || 0;
      },
    };
  }

  /**
   * Optimiza la distribución de todos los ramos pendientes no fijados desde startSemester hacia adelante.
   */
  function optimizePlan({ courses, approvedSiglas, pinnedMap, startSemester, maxSct, baseSemesters = 12 }) {
    const limit = Math.max(10, Math.floor(Number(maxSct) || 35));
    const approvedSet = new Set(approvedSiglas || []);
    const bySigla = new Map(courses.map(c => [c.sigla, c]));

    const placements = {};
    const pinnedBySem = new Map();
    for (const [sigla, rawSem] of Object.entries(pinnedMap || {})) {
      if (approvedSet.has(sigla) || !bySigla.has(sigla)) continue;
      const sem = Math.max(1, Math.floor(Number(rawSem) || 1));
      placements[sigla] = sem;
      if (!pinnedBySem.has(sem)) pinnedBySem.set(sem, []);
      pinnedBySem.get(sem).push(sigla);
    }

    const effectiveStart = Math.max(1, Math.floor(Number(startSemester) || 1));
    const remainingRegular = new Set();
    const remainingCapstones = new Set();

    for (const c of courses) {
      if (approvedSet.has(c.sigla) || Object.prototype.hasOwnProperty.call(placements, c.sigla)) {
        continue;
      }
      if (isCapstone(c)) remainingCapstones.add(c.sigla);
      else remainingRegular.add(c.sigla);
    }

    const prio = buildPriorityTables(courses, approvedSet);

    // Completados antes de effectiveStart: aprobados + cualquier ramo fijado en semestres < effectiveStart
    const completed = new Set(approvedSet);
    for (const [sigla, sem] of Object.entries(placements)) {
      if (sem < effectiveStart) completed.add(sigla);
    }

    const maxSemHorizon = effectiveStart + 28;
    let highestNonCapstoneSem = effectiveStart;
    for (const [sigla, sem] of Object.entries(placements)) {
      const c = bySigla.get(sigla);
      if (c && !isCapstone(c) && sem > highestNonCapstoneSem) {
        highestNonCapstoneSem = sem;
      }
    }

    for (let sem = effectiveStart; sem <= maxSemHorizon; sem++) {
      if (remainingRegular.size === 0 && remainingCapstones.size === 0) break;

      const pinnedHere = pinnedBySem.get(sem) || [];
      const sameSemSet = new Set(pinnedHere);
      let usedSct = 0;
      for (const s of pinnedHere) {
        const c = bySigla.get(s);
        if (c) usedSct += Number(c.sct) || 0;
      }

      // Ciclo interno para capturar correquisitos liberados en el mismo semestre (ej. MAT021 -> FIS110)
      while (remainingRegular.size > 0) {
        const eligible = [];
        for (const sigla of remainingRegular) {
          const c = bySigla.get(sigla);
          if (!c) continue;
          if (!isParityCompatible(c, sem)) continue;
          if (isCivoe(c) && sem < 7) continue;
          const req = getUnmetPrereqs(c, completed, sameSemSet);
          if (!req.met) continue;
          eligible.push(c);
        }

        if (!eligible.length) break;

        eligible.sort((a, b) => {
          const critDiff = prio.getCrit(b.sigla, sem) - prio.getCrit(a.sigla, sem);
          if (critDiff !== 0) return critDiff;

          const descDiff = prio.getDesc(b.sigla) - prio.getDesc(a.sigla);
          if (descDiff !== 0) return descDiff;

          const annualDiff = (isAnnualOnly(b) ? 1 : 0) - (isAnnualOnly(a) ? 1 : 0);
          if (annualDiff !== 0) return annualDiff;

          if (a.semester !== b.semester) return a.semester - b.semester;
          if (b.sct !== a.sct) return b.sct - a.sct;
          return a.num - b.num;
        });

        let picked = eligible.find(c => usedSct + (Number(c.sct) || 0) <= limit);

        // Válvula de seguridad: si un ramo individual supera el tope (ej. CIV398 = 22 SCT con tope < 22)
        // y el semestre aún está vacío, ubicarlo para evitar estancamiento infinito.
        if (!picked && sameSemSet.size === 0) {
          picked = eligible[0];
        }

        if (!picked) break;

        placements[picked.sigla] = sem;
        sameSemSet.add(picked.sigla);
        usedSct += Number(picked.sct) || 0;
        remainingRegular.delete(picked.sigla);
        if (sem > highestNonCapstoneSem) highestNonCapstoneSem = sem;
      }

      // Manejo de ramos capstone (CIVOP1): ubicar junto a CIV398 o al final de la malla
      if (remainingCapstones.size > 0) {
        const civ398Here = sameSemSet.has('CIV398');
        const readyForEnd = remainingRegular.size === 0 && sem >= highestNonCapstoneSem;
        if (civ398Here || readyForEnd) {
          for (const capSigla of Array.from(remainingCapstones)) {
            const cap = bySigla.get(capSigla);
            if (!cap) continue;
            if (!isParityCompatible(cap, sem)) continue;
            const req = getUnmetPrereqs(cap, completed, sameSemSet);
            if (!req.met) continue;
            const fits = usedSct + (Number(cap.sct) || 0) <= limit;
            if (fits || (readyForEnd && sameSemSet.size === 0)) {
              placements[cap.sigla] = sem;
              sameSemSet.add(cap.sigla);
              usedSct += Number(cap.sct) || 0;
              remainingCapstones.delete(cap.sigla);
            }
          }
        }
      }

      for (const s of sameSemSet) completed.add(s);
    }

    // Seguridad extrema: si quedara algún ramo imposible por datos inconsistentes, colocarlo al final
    let lastUsedSem = effectiveStart;
    for (const sem of Object.values(placements)) {
      if (sem > lastUsedSem) lastUsedSem = sem;
    }
    const leftovers = [...remainingRegular, ...remainingCapstones];
    if (leftovers.length) {
      const fallbackSem = lastUsedSem + 1;
      for (const sigla of leftovers) {
        placements[sigla] = fallbackSem;
      }
      lastUsedSem = fallbackSem;
    }
    const highestSem = Math.max(baseSemesters, lastUsedSem);

    const evaluation = evaluatePlanWarnings({
      courses,
      approvedSiglas: Array.from(approvedSet),
      placements,
      maxSct: limit,
    });

    return {
      placements,
      totalSemesters: highestSem,
      lastUsedSemester: lastUsedSem,
      evaluation,
    };
  }

  window.MallaOptimizer = {
    toRoman,
    getSemesterParity,
    isParityCompatible,
    isCivoe,
    isCapstone,
    getUnmetPrereqs,
    evaluatePlanWarnings,
    optimizePlan,
  };
})();
