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

      const alreadySatisfied = groups.some(g => g.every(req => approvedSet.has(req)));
      if (alreadySatisfied) continue;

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

    const dp = new Map();
    const visiting = new Set();

    function calcDp(sigla, parityIdx) {
      const key = `${sigla}:${parityIdx}`;
      if (dp.has(key)) return dp.get(key);
      if (visiting.has(key)) return 1;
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
   * Fase 1: genera una asignación factible con un tope suave `softCap` (y tope duro `hardCap`).
   */
  function runGreedyPass({ courses, bySigla, approvedSet, pinnedMap, effectiveStart, softCap, hardCap, prio }) {
    const placements = {};
    const pinnedBySem = new Map();
    for (const [sigla, rawSem] of Object.entries(pinnedMap || {})) {
      if (approvedSet.has(sigla) || !bySigla.has(sigla)) continue;
      const sem = Math.max(1, Math.floor(Number(rawSem) || 1));
      placements[sigla] = sem;
      if (!pinnedBySem.has(sem)) pinnedBySem.set(sem, []);
      pinnedBySem.get(sem).push(sigla);
    }

    const remainingRegular = new Set();
    const remainingCapstones = new Set();
    for (const c of courses) {
      if (approvedSet.has(c.sigla) || Object.prototype.hasOwnProperty.call(placements, c.sigla)) {
        continue;
      }
      if (isCapstone(c)) remainingCapstones.add(c.sigla);
      else remainingRegular.add(c.sigla);
    }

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

        let picked = eligible.find(c => usedSct + (Number(c.sct) || 0) <= softCap);
        if (!picked && sameSemSet.size === 0) {
          picked = eligible.find(c => usedSct + (Number(c.sct) || 0) <= hardCap) || eligible[0];
        }
        if (!picked) break;

        placements[picked.sigla] = sem;
        sameSemSet.add(picked.sigla);
        usedSct += Number(picked.sct) || 0;
        remainingRegular.delete(picked.sigla);
        if (sem > highestNonCapstoneSem) highestNonCapstoneSem = sem;
      }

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
            const fits = usedSct + (Number(cap.sct) || 0) <= hardCap;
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

    return { placements, lastUsedSem };
  }

  /**
   * Compara dos tuplas de costo lexicográficamente (menor es mejor):
   * [sumSq (varianza), spread (max-min), peak (max), orderPenalty]
   */
  function isCostBetter(a, b) {
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return a[i] < b[i];
    }
    return false;
  }

  function computeBalanceCost(loads, placements, unpinned, bySigla, startSem, endSem) {
    let sumSq = 0;
    let minL = Infinity;
    let maxL = -Infinity;
    for (let s = startSem; s <= endSem; s++) {
      const v = loads[s] || 0;
      sumSq += v * v;
      if (v < minL) minL = v;
      if (v > maxL) maxL = v;
    }
    let orderPen = 0;
    for (const sigla of unpinned) {
      const c = bySigla.get(sigla);
      if (c) orderPen += Math.abs(placements[sigla] - c.semester);
    }
    return [sumSq, maxL - minL, maxL, orderPen];
  }

  /**
   * Verifica que el subconjunto `checkSiglas` cumpla paridad, rango, regla CIVOE >= 7,
   * prerrequisitos y correquisitos (respetando overrides manuales ya existentes en `preBrokenPinned`).
   */
  function isSubsetValid(placements, checkSiglas, bySigla, approvedSet, pinnedSet, preBrokenPinned, startSem, endSem) {
    for (const sigla of checkSiglas) {
      const c = bySigla.get(sigla);
      if (!c) continue;
      const sem = placements[sigla];
      const isPinned = pinnedSet.has(sigla);

      if (!isPinned) {
        if (sem == null || sem < startSem || sem > endSem) return false;
        if (!isParityCompatible(c, sem)) return false;
        if (isCivoe(c) && sem < 7) return false;
      } else if (preBrokenPinned.has(sigla)) {
        continue;
      }

      const groups = c.prereqGroups || [];
      if (groups.length) {
        let ok = false;
        for (const group of groups) {
          if (group.every(req => approvedSet.has(req) || (placements[req] != null && placements[req] < sem))) {
            ok = true;
            break;
          }
        }
        if (!ok) return false;
      }

      for (const co of c.coreqs || []) {
        if (!approvedSet.has(co) && !(placements[co] != null && placements[co] <= sem)) {
          return false;
        }
      }
    }
    return true;
  }

  /**
   * Fase 2: dentro de la duración mínima fija [startSem .. endSem], homogeneiza la carga
   * de créditos mediante movimientos individuales, intercambios de pares y desplazamientos de cadenas.
   */
  function refineCreditBalance({ initialPlacements, courses, bySigla, revDeps, approvedSet, pinnedSet, startSem, endSem, hardCap }) {
    const p = { ...initialPlacements };
    const unpinned = Object.keys(p).filter(s => !pinnedSet.has(s) && p[s] >= startSem);
    if (!unpinned.length || endSem <= startSem) return p;

    // Detectar ramos fijados que el usuario ya dejó deliberadamente sin prerrequisito
    const preBrokenPinned = new Set();
    for (const sigla of pinnedSet) {
      if (p[sigla] == null) continue;
      if (!isSubsetValid(p, [sigla], bySigla, approvedSet, pinnedSet, new Set(), startSem, endSem)) {
        preBrokenPinned.add(sigla);
      }
    }

    const loads = {};
    for (let s = startSem; s <= endSem; s++) loads[s] = 0;
    for (const [sigla, sem] of Object.entries(p)) {
      if (sem >= startSem && sem <= endSem) {
        const c = bySigla.get(sigla);
        if (c) loads[sem] += Number(c.sct) || 0;
      }
    }

    const totalSems = endSem - startSem + 1;
    let totalSct = 0;
    for (let s = startSem; s <= endSem; s++) totalSct += loads[s];
    const avgLoad = totalSct / Math.max(1, totalSems);

    for (let iter = 0; iter < 120; iter++) {
      let bestCost = computeBalanceCost(loads, p, unpinned, bySigla, startSem, endSem);

      // 1) Movimiento de 1 asignatura hacia otro semestre válido dentro de [startSem .. endSem]
      let bestMove = null;
      for (const sigla of unpinned) {
        const c = bySigla.get(sigla);
        if (!c || isCapstone(c)) continue;
        const oldSem = p[sigla];
        const sct = Number(c.sct) || 0;

        const affected = [sigla];
        for (const dep of revDeps.get(sigla) || []) {
          if (p[dep] != null) affected.push(dep);
        }

        for (let newSem = startSem; newSem <= endSem; newSem++) {
          if (newSem === oldSem) continue;
          if (!isParityCompatible(c, newSem)) continue;
          if (isCivoe(c) && newSem < 7) continue;
          if (loads[newSem] + sct > hardCap) continue;

          p[sigla] = newSem;
          if (isSubsetValid(p, affected, bySigla, approvedSet, pinnedSet, preBrokenPinned, startSem, endSem)) {
            loads[oldSem] -= sct;
            loads[newSem] += sct;
            const nc = computeBalanceCost(loads, p, unpinned, bySigla, startSem, endSem);
            if (isCostBetter(nc, bestCost)) {
              bestCost = nc;
              bestMove = { sigla, oldSem, newSem, sct };
            }
            loads[oldSem] += sct;
            loads[newSem] -= sct;
          }
          p[sigla] = oldSem;
        }
      }

      if (bestMove) {
        p[bestMove.sigla] = bestMove.newSem;
        loads[bestMove.oldSem] -= bestMove.sct;
        loads[bestMove.newSem] += bestMove.sct;
        continue;
      }

      // 2) Intercambio de 2 asignaturas de distinto peso entre semestres
      let bestSwap = null;
      for (let i = 0; i < unpinned.length; i++) {
        const a = unpinned[i];
        const ca = bySigla.get(a);
        if (!ca || isCapstone(ca)) continue;
        const sa = p[a];
        const sctA = Number(ca.sct) || 0;

        for (let j = i + 1; j < unpinned.length; j++) {
          const b = unpinned[j];
          const cb = bySigla.get(b);
          if (!cb || isCapstone(cb)) continue;
          const sb = p[b];
          const sctB = Number(cb.sct) || 0;
          if (sa === sb || sctA === sctB) continue;
          if (!isParityCompatible(ca, sb) || !isParityCompatible(cb, sa)) continue;
          if ((isCivoe(ca) && sb < 7) || (isCivoe(cb) && sa < 7)) continue;

          const newLoadA = loads[sa] - sctA + sctB;
          const newLoadB = loads[sb] - sctB + sctA;
          if (newLoadA > hardCap && newLoadA > loads[sa]) continue;
          if (newLoadB > hardCap && newLoadB > loads[sb]) continue;

          p[a] = sb;
          p[b] = sa;
          const affSet = new Set([a, b]);
          for (const dep of revDeps.get(a) || []) if (p[dep] != null) affSet.add(dep);
          for (const dep of revDeps.get(b) || []) if (p[dep] != null) affSet.add(dep);

          if (isSubsetValid(p, affSet, bySigla, approvedSet, pinnedSet, preBrokenPinned, startSem, endSem)) {
            loads[sa] = newLoadA;
            loads[sb] = newLoadB;
            const nc = computeBalanceCost(loads, p, unpinned, bySigla, startSem, endSem);
            if (isCostBetter(nc, bestCost)) {
              bestCost = nc;
              bestSwap = { a, b, sa, sb, sctA, sctB };
            }
            loads[sa] += sctA - sctB;
            loads[sb] += sctB - sctA;
          }
          p[a] = sa;
          p[b] = sb;
        }
      }

      if (bestSwap) {
        p[bestSwap.a] = bestSwap.sb;
        p[bestSwap.b] = bestSwap.sa;
        loads[bestSwap.sa] += bestSwap.sctB - bestSwap.sctA;
        loads[bestSwap.sb] += bestSwap.sctA - bestSwap.sctB;
        continue;
      }

      // 3) Desplazamiento de cadena hacia la derecha (ej. HXW003 -> HXW004 o DEW100 -> DEW101 -> DEW 0)
      let bestChain = null;
      for (const sigla of unpinned) {
        const c = bySigla.get(sigla);
        if (!c || isCapstone(c)) continue;
        const oldSem = p[sigla];
        if (loads[oldSem] <= avgLoad) continue;

        for (const delta of [1, 2]) {
          const chain = new Map();
          const queue = [[sigla, oldSem + delta]];
          let okChain = true;

          while (queue.length) {
            const [cur, rawTgt] = queue.shift();
            const curCourse = bySigla.get(cur);
            if (!curCourse || pinnedSet.has(cur) || isCapstone(curCourse)) {
              okChain = false;
              break;
            }
            let tgt = rawTgt;
            while (tgt <= endSem && !isParityCompatible(curCourse, tgt)) tgt++;
            if (tgt > endSem || (isCivoe(curCourse) && tgt < 7)) {
              okChain = false;
              break;
            }
            if (chain.has(cur) && chain.get(cur) >= tgt) continue;
            chain.set(cur, tgt);

            for (const dep of revDeps.get(cur) || []) {
              if (p[dep] == null) continue;
              const depCourse = bySigla.get(dep);
              const depSem = chain.has(dep) ? chain.get(dep) : p[dep];
              const isCoreq = Boolean(depCourse && (depCourse.coreqs || []).includes(cur));
              const need = isCoreq ? tgt : tgt + 1;
              if (depSem < need) {
                queue.push([dep, need]);
              }
            }
          }

          if (!okChain || chain.size <= 1) continue;

          const oldVals = new Map();
          const oldLoads = { ...loads };
          for (const [k, v] of chain.entries()) {
            const sct = Number(bySigla.get(k).sct) || 0;
            oldVals.set(k, p[k]);
            loads[p[k]] -= sct;
            p[k] = v;
            loads[v] += sct;
          }

          let capOk = true;
          for (let s = startSem; s <= endSem; s++) {
            if (loads[s] > hardCap && loads[s] > oldLoads[s]) {
              capOk = false;
              break;
            }
          }

          if (capOk) {
            const affSet = new Set(chain.keys());
            for (const k of chain.keys()) {
              for (const dep of revDeps.get(k) || []) {
                if (p[dep] != null) affSet.add(dep);
              }
            }
            if (isSubsetValid(p, affSet, bySigla, approvedSet, pinnedSet, preBrokenPinned, startSem, endSem)) {
              const nc = computeBalanceCost(loads, p, unpinned, bySigla, startSem, endSem);
              if (isCostBetter(nc, bestCost)) {
                bestCost = nc;
                bestChain = new Map(chain);
              }
            }
          }

          for (const [k, v] of oldVals.entries()) p[k] = v;
          for (let s = startSem; s <= endSem; s++) loads[s] = oldLoads[s];
        }
      }

      if (bestChain) {
        for (const [k, v] of bestChain.entries()) {
          const sct = Number(bySigla.get(k).sct) || 0;
          loads[p[k]] -= sct;
          p[k] = v;
          loads[v] += sct;
        }
        continue;
      }

      break;
    }

    return p;
  }

  /**
   * Optimiza la distribución de todos los ramos pendientes no fijados desde startSemester hacia adelante:
   * 1) Encuentra la menor duración posible de carrera (T*).
   * 2) Entre las soluciones con duración T*, elige la de carga de créditos más homogénea.
   */
  function optimizePlan({ courses, approvedSiglas, pinnedMap, startSemester, maxSct, baseSemesters = 12 }) {
    const limit = Math.max(10, Math.floor(Number(maxSct) || 35));
    const approvedSet = new Set(approvedSiglas || []);
    const bySigla = new Map(courses.map(c => [c.sigla, c]));
    const effectiveStart = Math.max(1, Math.floor(Number(startSemester) || 1));

    const cleanPinned = {};
    for (const [sigla, rawSem] of Object.entries(pinnedMap || {})) {
      if (!approvedSet.has(sigla) && bySigla.has(sigla)) {
        cleanPinned[sigla] = Math.max(1, Math.floor(Number(rawSem) || 1));
      }
    }
    const pinnedSet = new Set(Object.keys(cleanPinned));
    const prio = buildPriorityTables(courses, approvedSet);

    // Fase 1: encontrar la duración mínima T*
    const baseRun = runGreedyPass({
      courses,
      bySigla,
      approvedSet,
      pinnedMap: cleanPinned,
      effectiveStart,
      softCap: limit,
      hardCap: limit,
      prio,
    });
    let minEndSem = baseRun.lastUsedSem;

    // Construir mapa inverso de dependientes (prereqs + coreqs) para Fase 2
    const revDeps = new Map();
    for (const c of courses) revDeps.set(c.sigla, new Set());
    for (const c of courses) {
      for (const g of c.prereqGroups || []) {
        for (const req of g) {
          if (revDeps.has(req)) revDeps.get(req).add(c.sigla);
        }
      }
      for (const co of c.coreqs || []) {
        if (revDeps.has(co)) revDeps.get(co).add(c.sigla);
      }
    }

    // Generar candidatos iniciales que logren la menor duración posible T*
    let candidates = [baseRun.placements];
    let totalPlannedSct = 0;
    for (const [sigla, sem] of Object.entries(baseRun.placements)) {
      if (sem >= effectiveStart) {
        const c = bySigla.get(sigla);
        if (c) totalPlannedSct += Number(c.sct) || 0;
      }
    }
    const numSems = Math.max(1, minEndSem - effectiveStart + 1);
    const targetAvg = Math.ceil(totalPlannedSct / numSems);
    let softHits = 0;
    for (let softCap = targetAvg; softCap < limit && softHits < 3; softCap++) {
      const cand = runGreedyPass({
        courses,
        bySigla,
        approvedSet,
        pinnedMap: cleanPinned,
        effectiveStart,
        softCap,
        hardCap: limit,
        prio,
      });
      if (cand.lastUsedSem < minEndSem) {
        minEndSem = cand.lastUsedSem;
        candidates = [cand.placements];
        softHits = 1;
      } else if (cand.lastUsedSem === minEndSem) {
        candidates.push(cand.placements);
        softHits++;
      }
    }

    // Fase 2: homogeneizar créditos sobre cada candidato y elegir el más equilibrado
    let bestPlacements = baseRun.placements;
    let bestScore = null;

    for (const candPlacements of candidates) {
      const refined = refineCreditBalance({
        initialPlacements: candPlacements,
        courses,
        bySigla,
        revDeps,
        approvedSet,
        pinnedSet,
        startSem: effectiveStart,
        endSem: minEndSem,
        hardCap: limit,
      });

      const unpinned = Object.keys(refined).filter(s => !pinnedSet.has(s) && refined[s] >= effectiveStart);
      const loads = {};
      for (let s = effectiveStart; s <= minEndSem; s++) loads[s] = 0;
      for (const [sigla, sem] of Object.entries(refined)) {
        if (sem >= effectiveStart && sem <= minEndSem) {
          const c = bySigla.get(sigla);
          if (c) loads[sem] += Number(c.sct) || 0;
        }
      }
      const sc = computeBalanceCost(loads, refined, unpinned, bySigla, effectiveStart, minEndSem);
      if (!bestScore || isCostBetter(sc, bestScore)) {
        bestScore = sc;
        bestPlacements = refined;
      }
    }

    let lastUsedSem = effectiveStart;
    for (const sem of Object.values(bestPlacements)) {
      if (sem > lastUsedSem) lastUsedSem = sem;
    }
    const highestSem = Math.max(baseSemesters, lastUsedSem);

    const evaluation = evaluatePlanWarnings({
      courses,
      approvedSiglas: Array.from(approvedSet),
      placements: bestPlacements,
      maxSct: limit,
    });

    return {
      placements: bestPlacements,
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
