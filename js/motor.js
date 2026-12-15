/*
 * motor.js — Cálculo de sustituciones. Código puro: sin DOM ni almacenamiento.
 * Funciona en el navegador (window.Motor) y en Node (require('./js/motor.js')).
 */
(function (root, factory) {
  const M = factory();
  if (typeof module === 'object' && module.exports) module.exports = M;
  else root.Motor = M;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DIAS = ['L', 'M', 'X', 'J', 'V'];
  const NOMBRE_DIA = { L: 'Lunes', M: 'Martes', X: 'Miércoles', J: 'Jueves', V: 'Viernes' };

  // Niveles de candidatos. ULT (último recurso) siempre va al final.
  const NIVELES = {
    LIB: { corto: 'lib', nombre: 'Liberados por excursión' },
    PERM1: { corto: 'PERM1', nombre: 'Guardia PERM1' },
    PERM2: { corto: 'PERM2', nombre: 'Guardia PERM2' },
    CO: { corto: 'co', nombre: 'Complementaria' },
    PERM3: { corto: 'PERM3', nombre: 'PERM3' },
    DI: { corto: 'DI', nombre: 'Dirección' },
    ULT: { corto: 'últ.', nombre: 'Último recurso' },
    R1: { corto: 'en centro', nombre: 'Están en el centro a 3ª/4ª' },
    R2: { corto: 'resto', nombre: 'Resto de presentes' },
  };
  const ORDEN_POR_DEFECTO = ['PERM1', 'LIB', 'PERM2', 'CO', 'PERM3', 'DI'];
  const AJUSTES_POR_DEFECTO = { orden: ORDEN_POR_DEFECTO.slice(), contador: false, liberadosPrimero: true };

  const TIPO_TEXTO = {
    clase: 'Clase', guardia: 'Guardia', complementaria: 'Complementaria', direccion: 'Dirección', secretaria: 'Secretaría',
    orientacion: 'Orientación', pastoral: 'Pastoral', calidad: 'Calidad', equipo_directivo: 'Equipo directivo', jefatura: 'Jefatura',
  };

  // ---------- utilidades de fecha ----------
  function parseFecha(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
  function isoFecha(dt) {
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  }
  function diaDeFecha(iso) { const g = parseFecha(iso).getDay(); return g >= 1 && g <= 5 ? DIAS[g - 1] : null; }
  function sumarDias(iso, n) { const d = parseFecha(iso); d.setDate(d.getDate() + n); return isoFecha(d); }
  /** Siguiente día lectivo (lunes a viernes) en la dirección dada; dir=0 → el propio si es laborable, si no el siguiente. */
  function diaLaborable(iso, dir) {
    let d = dir ? sumarDias(iso, dir) : iso;
    while (!diaDeFecha(d)) d = sumarDias(d, dir || 1);
    return d;
  }
  function aMinutos(hhmm) { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; }

  // ---------- preparación de datos ----------
  const SESIONES_POR_DEFECTO = [
    ['08:15', '09:15'], ['09:15', '10:15'], ['10:15', '11:15'], ['11:15', '11:45', true], ['11:45', '12:45'], ['12:45', '13:45'], ['13:45', '14:45'],
  ];

  /** Acepta varios formatos de "sesiones" y devuelve [{id:'1'..'6'|'R', n, inicio, fin, recreo}] en orden. */
  function normalizarSesiones(raw) {
    let entradas = [];
    if (Array.isArray(raw)) entradas = raw.map(e => [typeof e === 'string' ? e : JSON.stringify(e), e]);
    else if (raw && typeof raw === 'object') entradas = Object.entries(raw).map(([k, v]) => [k + ' ' + (typeof v === 'string' ? v : JSON.stringify(v)), v]);
    let lista = entradas.map(([txt, e]) => {
      const horas = (txt.match(/\d{1,2}[:.h]\d{2}/g) || []).map(h => h.replace(/[.h]/, ':').padStart(5, '0'));
      const recreo = /recreo|patio|"R"/i.test(txt) || (e && typeof e === 'object' && e.recreo === true);
      return { inicio: horas[0] || null, fin: horas[1] || null, recreo };
    });
    if (!lista.length || lista.some(x => !x.inicio || !x.fin)) {
      lista = SESIONES_POR_DEFECTO.map(([inicio, fin, recreo]) => ({ inicio, fin, recreo: !!recreo }));
    }
    let n = 0;
    return lista.map(x => x.recreo ? { id: 'R', n: null, inicio: x.inicio, fin: x.fin, recreo: true }
      : (n++, { id: String(n), n, inicio: x.inicio, fin: x.fin, recreo: false }));
  }

  function nombreCorto(nombre) {
    if (!nombre) return '';
    const i = nombre.indexOf(',');
    if (i < 0) return nombre;
    const apellidos = nombre.slice(0, i).trim().split(/\s+/);
    return nombre.slice(i + 1).trim() + ' ' + apellidos[0] + (apellidos[1] ? ' ' + apellidos[1][0] + '.' : '');
  }

  /** Construye índices a partir de horarios.json. */
  function preparar(datos) {
    const grupos = datos.grupos || {};
    const profesores = datos.profesores || {};
    const sesiones = normalizarSesiones(datos.sesiones);
    const numSesiones = sesiones.filter(s => !s.recreo).map(s => s.n);
    const profIds = Object.keys(profesores).sort((a, b) =>
      (profesores[a].nombre || a).localeCompare(profesores[b].nombre || b, 'es'));
    const grupoIds = Object.keys(grupos);

    // Horas semanales de cada profesor con cada grupo, y partes (optativas/desdobles) de cada grupo.
    const horas = {};
    const partes = {};
    grupoIds.forEach(g => {
      const set = new Set();
      Object.values(grupos[g].horario || {}).forEach(lista => {
        (lista || []).forEach(el => {
          if (!el || !el.prof) return;
          horas[el.prof] = horas[el.prof] || {};
          horas[el.prof][g] = (horas[el.prof][g] || 0) + 1;
          if (lista.length > 1 && el.asig) set.add(el.asig);
        });
      });
      partes[g] = [...set].sort((a, b) => a.localeCompare(b, 'es'));
    });

    // Tareas no lectivas que solo aparezcan en "permanencias" (por si el horario del profesor viene incompleto).
    const tareaExtra = {};
    Object.entries(datos.permanencias || {}).forEach(([perm, porFranja]) => {
      Object.entries(porFranja || {}).forEach(([f, lista]) => {
        (lista || []).forEach(x => {
          if (!x || !x.prof) return;
          const k = x.prof + '|' + f;
          if (!tareaExtra[k]) tareaExtra[k] = { tipo: x.tipo || 'guardia', codigo: x.codigo, perm };
        });
      });
    });

    const recreo = datos.recreo || {};
    const zonas = recreo.zonas || [...new Set(Object.values(recreo.guardias || {}).flatMap(o => Object.keys(o || {})))];

    return {
      datos, grupos, profesores, sesiones, numSesiones, profIds, grupoIds, horas, partes, tareaExtra,
      recreoGuardias: recreo.guardias || {}, zonas,
    };
  }

  function tarea(idx, prof, franja) {
    const p = idx.profesores[prof];
    const t = p && p.horario ? p.horario[franja] : null;
    return t || idx.tareaExtra[prof + '|' + franja] || null;
  }

  /** Nivel de candidato según su tarea en esa franja (null = no disponible por esa vía). */
  function nivelDeTarea(t) {
    if (!t || t.tipo === 'clase') return null;
    if (t.tipo === 'guardia') return t.perm === 'PERM2' ? 'PERM2' : t.perm === 'PERM3' ? 'PERM3' : 'PERM1';
    if (t.tipo === 'complementaria') return 'CO';
    if (t.tipo === 'direccion') return 'DI';
    if (t.perm === 'PERM3') return 'PERM3';
    return 'ULT';
  }

  function etiquetaTarea(t) {
    if (!t) return 'Libre';
    if (t.tipo === 'clase') return (t.asig || 'Clase') + ' · ' + (t.grupos || []).join('+');
    return (TIPO_TEXTO[t.tipo] || t.tipo) + (t.codigo ? ' (' + t.codigo + ')' : '') + (t.perm ? ' · ' + t.perm : '');
  }

  function horasCon(idx, prof, grupos) {
    const h = idx.horas[prof] || {};
    return grupos.reduce((s, g) => s + (h[g] || 0), 0);
  }

  // ---------- ausencias del día ----------
  /**
   * estado = { ausencias:[{id, prof, tipo:'solo'|'excursion', excursion, sesiones:'todo'|[n], recreo, desde, hasta, nota}],
   *            excursiones:[{id, nombre, grupos:[{grupo, asig|null}], sesiones, recreo, desde, hasta, nota}] }
   */
  function contextoDia(idx, estado, fecha) {
    const dia = diaDeFecha(fecha);
    const excPorId = {};
    (estado.excursiones || []).forEach(e => { excPorId[e.id] = e; });
    const enFecha = x => x && x.desde <= fecha && fecha <= (x.hasta || x.desde);
    const sesSet = x => (x.sesiones === 'todo' || !x.sesiones) ? null : new Set(x.sesiones.map(Number));

    const excursiones = (estado.excursiones || []).filter(enFecha).map(e => ({ exc: e, sesiones: sesSet(e), recreo: !!e.recreo }));
    const ausencias = [];
    (estado.ausencias || []).forEach(a => {
      const exc = a.tipo === 'excursion' ? excPorId[a.excursion] : null;
      const src = a.tipo === 'excursion' ? exc : a;
      if (!enFecha(src) || !idx.profesores[a.prof]) return;
      ausencias.push({ a, prof: a.prof, exc, sesiones: sesSet(src), recreo: !!src.recreo });
    });

    function ausenteEn(prof, n) { // n = número de sesión o 'R'
      return ausencias.find(x => x.prof === prof && (n === 'R' ? x.recreo : (!x.sesiones || x.sesiones.has(n)))) || null;
    }
    function salidasEn(n) {
      const r = [];
      excursiones.forEach(x => {
        if (x.sesiones && !x.sesiones.has(n)) return;
        (x.exc.grupos || []).forEach(gr => r.push({ grupo: gr.grupo, asig: gr.asig || null, exc: x.exc }));
      });
      return r;
    }
    return { fecha, dia, ausencias, excursiones, ausenteEn, salidasEn };
  }

  // ---------- cálculo de una sesión ----------
  function ordenNiveles(ajustes, conExcursion) {
    let orden = (ajustes.orden || ORDEN_POR_DEFECTO).filter(n => NIVELES[n] && n !== 'ULT');
    ORDEN_POR_DEFECTO.forEach(n => { if (!orden.includes(n)) orden.push(n); });
    if (conExcursion && ajustes.liberadosPrimero !== false) orden = ['LIB'].concat(orden.filter(n => n !== 'LIB'));
    return orden.concat('ULT');
  }

  function calcularSesion(idx, ctx, n, opciones) {
    const ajustes = Object.assign({}, AJUSTES_POR_DEFECTO, (opciones && opciones.ajustes) || {});
    const sustHoy = (opciones && opciones.sustHoy) || {};
    const franja = ctx.dia + n;
    const salidas = ctx.salidasEn(n);
    const fuera = (g, asig) => salidas.find(s => s.grupo === g && (!s.asig || s.asig === asig)) || null;

    const huecos = [], liberados = {}, sinHueco = [];
    idx.profIds.forEach(p => {
      const t = tarea(idx, p, franja);
      const aus = ctx.ausenteEn(p, n);
      if (t && t.tipo === 'clase') {
        const gs = t.grupos || [];
        const restantes = gs.filter(g => !fuera(g, t.asig));
        if (aus) {
          if (restantes.length) {
            const parcial = restantes.some(g => ((idx.grupos[g] && idx.grupos[g].horario[franja]) || []).length > 1);
            huecos.push({
              key: n + '|' + p, sesion: n, franja, prof: p, asig: t.asig, grupos: restantes, parcial,
              excursion: aus.exc || null, nota: aus.a.nota || '',
            });
          } else sinHueco.push({ prof: p, motivo: 'sus alumnos también están fuera', tarea: t });
        } else if (!restantes.length && gs.length) {
          liberados[p] = { prof: p, grupos: gs, asig: t.asig };
        }
      } else if (aus && t) {
        sinHueco.push({ prof: p, motivo: etiquetaTarea(t), tarea: t });
      }
    });

    // Grupos con los que se puede "juntar": tienen clase con un profesor presente y no están fuera.
    const juntables = idx.grupoIds.filter(g => {
      const lista = (idx.grupos[g].horario || {})[franja] || [];
      return lista.some(el => !ctx.ausenteEn(el.prof, n) && !fuera(g, el.asig));
    });

    huecos.forEach(h => {
      const orden = ordenNiveles(ajustes, !!h.excursion);
      const gruposExc = h.excursion ? new Set((h.excursion.grupos || []).map(x => x.grupo)) : null;
      const cands = [];
      idx.profIds.forEach(q => {
        if (q === h.prof || ctx.ausenteEn(q, n)) return;
        let nivel, mismoGrupo = false, t = tarea(idx, q, franja);
        if (liberados[q]) {
          nivel = 'LIB';
          mismoGrupo = !!gruposExc && liberados[q].grupos.some(g => gruposExc.has(g));
        } else nivel = nivelDeTarea(t);
        if (!nivel) return;
        cands.push({
          prof: q, nivel, rango: orden.indexOf(nivel), mismoGrupo,
          horas: horasCon(idx, q, h.grupos), sust: ajustes.contador ? (sustHoy[q] || 0) : 0,
          nombre: idx.profesores[q].nombre || q, tarea: t,
        });
      });
      cands.sort((a, b) => a.rango - b.rango
        || (b.mismoGrupo - a.mismoGrupo)
        || (b.horas - a.horas)
        || (a.sust - b.sust)
        || a.nombre.localeCompare(b.nombre, 'es'));
      cands.forEach((c, i) => { c.coste = c.rango * 1000 + i; });
      h.candidatos = cands;
      h.juntables = juntables.filter(g => !h.grupos.includes(g));
    });

    return { tipo: 'sesion', n, id: String(n), franja, salidas, huecos, liberados: Object.values(liberados), sinHueco };
  }

  // ---------- asignación óptima (algoritmo húngaro) ----------
  function hungaro(a) { // a: n filas x m columnas, n <= m. Devuelve columna asignada a cada fila.
    const n = a.length, m = a[0].length;
    const u = new Array(n + 1).fill(0), v = new Array(m + 1).fill(0), p = new Array(m + 1).fill(0), way = new Array(m + 1).fill(0);
    for (let i = 1; i <= n; i++) {
      p[0] = i; let j0 = 0;
      const minv = new Array(m + 1).fill(Infinity), used = new Array(m + 1).fill(false);
      do {
        used[j0] = true; const i0 = p[j0]; let delta = Infinity, j1 = 0;
        for (let j = 1; j <= m; j++) if (!used[j]) {
          const cur = a[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
          if (minv[j] < delta) { delta = minv[j]; j1 = j; }
        }
        for (let j = 0; j <= m; j++) { if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta; }
        j0 = j1;
      } while (p[j0] !== 0);
      do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
    }
    const res = new Array(n).fill(-1);
    for (let j = 1; j <= m; j++) if (p[j]) res[p[j] - 1] = j - 1;
    return res;
  }

  function esEspecial(v) { return v === 'SIN' || (typeof v === 'string' && v.indexOf('JUNTAR:') === 0); }

  /**
   * Asigna un profesor a cada hueco: respeta las fijadas válidas y, para el resto, cubre el máximo de huecos
   * y a igualdad minimiza el coste (nivel y posición en la lista). Devuelve {asignacion:{key:valor|null}, fijadas:Set}.
   */
  function asignar(huecos, fijadas) {
    fijadas = fijadas || {};
    const asignacion = {}, usados = new Set(), fijas = new Set();
    huecos.forEach(h => {
      const v = fijadas[h.key];
      if (v == null) return;
      if (esEspecial(v)) { asignacion[h.key] = v; fijas.add(h.key); return; }
      if (!usados.has(v) && h.candidatos.some(c => c.prof === v)) { asignacion[h.key] = v; usados.add(v); fijas.add(h.key); }
    });
    const libres = huecos.filter(h => !fijas.has(h.key));
    if (!libres.length) return { asignacion, fijadas: fijas };
    const cols = [];
    const colDe = {};
    libres.forEach(h => h.candidatos.forEach(c => {
      if (!usados.has(c.prof) && colDe[c.prof] === undefined) { colDe[c.prof] = cols.length; cols.push(c.prof); }
    }));
    const NADIE = 1e6, PROHIBIDO = 1e9;
    const m = cols.length + libres.length;
    const matriz = libres.map(h => {
      const fila = new Array(m).fill(PROHIBIDO);
      h.candidatos.forEach(c => { if (colDe[c.prof] !== undefined) fila[colDe[c.prof]] = c.coste; });
      for (let j = cols.length; j < m; j++) fila[j] = NADIE;
      return fila;
    });
    const res = hungaro(matriz);
    libres.forEach((h, i) => {
      const j = res[i];
      asignacion[h.key] = (j >= 0 && j < cols.length && matriz[i][j] < NADIE) ? cols[j] : null;
    });
    return { asignacion, fijadas: fijas };
  }

  // ---------- recreo ----------
  function calcularRecreo(idx, ctx, opciones) {
    const ajustes = Object.assign({}, AJUSTES_POR_DEFECTO, (opciones && opciones.ajustes) || {});
    const sustRecreo = (opciones && opciones.sustRecreo) || {};
    const guardiasDia = idx.recreoGuardias[ctx.dia] || {};
    const conGuardia = new Set(Object.values(guardiasDia).filter(Boolean));
    const huecos = [];
    Object.entries(guardiasDia).forEach(([zona, p]) => {
      if (p && ctx.ausenteEn(p, 'R')) huecos.push({ key: 'R|' + zona, sesion: 'R', zona, prof: p, grupos: [], asig: 'Guardia de recreo · ' + zona, parcial: false });
    });
    const trabaja = (q, sesiones) => sesiones.some(n => tarea(idx, q, ctx.dia + n));
    huecos.forEach(h => {
      const cands = [];
      idx.profIds.forEach(q => {
        if (conGuardia.has(q) || ctx.ausenteEn(q, 'R') || !trabaja(q, idx.numSesiones)) return;
        const cerca = trabaja(q, [3, 4]) && !ctx.ausenteEn(q, 3) && !ctx.ausenteEn(q, 4);
        cands.push({
          prof: q, nivel: cerca ? 'R1' : 'R2', rango: cerca ? 0 : 1, horas: 0, mismoGrupo: false,
          sust: ajustes.contador ? (sustRecreo[q] || 0) : 0, nombre: idx.profesores[q].nombre || q, tarea: null,
        });
      });
      cands.sort((a, b) => a.rango - b.rango || a.sust - b.sust || a.nombre.localeCompare(b.nombre, 'es'));
      cands.forEach((c, i) => { c.coste = c.rango * 1000 + i; });
      h.candidatos = cands;
      h.juntables = [];
    });
    return { tipo: 'recreo', n: 'R', id: 'R', franja: ctx.dia + 'R', salidas: [], huecos, liberados: [], sinHueco: [] };
  }

  // ---------- cálculo del día completo ----------
  /**
   * opciones: { ajustes, fijadas:{key:valor}, conservar:{key:valor} (asignaciones de sesiones pasadas que se mantienen) }
   * Devuelve { fecha, dia, ctx, bloques:[sesión|recreo en orden horario], asignacion:{key:valor} }.
   */
  function calcularDia(idx, estado, fecha, opciones) {
    opciones = opciones || {};
    const ctx = contextoDia(idx, estado, fecha);
    if (!ctx.dia) return { fecha, dia: null, ctx, bloques: [], asignacion: {} };
    const fijadas = Object.assign({}, opciones.conservar || {}, opciones.fijadas || {});
    const sustHoy = {}, asignacionTotal = {};
    const bloques = [];
    idx.sesiones.forEach(s => {
      const b = s.recreo ? calcularRecreo(idx, ctx, { ajustes: opciones.ajustes, sustRecreo: {} })
        : calcularSesion(idx, ctx, s.n, { ajustes: opciones.ajustes, sustHoy });
      b.inicio = s.inicio; b.fin = s.fin;
      const r = asignar(b.huecos, fijadas);
      b.asignacion = r.asignacion;
      b.fijadas = r.fijadas;
      Object.entries(r.asignacion).forEach(([k, v]) => {
        asignacionTotal[k] = v;
        if (v && !esEspecial(v) && !s.recreo) sustHoy[v] = (sustHoy[v] || 0) + 1;
      });
      bloques.push(b);
    });
    return { fecha, dia: ctx.dia, ctx, bloques, asignacion: asignacionTotal };
  }

  return {
    DIAS, NOMBRE_DIA, NIVELES, ORDEN_POR_DEFECTO, AJUSTES_POR_DEFECTO, TIPO_TEXTO,
    parseFecha, isoFecha, diaDeFecha, sumarDias, diaLaborable, aMinutos,
    normalizarSesiones, nombreCorto, preparar, tarea, nivelDeTarea, etiquetaTarea, horasCon,
    contextoDia, calcularSesion, calcularRecreo, asignar, hungaro, calcularDia, esEspecial,
  };
});
