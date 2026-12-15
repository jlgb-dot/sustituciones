/*
 * ui.js — Interfaz. Usa Motor (cálculo), Datos (carga del JSON) y Almacen (localStorage).
 */
(function () {
  'use strict';
  const M = window.Motor;

  let idx = null;
  let estado = null;
  const ui = {
    tab: 'hoy', fecha: null, resultado: null, flash: new Set(), borrador: null, firmaPasadas: '',
    horarios: { modo: 'prof', prof: null, grupo: null, dia: null },
  };

  // ---------- utilidades ----------
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const hoyISO = () => M.isoFecha(new Date());
  const minutosAhora = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const nombre = p => idx.profesores[p] ? M.nombreCorto(idx.profesores[p].nombre || p) : p;
  const nombreLargo = p => idx.profesores[p] ? (idx.profesores[p].nombre || p) : p;
  const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const ajustes = () => Object.assign({}, M.AJUSTES_POR_DEFECTO, estado.ajustes || {});
  const ordinal = n => n + 'ª';
  function fechaLarga(iso) {
    const t = M.parseFecha(iso).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  function fechaCorta(iso) {
    return M.parseFecha(iso).toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: '2-digit' });
  }
  function textoSesiones(x) {
    if (!x || x.sesiones === 'todo' || !x.sesiones) return 'Día completo';
    return x.sesiones.slice().sort((a, b) => a - b).map(ordinal).join(', ');
  }
  function textoFechas(x) {
    if (!x.hasta || x.hasta === x.desde) return fechaCorta(x.desde);
    return fechaCorta(x.desde) + ' → ' + fechaCorta(x.hasta);
  }
  function textoGrupoSalida(gr) { return gr.grupo + (gr.asig ? ' (' + gr.asig + ')' : ''); }
  function guardar() { window.Almacen.save(estado); }
  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    const dlg = $('#dlg');
    (dlg.open ? dlg : document.body).appendChild(t); // visible también sobre el diálogo modal
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }
  const excPorId = id => (estado.excursiones || []).find(e => e.id === id);

  // ---------- arranque ----------
  async function iniciar() {
    estado = window.Almacen.load();
    const hoy = hoyISO();
    Object.keys(estado.asignaciones || {}).forEach(f => { if (f < hoy) delete estado.asignaciones[f]; });
    try {
      idx = await window.Datos.cargar();
    } catch (err) {
      $('#cargando').innerHTML = '<strong>No se han podido cargar los horarios.</strong><br>' + esc(err.message) +
        '<br><small>Si has abierto el archivo directamente (file://), sírvelo con un servidor local o desde GitHub Pages; consulta el README.</small>';
      $('#cargando').classList.add('error');
      return;
    }
    $('#cargando').hidden = true;
    $('#curso').textContent = idx.datos.curso ? 'Curso ' + idx.datos.curso : '';
    ui.fecha = M.diaLaborable(hoy, 0);
    ui.horarios.dia = M.diaDeFecha(ui.fecha);
    guardar();

    $$('.pestanas button').forEach(b => b.addEventListener('click', () => mostrarTab(b.dataset.tab)));
    document.addEventListener('click', alHacerClic);
    document.addEventListener('change', alCambiar);
    document.addEventListener('input', alEscribir);
    document.addEventListener('keydown', alTeclear);
    $('#dlg').addEventListener('close', () => { ui.borrador = null; });
    $('#dlg-form').addEventListener('submit', ev => ev.preventDefault());
    setInterval(revisarHora, 30000);
    mostrarTab('hoy');
    if (M.diaDeFecha(hoy) === null) toast('Hoy es fin de semana: se muestra el próximo día lectivo.');
  }

  function mostrarTab(tab) {
    ui.tab = tab;
    $$('.pestanas button').forEach(b => {
      if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    ['hoy', 'horarios', 'ausencias', 'ajustes'].forEach(t => { $('#vista-' + t).hidden = t !== tab; });
    render();
    window.scrollTo(0, 0);
  }

  function render() {
    if (!idx) return;
    if (ui.tab === 'hoy') { recalcular(); renderHoy(); }
    else if (ui.tab === 'horarios') renderHorarios();
    else if (ui.tab === 'ausencias') renderAusencias();
    else if (ui.tab === 'ajustes') renderAjustes();
  }

  // ---------- cálculo ----------
  function sesionPasada(s) {
    const hoy = hoyISO();
    if (ui.fecha < hoy) return true;
    return ui.fecha === hoy && minutosAhora() >= M.aMinutos(s.fin);
  }
  function firmaPasadas() { return ui.fecha + ':' + idx.sesiones.filter(sesionPasada).map(s => s.id).join(''); }

  function recalcular() {
    const guard = (estado.asignaciones && estado.asignaciones[ui.fecha]) || {};
    const fijadas = {}, conservar = {};
    const pasadas = new Set(idx.sesiones.filter(sesionPasada).map(s => s.id));
    Object.entries(guard).forEach(([k, x]) => {
      if (x.fija && x.v) fijadas[k] = x.v;
      else if (x.v && pasadas.has(k.split('|')[0])) conservar[k] = x.v;
    });
    const r = M.calcularDia(idx, estado, ui.fecha, { ajustes: ajustes(), fijadas, conservar });
    const nuevo = {};
    r.bloques.forEach(b => b.huecos.forEach(h => {
      const v = b.asignacion[h.key] == null ? null : b.asignacion[h.key];
      nuevo[h.key] = { v, fija: !!(guard[h.key] && guard[h.key].fija && b.fijadas.has(h.key)) };
    }));
    if (ui.fecha >= hoyISO()) {
      if (Object.keys(nuevo).length) estado.asignaciones[ui.fecha] = nuevo;
      else delete estado.asignaciones[ui.fecha];
      guardar();
    }
    ui.resultado = r;
    ui.firmaPasadas = firmaPasadas();
    return r;
  }

  function revisarHora() {
    if (!idx || ui.tab !== 'hoy' || $('#dlg').open) return;
    if (document.activeElement && document.activeElement.tagName === 'SELECT') return;
    if (firmaPasadas() !== ui.firmaPasadas) render();
  }

  function guardDia() {
    estado.asignaciones[ui.fecha] = estado.asignaciones[ui.fecha] || {};
    return estado.asignaciones[ui.fecha];
  }

  /** Elección manual en un hueco (fija la elección; intercambia o reasigna si el elegido estaba en otro hueco). */
  function elegir(key, valor) {
    const r = ui.resultado;
    const b = r.bloques.find(x => x.huecos.some(h => h.key === key));
    if (!b) return;
    const antes = Object.assign({}, b.asignacion);
    const guard = guardDia();
    const previo = antes[key];
    if (valor === '') {
      if (guard[key]) guard[key].fija = false;
    } else {
      if (!M.esEspecial(valor)) {
        const otro = Object.keys(antes).find(k => k !== key && antes[k] === valor);
        if (otro) {
          const h2 = b.huecos.find(h => h.key === otro);
          if (guard[otro] && guard[otro].fija && previo && !M.esEspecial(previo) && h2.candidatos.some(c => c.prof === previo)) {
            guard[otro] = { v: previo, fija: true }; // intercambio
          } else {
            delete guard[otro]; // se reasigna con el siguiente mejor
          }
        }
      }
      guard[key] = { v: valor, fija: true };
    }
    recalcular();
    const b2 = ui.resultado.bloques.find(x => x.id === b.id);
    ui.flash = new Set(Object.keys(b2.asignacion).filter(k => k !== key && b2.asignacion[k] !== antes[k]));
    ui.flash.add(key);
    renderHoy();
    setTimeout(() => { ui.flash.clear(); $$('.hueco.flash').forEach(e => e.classList.remove('flash')); }, 2000);
  }

  function alternarCandado(key) {
    const guard = guardDia();
    const v = ui.resultado.asignacion[key];
    if (guard[key] && guard[key].fija) guard[key].fija = false;
    else if (v) guard[key] = { v, fija: true };
    else { toast('No hay ninguna elección que fijar.'); return; }
    render();
  }

  // ---------- pantalla HOY ----------
  function renderHoy() {
    const r = ui.resultado;
    const v = $('#vista-hoy');
    const hoy = hoyISO();
    const ctx = r.ctx;
    const solos = ctx.ausencias.filter(x => x.a.tipo !== 'excursion');
    const exc = ctx.excursiones;
    let html = '';

    html += '<div class="barra-fecha">' +
      '<button type="button" class="btn btn-icono" data-acc="dia" data-dir="-1" aria-label="Día lectivo anterior">‹</button>' +
      '<label class="fecha"><span class="fecha-texto">' + esc(fechaLarga(ui.fecha)) + (ui.fecha === hoy ? ' <span class="tag">hoy</span>' : '') +
      '</span><input type="date" id="fecha" value="' + ui.fecha + '" aria-label="Fecha"></label>' +
      '<button type="button" class="btn btn-icono" data-acc="dia" data-dir="1" aria-label="Día lectivo siguiente">›</button>' +
      (ui.fecha !== M.diaLaborable(hoy, 0) ? '<button type="button" class="btn" data-acc="dia-hoy">Hoy</button>' : '') +
      '</div>';

    html += '<section class="panel"><div class="botones-grandes">' +
      '<button type="button" class="btn primario" data-acc="nueva-ausencia">＋ Añadir ausencia</button>' +
      '<button type="button" class="btn" data-acc="nueva-excursion">🚌 Excursión</button></div>';
    if (solos.length || exc.length) {
      html += '<ul class="lista-aus">';
      solos.forEach(x => {
        html += '<li><button type="button" class="aus" data-acc="editar-ausencia" data-id="' + esc(x.a.id) + '">' +
          '<strong>' + esc(nombre(x.prof)) + '</strong><span>' + esc(textoSesiones(x.a)) + (x.recreo ? ' + recreo' : '') +
          (x.a.hasta && x.a.hasta !== x.a.desde ? ' · ' + esc(textoFechas(x.a)) : '') + '</span>' +
          (x.a.nota ? '<em>' + esc(x.a.nota) + '</em>' : '') + '<span class="editar" aria-hidden="true">✎</span></button></li>';
      });
      exc.forEach(x => {
        const e = x.exc;
        const acomp = ctx.ausencias.filter(a => a.exc && a.exc.id === e.id);
        html += '<li class="exc"><div class="exc-cab"><span><strong>🚌 ' + esc(e.nombre || 'Excursión') + '</strong> · ' +
          esc((e.grupos || []).map(textoGrupoSalida).join(', ')) + ' · ' + esc(textoSesiones(e)) + '</span>' +
          '<button type="button" class="btn btn-peq" data-acc="editar-excursion" data-id="' + esc(e.id) + '">Editar</button></div>' +
          '<div class="chips">' + acomp.map(a => '<button type="button" class="chip" data-acc="editar-ausencia" data-id="' + esc(a.a.id) + '">' + esc(nombre(a.prof)) + '</button>').join('') +
          '<button type="button" class="chip chip-mas" data-acc="mas-acompanante" data-id="' + esc(e.id) + '">＋ acompañante</button></div>' +
          (e.nota ? '<em>' + esc(e.nota) + '</em>' : '') + '</li>';
      });
      html += '</ul>';
    }
    html += '</section>';

    if (!solos.length && !exc.length) {
      html += '<p class="vacio-dia">No hay ausencias para este día.<br>Pulsa <strong>«Añadir ausencia»</strong> para empezar.</p>';
      v.innerHTML = html;
      return;
    }

    // Resumen
    let total = 0, cubiertos = 0, sin = 0;
    r.bloques.forEach(b => b.huecos.forEach(h => {
      total++;
      const a = b.asignacion[h.key];
      if (a && a !== 'SIN') cubiertos++; else sin++;
    }));
    html += '<div class="resumen"><span><strong>' + total + '</strong> huecos · <strong>' + cubiertos + '</strong> cubiertos' +
      (sin ? ' · <strong class="txt-rojo">' + sin + ' sin cubrir</strong>' : '') + '</span>' +
      '<span class="resumen-botones"><button type="button" class="btn btn-peq" data-acc="copiar">📋 Copiar resumen</button>' +
      '<button type="button" class="btn btn-peq" data-acc="soltar">🔓 Quitar fijadas</button></span></div>';

    html += leyendaHTML();

    r.bloques.forEach(b => { html += bloqueHTML(b); });
    v.innerHTML = html;
  }

  function leyendaHTML() {
    const niveles = ['LIB', 'PERM1', 'PERM2', 'CO', 'PERM3', 'DI', 'ULT'];
    return '<details class="leyenda"><summary>Leyenda de colores</summary><ul>' +
      niveles.map(n => '<li><span class="muestra nivel-' + n + '"></span>' + esc(M.NIVELES[n].nombre) + '</li>').join('') +
      '<li><span class="muestra sin"></span>Sin profesor / sin cubrir</li><li><span class="muestra juntar"></span>Juntar con otro grupo</li>' +
      '<li>🔒 Elección fijada (el recálculo la respeta)</li></ul></details>';
  }

  function bloqueHTML(b) {
    const s = idx.sesiones.find(x => x.id === b.id);
    const pasada = sesionPasada(s);
    const titulo = b.tipo === 'recreo' ? 'Recreo' : ordinal(b.n);
    const vacia = !b.huecos.length && !b.salidas.length && !b.sinHueco.length && !b.liberados.length;
    const pend = b.huecos.filter(h => !b.asignacion[h.key] || b.asignacion[h.key] === 'SIN').length;
    let html = '<article class="sesion' + (pasada ? ' pasada' : '') + (vacia ? ' vacia' : '') + '" id="ses-' + b.id + '">' +
      '<header><h3>' + titulo + '</h3><span class="hora">' + esc(s.inicio + '–' + s.fin) + '</span>' +
      (pasada ? '<span class="tag">pasada</span>' : '') +
      (b.huecos.length ? '<span class="cuenta' + (pend ? ' rojo' : '') + '">' + b.huecos.length + (b.huecos.length === 1 ? ' hueco' : ' huecos') + '</span>' : '<span class="cuenta ok">sin huecos</span>') +
      '</header>';
    if (vacia) return html + '</article>';
    if (b.salidas.length) {
      const vistos = new Set();
      html += '<p class="fuera"><span>Fuera:</span>' + b.salidas.filter(x => {
        const k = x.grupo + '|' + (x.asig || ''); if (vistos.has(k)) return false; vistos.add(k); return true;
      }).map(x => '<span class="chip chip-fuera">' + esc(textoGrupoSalida(x)) + '</span>').join('') + '</p>';
    }
    b.huecos.forEach(h => { html += huecoHTML(b, h); });
    const notas = [];
    if (b.liberados.length) notas.push('<span><b>Liberados:</b> ' + b.liberados.map(l => esc(nombre(l.prof)) + ' <small>(' + esc(l.grupos.join('+')) + ')</small>').join(', ') + '</span>');
    if (b.sinHueco.length) notas.push('<span><b>Ausentes sin hueco:</b> ' + b.sinHueco.map(x => esc(nombre(x.prof)) + ' <small>(' + esc(x.motivo) + ')</small>').join(', ') + '</span>');
    if (notas.length) html += '<p class="nota-ses">' + notas.join('') + '</p>';
    return html + '</article>';
  }

  function huecoHTML(b, h) {
    const val = b.asignacion[h.key];
    const guard = (estado.asignaciones[ui.fecha] || {})[h.key];
    const fija = !!(guard && guard.fija);
    const cand = val && !M.esEspecial(val) ? h.candidatos.find(c => c.prof === val) : null;
    let clase = 'sin';
    if (cand) clase = 'nivel-' + cand.nivel;
    else if (val && val.indexOf('JUNTAR:') === 0) clase = 'juntar';
    const esRecreo = b.tipo === 'recreo';
    const titulo = esRecreo ? 'Recreo · ' + h.zona : h.grupos.join(' + ');
    const sub = esRecreo ? 'Guardia de recreo' : h.asig;
    let html = '<div class="hueco ' + clase + (ui.flash.has(h.key) ? ' flash' : '') + '" data-key="' + esc(h.key) + '">' +
      '<div class="hueco-info"><div class="hueco-titulo"><strong>' + esc(titulo) + '</strong> <span>' + esc(sub) + '</span></div>' +
      '<div class="hueco-sub">Falta <b>' + esc(nombre(h.prof)) + '</b>' +
      (h.excursion ? ' <span class="tag">🚌 ' + esc(h.excursion.nombre || 'excursión') + '</span>' : '') +
      (h.parcial ? ' <span class="tag parte">parte del grupo (' + esc(h.asig) + ')</span>' : '') +
      (h.nota ? ' <span class="tag">' + esc(h.nota) + '</span>' : '') + '</div></div>' +
      '<div class="hueco-eleccion"><select data-acc="elegir" data-key="' + esc(h.key) + '" aria-label="Quién cubre ' + esc(titulo) + '">' +
      opcionesHTML(b, h, val) + '</select>' +
      '<button type="button" class="candado" data-acc="candado" data-key="' + esc(h.key) + '" aria-pressed="' + fija + '" title="' +
      (fija ? 'Elección fijada: pulsa para soltarla' : 'Pulsa para fijar esta elección') + '" aria-label="' + (fija ? 'Soltar elección' : 'Fijar elección') + '">' + (fija ? '🔒' : '🔓') + '</button></div>';
    if (val && val.indexOf('JUNTAR:') === 0) {
      const g = val.slice(7);
      html += '<label class="juntar-con">Juntar con <select data-acc="juntar" data-key="' + esc(h.key) + '">' +
        h.juntables.map(x => '<option' + (x === g ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></label>';
    }
    if (!val) html += '<p class="alerta">Sin profesor disponible</p>';
    else if (cand) {
      const d = [esRecreo ? null : cand.horas + ' h/semana con el grupo', cand.tarea ? M.etiquetaTarea(cand.tarea) : null,
        cand.nivel === 'LIB' ? 'liberado: su grupo está fuera' : null, ajustes().contador ? cand.sust + ' sust. hoy' : null].filter(Boolean);
      html += '<p class="detalle"><b>' + esc(M.NIVELES[cand.nivel].corto) + '</b> · ' + esc(nombre(cand.prof)) + (d.length ? ' · ' + esc(d.join(' · ')) : '') + (fija ? ' · fijado' : '') + '</p>';
    }
    return html + '</div>';
  }

  function opcionesHTML(b, h, val) {
    const aj = ajustes();
    const ocupado = {};
    b.huecos.forEach(h2 => {
      const v2 = b.asignacion[h2.key];
      if (h2.key !== h.key && v2 && !M.esEspecial(v2)) ocupado[v2] = h2.zona ? 'recreo ' + h2.zona : h2.grupos.join('+');
    });
    let html = '';
    if (!val) html += '<option value="" selected>— Sin profesor disponible —</option>';
    const porNivel = [];
    h.candidatos.forEach(c => {
      let g = porNivel.find(x => x.nivel === c.nivel);
      if (!g) { g = { nivel: c.nivel, cands: [] }; porNivel.push(g); }
      g.cands.push(c);
    });
    const esRecreo = b.tipo === 'recreo';
    porNivel.filter(g => g.nivel !== 'ULT').forEach(g => {
      let etiqueta = M.NIVELES[g.nivel].nombre;
      if (g.nivel === 'LIB' && h.excursion) etiqueta = 'Liberados (★ tenían clase con el grupo que se ha ido)';
      html += '<optgroup label="' + esc(etiqueta) + '">' + g.cands.map(c => opcion(c)).join('') + '</optgroup>';
    });
    const ult = (porNivel.find(g => g.nivel === 'ULT') || { cands: [] }).cands;
    html += '<optgroup label="──── Último recurso ────">' + ult.map(c => opcion(c)).join('') +
      (h.juntables.length ? '<option value="JUNTAR"' + (val && val.indexOf('JUNTAR:') === 0 ? ' selected' : '') + '>⇢ Juntar con otro grupo…</option>' : '') +
      '<option value="SIN"' + (val === 'SIN' ? ' selected' : '') + '>✕ Sin cubrir</option></optgroup>';
    return html;

    function opcion(c) {
      const oc = ocupado[c.prof];
      const partes = [nombre(c.prof), M.NIVELES[c.nivel].corto];
      if (!esRecreo) partes.push(c.horas + ' h grupo');
      if (aj.contador) partes.push(c.sust + ' sust.');
      let txt = (c.mismoGrupo ? '★ ' : '') + (oc ? '⇄ ' : '') + partes.join(' · ') + (oc ? ' — ya cubre ' + oc : '');
      return '<option value="' + esc(c.prof) + '"' + (c.prof === val ? ' selected' : '') + (oc ? ' class="ocupado"' : '') + '>' + esc(txt) + '</option>';
    }
  }

  function textoResumen() {
    const r = ui.resultado;
    const lineas = ['Sustituciones · ' + fechaLarga(ui.fecha)];
    r.bloques.forEach(b => {
      if (!b.huecos.length) return;
      lineas.push('');
      lineas.push((b.tipo === 'recreo' ? 'Recreo' : ordinal(b.n)) + ' (' + b.inicio + '-' + b.fin + ')');
      b.huecos.forEach(h => {
        const v = b.asignacion[h.key];
        let quien = !v ? 'SIN PROFESOR' : v === 'SIN' ? 'sin cubrir' : v.indexOf('JUNTAR:') === 0 ? 'juntar con ' + v.slice(7) : nombre(v);
        const que = b.tipo === 'recreo' ? 'Guardia ' + h.zona : h.grupos.join('+') + ' ' + h.asig + (h.parcial ? ' (parte)' : '');
        lineas.push('• ' + que + ' (falta ' + nombre(h.prof) + ') → ' + quien);
      });
    });
    return lineas.join('\n');
  }

  async function copiarResumen() {
    const txt = textoResumen();
    try {
      await navigator.clipboard.writeText(txt);
      toast('Resumen copiado al portapapeles');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = txt; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('Resumen copiado'); } catch (e2) { toast('No se pudo copiar'); }
      ta.remove();
    }
  }

  // ---------- diálogo de ausencia / excursión ----------
  function excVacia(fecha) {
    return { id: null, nombre: '', grupos: [], sesiones: 'todo', recreo: true, desde: fecha, hasta: fecha, nota: '' };
  }

  function abrirAusencia(id, opciones) {
    opciones = opciones || {};
    const a = id ? estado.ausencias.find(x => x.id === id) : null;
    const fecha = ui.fecha;
    ui.borrador = {
      modo: 'ausencia', id: a ? a.id : null, prof: a ? a.prof : null,
      tipo: a ? a.tipo : (opciones.excursion ? 'excursion' : 'solo'),
      sesiones: a && a.sesiones ? (a.sesiones === 'todo' ? 'todo' : a.sesiones.slice()) : 'todo',
      recreo: a ? a.recreo !== false : true,
      desde: a && a.desde ? a.desde : fecha, hasta: a && a.hasta ? a.hasta : fecha, nota: a ? a.nota || '' : '',
      excursion: a && a.tipo === 'excursion' ? a.excursion : (opciones.excursion || null),
      exc: excVacia(fecha), busca: '',
    };
    if (ui.borrador.tipo === 'excursion' && !ui.borrador.excursion) ui.borrador.excursion = 'nueva';
    abrirDialogo();
  }

  function abrirExcursion(id) {
    const e = id ? excPorId(id) : null;
    ui.borrador = {
      modo: 'excursion', exc: e ? JSON.parse(JSON.stringify(e)) : excVacia(ui.fecha),
      acompanantes: e ? estado.ausencias.filter(a => a.tipo === 'excursion' && a.excursion === e.id).map(a => a.prof) : [],
      busca: '',
    };
    abrirDialogo();
  }

  function abrirDialogo() {
    const d = $('#dlg');
    renderDialogo();
    if (!d.open) d.showModal();
    const busca = $('#busca');
    if (busca && !ui.borrador.prof && ui.borrador.modo === 'ausencia') busca.focus();
    else { const g = $('#dlg [data-acc="guardar"]'); if (g) g.focus(); }
  }

  function excursionesEnFecha(fecha) {
    return (estado.excursiones || []).filter(e => e.desde <= fecha && fecha <= (e.hasta || e.desde));
  }

  function renderDialogo() {
    const b = ui.borrador;
    const f = $('#dlg-form');
    let html = '';
    if (b.modo === 'ausencia') {
      html += cabDlg(b.id ? 'Editar ausencia' : 'Añadir ausencia') + '<div class="dlg-cuerpo">';
      html += '<div class="campo"><span class="etiqueta">Profesor/a</span>';
      if (!b.prof) {
        html += '<input id="busca" type="search" class="entrada" placeholder="Escribe 2 letras del nombre…" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" value="' + esc(b.busca) + '">' +
          '<ul id="resultados" class="resultados">' + resultadosHTML(b.busca, []) + '</ul>';
      } else {
        html += '<div class="elegido"><strong>' + esc(nombreLargo(b.prof)) + '</strong><button type="button" class="btn btn-peq" data-acc="cambiar-prof">Cambiar</button></div>' +
          miniHorarioHTML(b.prof, M.diaDeFecha(b.desde) || M.diaDeFecha(ui.fecha));
      }
      html += '</div>';
      html += '<div class="campo"><span class="etiqueta">Tipo</span><div class="seg" role="group">' +
        '<button type="button" data-acc="tipo" data-v="solo" aria-pressed="' + (b.tipo === 'solo') + '">Falta solo</button>' +
        '<button type="button" data-acc="tipo" data-v="excursion" aria-pressed="' + (b.tipo === 'excursion') + '">Va con alumnos</button></div></div>';
      if (b.tipo === 'solo') {
        html += horasHTML(b, 'b') + recreoHTML(b, 'b', b.prof) + fechasHTML(b, 'b');
      } else {
        const lista = excursionesEnFecha(b.desde || ui.fecha);
        if (b.excursion && b.excursion !== 'nueva' && !lista.some(e => e.id === b.excursion) && excPorId(b.excursion)) lista.push(excPorId(b.excursion));
        html += '<fieldset class="campo"><legend class="etiqueta">Excursión o actividad</legend><div class="opciones-exc">';
        lista.forEach(e => {
          html += '<label class="opcion"><input type="radio" name="exc" value="' + esc(e.id) + '"' + (b.excursion === e.id ? ' checked' : '') + '>' +
            '<span><strong>🚌 ' + esc(e.nombre || 'Excursión') + '</strong><small>' + esc((e.grupos || []).map(textoGrupoSalida).join(', ') + ' · ' + textoSesiones(e) + ' · ' + textoFechas(e)) + '</small></span></label>';
        });
        html += '<label class="opcion"><input type="radio" name="exc" value="nueva"' + (b.excursion === 'nueva' ? ' checked' : '') + '><span><strong>＋ Nueva excursión</strong>' +
          (lista.length ? '<small>Si ya existe la de su grupo, elígela arriba</small>' : '') + '</span></label></div></fieldset>';
        if (b.excursion === 'nueva') html += excEditorHTML(b.exc);
      }
      html += '<label class="campo"><span class="etiqueta">Nota (opcional)</span><input class="entrada" data-campo="nota" value="' + esc(b.nota) + '" placeholder="Ej.: médico, curso, avisó a las 10:00…"></label>';
      html += '</div>' + pieDlg(!!b.id, 'Guardar');
    } else {
      html += cabDlg(b.exc.id ? 'Editar excursión' : 'Nueva excursión') + '<div class="dlg-cuerpo">' + excEditorHTML(b.exc);
      html += '<div class="campo"><span class="etiqueta">Acompañantes (profesores que van)</span><div class="chips">' +
        b.acompanantes.map(p => '<button type="button" class="chip chip-quitar" data-acc="quitar-acomp" data-p="' + esc(p) + '" aria-label="Quitar ' + esc(nombre(p)) + '">' + esc(nombre(p)) + ' ✕</button>').join('') +
        '</div><input id="busca" type="search" class="entrada" placeholder="Añadir acompañante: escribe 2 letras…" autocomplete="off" spellcheck="false" enterkeyhint="go" value="' + esc(b.busca) + '">' +
        '<ul id="resultados" class="resultados">' + resultadosHTML(b.busca, b.acompanantes) + '</ul></div>';
      html += '</div>' + pieDlg(!!b.exc.id, 'Guardar excursión');
    }
    f.innerHTML = html;
  }

  function cabDlg(t) {
    return '<header class="dlg-cab"><h2 id="dlg-titulo">' + esc(t) + '</h2><button type="button" class="btn btn-icono" data-acc="cerrar" aria-label="Cerrar">✕</button></header>';
  }
  function pieDlg(editando, textoGuardar) {
    return '<footer class="dlg-pie">' + (editando ? '<button type="button" class="btn peligro" data-acc="borrar">Borrar</button>' : '') +
      '<span class="espacio"></span><button type="button" class="btn" data-acc="cerrar">Cancelar</button>' +
      '<button type="button" class="btn primario" data-acc="guardar">' + esc(textoGuardar) + '</button></footer>';
  }

  function excEditorHTML(e) {
    const sel = new Map((e.grupos || []).map(x => [x.grupo, x.asig]));
    let html = '<label class="campo"><span class="etiqueta">Nombre o destino</span><input class="entrada" data-campo="exc.nombre" value="' + esc(e.nombre) + '" placeholder="Ej.: Museo de Ciencias"></label>';
    html += '<fieldset class="campo"><legend class="etiqueta">Grupos que salen</legend><div class="chips">' +
      idx.grupoIds.map(g => '<button type="button" class="chip" data-acc="exc-grupo" data-g="' + esc(g) + '" aria-pressed="' + sel.has(g) + '">' + esc(g) + '</button>').join('') + '</div>';
    (e.grupos || []).forEach(x => {
      const partes = idx.partes[x.grupo] || [];
      if (!partes.length) return;
      html += '<label class="parte-grupo"><span>' + esc(x.grupo) + ':</span><select class="entrada" data-acc="exc-parte" data-g="' + esc(x.grupo) + '">' +
        '<option value="">Grupo completo</option>' + partes.map(a => '<option value="' + esc(a) + '"' + (x.asig === a ? ' selected' : '') + '>Solo los de ' + esc(a) + '</option>').join('') + '</select></label>';
    });
    html += '</fieldset>';
    html += horasHTML(e, 'e') + recreoHTML(e, 'e', null) + fechasHTML(e, 'e');
    html += '<label class="campo"><span class="etiqueta">Nota de la excursión (opcional)</span><input class="entrada" data-campo="exc.nota" value="' + esc(e.nota || '') + '"></label>';
    return html;
  }

  function horasHTML(obj, quien) {
    const todo = obj.sesiones === 'todo' || !obj.sesiones;
    return '<fieldset class="campo"><legend class="etiqueta">Horas</legend><div class="chips horas">' +
      '<button type="button" class="chip" data-acc="hora" data-q="' + quien + '" data-v="todo" aria-pressed="' + todo + '">Día completo</button>' +
      idx.numSesiones.map(n => '<button type="button" class="chip" data-acc="hora" data-q="' + quien + '" data-v="' + n + '" aria-pressed="' + (!todo && obj.sesiones.includes(n)) + '">' + ordinal(n) + '</button>').join('') +
      '</div></fieldset>';
  }

  function recreoHTML(obj, quien, prof) {
    let info = '';
    if (prof) {
      const dias = M.DIAS.filter(d => Object.values(idx.recreoGuardias[d] || {}).includes(prof))
        .map(d => M.NOMBRE_DIA[d].toLowerCase() + ' (' + Object.entries(idx.recreoGuardias[d]).find(([, p]) => p === prof)[0] + ')');
      info = dias.length ? '<small>Tiene guardia de recreo: ' + esc(dias.join(', ')) + '</small>' : '<small>No tiene guardias de recreo</small>';
    }
    return '<label class="campo check"><input type="checkbox" data-acc="recreo" data-q="' + quien + '"' + (obj.recreo ? ' checked' : '') + '>' +
      '<span>Incluye el recreo ' + (quien === 'e' ? '(los acompañantes no hacen su guardia de recreo)' : '(no hace su guardia de recreo)') + info + '</span></label>';
  }

  function fechasHTML(obj, quien) {
    return '<div class="campo fechas"><label><span class="etiqueta">Desde</span><input type="date" class="entrada" data-acc="desde" data-q="' + quien + '" value="' + obj.desde + '"></label>' +
      '<label><span class="etiqueta">Hasta</span><input type="date" class="entrada" data-acc="hasta" data-q="' + quien + '" value="' + obj.hasta + '"></label></div>';
  }

  function miniHorarioHTML(p, dia) {
    if (!dia) return '';
    const items = idx.numSesiones.map(n => {
      const t = M.tarea(idx, p, dia + n);
      const cls = !t ? 'libre' : t.tipo === 'clase' ? 'clase' : 'nivel-' + (M.nivelDeTarea(t) || 'ULT');
      return '<li class="' + cls + '"><b>' + ordinal(n) + '</b> ' + esc(t ? (t.tipo === 'clase' ? t.asig + ' ' + (t.grupos || []).join('+') : M.etiquetaTarea(t)) : 'libre') + '</li>';
    });
    return '<ul class="mini-horario" aria-label="Horario del ' + esc(M.NOMBRE_DIA[dia]) + '">' + items.join('') + '</ul>';
  }

  function buscarProfes(q, excluir) {
    const t = norm(q).trim();
    if (t.length < 2) return [];
    const palabras = t.split(/\s+/);
    const res = [];
    idx.profIds.forEach((p, orden) => {
      if (excluir.includes(p)) return;
      const txt = norm(idx.profesores[p].nombre || '');
      const trozos = txt.split(/[\s,]+/).filter(Boolean);
      if (!palabras.every(w => txt.includes(w) || norm(p).startsWith(w))) return;
      // Puntuación: código exacto > empieza por > alguna palabra empieza por > contiene
      let punt = 3;
      if (norm(p) === t) punt = 0;
      else if (txt.startsWith(palabras[0])) punt = 1;
      else if (palabras.every(w => trozos.some(x => x.startsWith(w)))) punt = 2;
      res.push({ p, punt, orden });
    });
    return res.sort((a, b) => a.punt - b.punt || a.orden - b.orden).slice(0, 8).map(x => x.p);
  }

  function resultadosHTML(q, excluir) {
    if (norm(q).trim().length < 2) return '';
    const res = buscarProfes(q, excluir);
    if (!res.length) return '<li class="sin-res">Sin coincidencias</li>';
    const ctx = ui.resultado ? ui.resultado.ctx : null;
    return res.map((p, i) => {
      const ya = ctx && ctx.ausencias.some(x => x.prof === p);
      return '<li><button type="button" class="resultado' + (i === 0 ? ' primero' : '') + '" data-acc="elegir-prof" data-p="' + esc(p) + '">' +
        esc(idx.profesores[p].nombre || p) + ' <small>' + esc(p) + (ya ? ' · ya ausente este día' : '') + '</small></button></li>';
    }).join('');
  }

  function objDe(q) { return q === 'e' ? ui.borrador.exc : ui.borrador; }

  function cambiarHora(q, v) {
    const o = objDe(q);
    if (v === 'todo') o.sesiones = 'todo';
    else {
      const n = Number(v);
      let s = o.sesiones === 'todo' ? [] : o.sesiones.slice();
      s = s.includes(n) ? s.filter(x => x !== n) : s.concat(n).sort((a, b) => a - b);
      o.sesiones = (!s.length || s.length === idx.numSesiones.length) ? 'todo' : s;
    }
    o.recreo = o.sesiones === 'todo' || (o.sesiones.includes(3) && o.sesiones.includes(4));
    renderDialogo();
  }

  function guardarDialogo() {
    const b = ui.borrador;
    if (b.modo === 'ausencia') {
      if (!b.prof) { toast('Elige el profesor o profesora.'); const i = $('#busca'); if (i) i.focus(); return; }
      let a;
      if (b.tipo === 'solo') {
        if (b.hasta < b.desde) { toast('La fecha «hasta» es anterior a «desde».'); return; }
        a = { id: b.id || nuevoId(), prof: b.prof, tipo: 'solo', excursion: null, sesiones: b.sesiones, recreo: b.recreo, desde: b.desde, hasta: b.hasta, nota: b.nota.trim() };
      } else {
        let excId = b.excursion;
        if (!excId) { toast('Elige la excursión o crea una nueva.'); return; }
        if (excId === 'nueva') {
          if (!b.exc.grupos.length) { toast('Marca qué grupo o grupos salen.'); return; }
          if (b.exc.hasta < b.exc.desde) { toast('La fecha «hasta» es anterior a «desde».'); return; }
          const e = Object.assign({}, b.exc, { id: nuevoId(), nota: (b.exc.nota || '').trim() });
          estado.excursiones.push(e);
          excId = e.id;
        }
        const e = excPorId(excId);
        a = { id: b.id || nuevoId(), prof: b.prof, tipo: 'excursion', excursion: excId, sesiones: e.sesiones, recreo: e.recreo, desde: e.desde, hasta: e.hasta, nota: b.nota.trim() };
      }
      const i = estado.ausencias.findIndex(x => x.id === a.id);
      if (i >= 0) estado.ausencias[i] = a; else estado.ausencias.push(a);
      toast('Ausencia guardada: ' + nombre(a.prof));
    } else {
      const e = b.exc;
      if (!e.grupos.length) { toast('Marca qué grupo o grupos salen.'); return; }
      if (e.hasta < e.desde) { toast('La fecha «hasta» es anterior a «desde».'); return; }
      e.nota = (e.nota || '').trim();
      if (!e.id) { e.id = nuevoId(); estado.excursiones.push(e); }
      else estado.excursiones = estado.excursiones.map(x => x.id === e.id ? e : x);
      // Sincronizar acompañantes
      estado.ausencias = estado.ausencias.filter(a => !(a.tipo === 'excursion' && a.excursion === e.id && !b.acompanantes.includes(a.prof)));
      b.acompanantes.forEach(p => {
        const a = estado.ausencias.find(x => x.tipo === 'excursion' && x.excursion === e.id && x.prof === p);
        if (!a) estado.ausencias.push({ id: nuevoId(), prof: p, tipo: 'excursion', excursion: e.id, nota: '' });
      });
      sincronizarAusenciasExcursion(e);
      toast('Excursión guardada' + (b.acompanantes.length ? ' con ' + b.acompanantes.length + ' acompañante(s)' : ''));
    }
    guardar();
    $('#dlg').close();
    render();
  }

  /** Copia fechas/horas de la excursión en sus ausencias (para la lista de Ausencias). */
  function sincronizarAusenciasExcursion(e) {
    estado.ausencias.forEach(a => {
      if (a.tipo === 'excursion' && a.excursion === e.id) Object.assign(a, { sesiones: e.sesiones, recreo: e.recreo, desde: e.desde, hasta: e.hasta });
    });
  }

  function borrarDialogo() {
    const b = ui.borrador;
    if (b.modo === 'ausencia') {
      if (!confirm('¿Borrar la ausencia de ' + nombreLargo(b.prof) + '?')) return;
      estado.ausencias = estado.ausencias.filter(a => a.id !== b.id);
      toast('Ausencia borrada');
    } else {
      if (!confirm('¿Borrar la excursión y sus ' + b.acompanantes.length + ' acompañante(s)?')) return;
      borrarExcursion(b.exc.id);
      toast('Excursión borrada');
    }
    guardar();
    $('#dlg').close();
    render();
  }

  function borrarExcursion(id) {
    estado.excursiones = estado.excursiones.filter(e => e.id !== id);
    estado.ausencias = estado.ausencias.filter(a => !(a.tipo === 'excursion' && a.excursion === id));
  }

  // ---------- HORARIOS ----------
  function renderHorarios() {
    const h = ui.horarios;
    if (!h.prof) h.prof = idx.profIds[0];
    if (!h.grupo) h.grupo = idx.grupoIds[0];
    if (!h.dia) h.dia = M.diaDeFecha(ui.fecha) || 'L';
    const diaHoy = M.diaDeFecha(ui.fecha);
    let html = '<div class="seg seg-ancho" role="group" aria-label="Qué consultar">' +
      [['prof', 'Profesor'], ['grupo', 'Grupo'], ['guardias', 'Guardias']].map(([k, t]) =>
        '<button type="button" data-acc="hmodo" data-v="' + k + '" aria-pressed="' + (h.modo === k) + '">' + t + '</button>').join('') + '</div>';
    if (h.modo === 'prof') {
      html += '<label class="campo"><span class="etiqueta">Profesor/a</span><select class="entrada" data-acc="hprof">' +
        idx.profIds.map(p => '<option value="' + esc(p) + '"' + (p === h.prof ? ' selected' : '') + '>' + esc(idx.profesores[p].nombre || p) + '</option>').join('') + '</select></label>';
      const P = idx.profesores[h.prof];
      html += tablaSemanal(diaHoy, (d, s) => {
        if (s.recreo) {
          const z = Object.entries(idx.recreoGuardias[d] || {}).find(([, p]) => p === h.prof);
          return z ? ['nivel-PERM1', 'Guardia recreo<br><small>' + esc(z[0]) + '</small>'] : ['', ''];
        }
        const t = M.tarea(idx, h.prof, d + s.n);
        if (!t) return ['libre', ''];
        if (t.tipo === 'clase') return ['clase', esc(t.asig) + '<br><small>' + esc((t.grupos || []).join(' + ')) + '</small>'];
        return ['nivel-' + (M.nivelDeTarea(t) || 'ULT'), esc(M.TIPO_TEXTO[t.tipo] || t.tipo) + '<br><small>' + esc([t.codigo, t.perm].filter(Boolean).join(' · ')) + '</small>'];
      });
      const horas = Object.entries(idx.horas[h.prof] || {}).sort((a, b) => b[1] - a[1]);
      html += '<p class="info">' + (P.tutor ? '<b>Tutor/a de ' + esc(P.tutor) + '.</b> ' : '') + '<b>Horas semanales por grupo:</b> ' +
        (horas.length ? horas.map(([g, n]) => esc(g) + ' ' + n + ' h').join(' · ') : 'ninguna') + '</p>';
    } else if (h.modo === 'grupo') {
      html += '<label class="campo"><span class="etiqueta">Grupo</span><select class="entrada" data-acc="hgrupo">' +
        idx.grupoIds.map(g => '<option' + (g === h.grupo ? ' selected' : '') + '>' + esc(g) + '</option>').join('') + '</select></label>';
      const G = idx.grupos[h.grupo];
      html += tablaSemanal(diaHoy, (d, s) => {
        if (s.recreo) return ['', ''];
        const lista = (G.horario || {})[d + s.n] || [];
        if (!lista.length) return ['libre', ''];
        return [lista.length > 1 ? 'clase desdoble' : 'clase', lista.map(el => esc(el.asig) + '<br><small>' + esc(nombre(el.prof)) + '</small>').join('<hr>')];
      });
      if (G.tutor) html += '<p class="info"><b>Tutor/a:</b> ' + esc(nombreLargo(G.tutor)) + '</p>';
      if ((idx.partes[h.grupo] || []).length) html += '<p class="info"><b>Optativas / desdobles:</b> ' + esc(idx.partes[h.grupo].join(', ')) + '</p>';
    } else {
      html += '<div class="seg" role="group" aria-label="Día">' + M.DIAS.map(d =>
        '<button type="button" data-acc="hdia" data-v="' + d + '" aria-pressed="' + (h.dia === d) + '">' + M.NOMBRE_DIA[d].slice(0, 3) + '</button>').join('') + '</div>';
      const cols = [['PERM1', 'PERM1'], ['PERM2', 'PERM2'], ['CO', 'Compl.'], ['PERM3', 'PERM3'], ['DI', 'Dirección'], ['ULT', 'Otros cargos']];
      html += '<div class="tabla-scroll"><table class="tabla tabla-guardias"><thead><tr><th>Sesión</th>' + cols.map(c => '<th class="nivel-' + c[0] + '">' + c[1] + '</th>').join('') + '</tr></thead><tbody>';
      idx.sesiones.forEach(s => {
        if (s.recreo) {
          const z = idx.recreoGuardias[h.dia] || {};
          html += '<tr class="fila-recreo"><th>Recreo<br><small>' + esc(s.inicio) + '</small></th><td colspan="' + cols.length + '">' +
            Object.entries(z).map(([zona, p]) => '<b>' + esc(zona) + ':</b> ' + esc(p ? nombre(p) : '—')).join(' · ') + '</td></tr>';
          return;
        }
        const por = {};
        idx.profIds.forEach(p => {
          const t = M.tarea(idx, p, h.dia + s.n);
          const n = M.nivelDeTarea(t);
          if (n) (por[n] = por[n] || []).push(nombre(p) + (n === 'ULT' ? ' (' + (M.TIPO_TEXTO[t.tipo] || t.tipo) + ')' : ''));
        });
        html += '<tr><th>' + ordinal(s.n) + '<br><small>' + esc(s.inicio) + '</small></th>' + cols.map(c => '<td>' + (por[c[0]] || []).map(esc).join('<br>') + '</td>').join('') + '</tr>';
      });
      html += '</tbody></table></div>';
    }
    $('#vista-horarios').innerHTML = html;
  }

  function tablaSemanal(diaHoy, celda) {
    let html = '<div class="tabla-scroll"><table class="tabla tabla-semana"><thead><tr><th></th>' +
      M.DIAS.map(d => '<th' + (d === diaHoy ? ' class="hoy"' : '') + '>' + M.NOMBRE_DIA[d].slice(0, 3) + '</th>').join('') + '</tr></thead><tbody>';
    idx.sesiones.forEach(s => {
      html += '<tr' + (s.recreo ? ' class="fila-recreo"' : '') + '><th>' + (s.recreo ? 'Recreo' : ordinal(s.n)) + '<br><small>' + esc(s.inicio) + '</small></th>' +
        M.DIAS.map(d => { const [c, t] = celda(d, s); return '<td class="' + c + (d === diaHoy ? ' hoy' : '') + '">' + t + '</td>'; }).join('') + '</tr>';
    });
    return html + '</tbody></table></div>';
  }

  // ---------- AUSENCIAS ----------
  function renderAusencias() {
    const hoy = hoyISO();
    const items = [];
    estado.ausencias.filter(a => a.tipo !== 'excursion').forEach(a => items.push({ tipo: 'a', x: a, desde: a.desde, hasta: a.hasta || a.desde }));
    estado.excursiones.forEach(e => items.push({ tipo: 'e', x: e, desde: e.desde, hasta: e.hasta || e.desde }));
    items.sort((p, q) => p.desde.localeCompare(q.desde) || p.hasta.localeCompare(q.hasta));
    const vigentes = items.filter(i => i.hasta >= hoy), pasadas = items.filter(i => i.hasta < hoy);
    let html = '<div class="botones-grandes"><button type="button" class="btn primario" data-acc="nueva-ausencia">＋ Añadir ausencia</button>' +
      '<button type="button" class="btn" data-acc="nueva-excursion">🚌 Excursión</button></div>';
    html += '<h2>En curso y programadas</h2>' + (vigentes.length ? '<ul class="lista-gestion">' + vigentes.map(itemHTML).join('') + '</ul>' : '<p class="vacio">No hay ausencias en curso ni programadas.</p>');
    if (pasadas.length) {
      html += '<h2>Pasadas</h2><ul class="lista-gestion pasadas">' + pasadas.map(itemHTML).join('') + '</ul>' +
        '<button type="button" class="btn" data-acc="borrar-pasadas">Borrar las pasadas</button>';
    }
    html += '<p class="info">Las ausencias se guardan solo en este navegador. No se envía nada a ningún servidor.</p>';
    $('#vista-ausencias').innerHTML = html;

    function itemHTML(i) {
      if (i.tipo === 'a') {
        const a = i.x;
        return '<li><div><strong>' + esc(nombreLargo(a.prof)) + '</strong><span>' + esc(textoFechas(a)) + ' · ' + esc(textoSesiones(a)) + (a.recreo ? ' + recreo' : '') + '</span>' +
          (a.nota ? '<em>' + esc(a.nota) + '</em>' : '') + '</div><div class="acciones">' +
          '<button type="button" class="btn btn-peq" data-acc="ir-fecha" data-f="' + esc(a.desde < hoy && hoy <= (a.hasta || a.desde) ? hoy : a.desde) + '">Ver</button>' +
          '<button type="button" class="btn btn-peq" data-acc="editar-ausencia" data-id="' + esc(a.id) + '">Editar</button>' +
          '<button type="button" class="btn btn-peq peligro" data-acc="borrar-ausencia" data-id="' + esc(a.id) + '">Borrar</button></div></li>';
      }
      const e = i.x;
      const acomp = estado.ausencias.filter(a => a.tipo === 'excursion' && a.excursion === e.id).map(a => nombre(a.prof));
      return '<li><div><strong>🚌 ' + esc(e.nombre || 'Excursión') + '</strong><span>' + esc(textoFechas(e)) + ' · ' + esc(textoSesiones(e)) + ' · ' +
        esc((e.grupos || []).map(textoGrupoSalida).join(', ')) + '</span><span>Acompañantes: ' + esc(acomp.join(', ') || 'ninguno') + '</span></div><div class="acciones">' +
        '<button type="button" class="btn btn-peq" data-acc="ir-fecha" data-f="' + esc(e.desde) + '">Ver</button>' +
        '<button type="button" class="btn btn-peq" data-acc="editar-excursion" data-id="' + esc(e.id) + '">Editar</button>' +
        '<button type="button" class="btn btn-peq peligro" data-acc="borrar-excursion" data-id="' + esc(e.id) + '">Borrar</button></div></li>';
    }
  }

  // ---------- AJUSTES ----------
  function renderAjustes() {
    const aj = ajustes();
    const orden = aj.orden.filter(n => M.NIVELES[n]);
    M.ORDEN_POR_DEFECTO.forEach(n => { if (!orden.includes(n)) orden.push(n); });
    let html = '<h2>Orden de prioridad de los candidatos</h2><p class="info">Arrastra (≡) o usa las flechas. Dentro de cada nivel se ordena por más horas semanales con el grupo' +
      (aj.contador ? ', menos sustituciones hoy' : '') + ' y nombre.</p><ol class="orden" id="orden">' +
      orden.map((n, i) => '<li data-n="' + n + '" class="nivel-' + n + '"><span class="asa" aria-hidden="true">≡</span><span class="muestra nivel-' + n + '"></span><span class="nombre-nivel">' +
        esc(M.NIVELES[n].nombre) + '</span><button type="button" class="btn btn-icono" data-acc="subir" data-i="' + i + '" aria-label="Subir ' + esc(M.NIVELES[n].nombre) + '"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button type="button" class="btn btn-icono" data-acc="bajar" data-i="' + i + '" aria-label="Bajar ' + esc(M.NIVELES[n].nombre) + '"' + (i === orden.length - 1 ? ' disabled' : '') + '>↓</button></li>').join('') +
      '</ol><p class="info fijo"><span class="muestra nivel-ULT"></span> Siempre al final: <b>último recurso</b> (pastoral, calidad, secretaría, orientación, equipo directivo, jefatura…), «Juntar con otro grupo» y «Sin cubrir».</p>';
    html += '<label class="campo check"><input type="checkbox" data-acc="ajuste" data-k="liberadosPrimero"' + (aj.liberadosPrimero ? ' checked' : '') + '>' +
      '<span>Si el ausente va con alumnos, los liberados son la primera opción (antes los que tenían clase con el grupo que se ha ido)</span></label>';
    html += '<label class="campo check"><input type="checkbox" data-acc="ajuste" data-k="contador"' + (aj.contador ? ' checked' : '') + '>' +
      '<span>Contador de sustituciones <small>Desactivado por defecto. Solo cuenta las sustituciones ya asignadas ese mismo día en sesiones anteriores; no se guarda historial.</small></span></label>';
    html += '<button type="button" class="btn" data-acc="orden-defecto">Restaurar orden por defecto</button>';
    html += '<h2>Datos</h2><p class="info">' + (idx.datos.curso ? 'Curso ' + esc(idx.datos.curso) + ' · ' : '') + idx.profIds.length + ' profesores · ' + idx.grupoIds.length + ' grupos' +
      (idx.avisos && idx.avisos.length ? ' · <span class="txt-rojo">' + idx.avisos.length + ' avisos en horarios.json (ver consola)</span>' : '') +
      (idx.datos._nota ? '<br><b>' + esc(idx.datos._nota) + '</b>' : '') + '</p>';
    html += '<p class="info">Se guardan en este navegador (localStorage) solo las ausencias, excursiones, ajustes y las asignaciones de hoy y días futuros. Nada se envía a ningún servidor.</p>';
    html += '<button type="button" class="btn peligro" data-acc="borrar-todo">🗑 Borrar todo</button>';
    $('#vista-ajustes').innerHTML = html;
    activarArrastre();
  }

  function guardarOrden(orden) {
    estado.ajustes = Object.assign(ajustes(), { orden });
    guardar();
    renderAjustes();
  }

  function activarArrastre() {
    const ol = $('#orden');
    let arrastrado = null;
    $$('.asa', ol).forEach(asa => {
      asa.addEventListener('pointerdown', ev => {
        arrastrado = asa.closest('li');
        arrastrado.classList.add('arrastrando');
        asa.setPointerCapture(ev.pointerId);
        ev.preventDefault();
      });
      asa.addEventListener('pointermove', ev => {
        if (!arrastrado) return;
        const bajo = document.elementFromPoint(ev.clientX, ev.clientY);
        const li = bajo && bajo.closest('#orden li');
        if (!li || li === arrastrado) return;
        const r = li.getBoundingClientRect();
        ol.insertBefore(arrastrado, ev.clientY > r.top + r.height / 2 ? li.nextSibling : li);
      });
      const fin = () => {
        if (!arrastrado) return;
        arrastrado.classList.remove('arrastrando');
        arrastrado = null;
        guardarOrden($$('li', ol).map(li => li.dataset.n));
      };
      asa.addEventListener('pointerup', fin);
      asa.addEventListener('pointercancel', fin);
    });
  }

  // ---------- eventos ----------
  function irAFecha(f, avisar) {
    if (!f) return;
    const lab = M.diaLaborable(f, 0);
    if (lab !== f && avisar) toast('Fin de semana: se muestra el ' + fechaLarga(lab).toLowerCase());
    ui.fecha = lab;
    if (ui.tab !== 'hoy') mostrarTab('hoy'); else render();
  }

  function alHacerClic(ev) {
    const el = ev.target.closest('[data-acc]');
    if (!el || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && el.type !== 'button')) return;
    const acc = el.dataset.acc;
    const b = ui.borrador;
    switch (acc) {
      case 'dia': irAFecha(M.diaLaborable(ui.fecha, Number(el.dataset.dir))); break;
      case 'dia-hoy': irAFecha(hoyISO()); break;
      case 'nueva-ausencia': abrirAusencia(null); break;
      case 'nueva-excursion': abrirExcursion(null); break;
      case 'editar-ausencia': abrirAusencia(el.dataset.id); break;
      case 'editar-excursion': abrirExcursion(el.dataset.id); break;
      case 'mas-acompanante': abrirAusencia(null, { excursion: el.dataset.id }); break;
      case 'candado': alternarCandado(el.dataset.key); break;
      case 'copiar': copiarResumen(); break;
      case 'soltar': {
        const g = estado.asignaciones[ui.fecha] || {};
        Object.values(g).forEach(x => { x.fija = false; });
        guardar(); render(); toast('Elecciones soltadas: recalculado'); break;
      }
      case 'cerrar': $('#dlg').close(); break;
      case 'guardar': guardarDialogo(); break;
      case 'borrar': borrarDialogo(); break;
      case 'cambiar-prof': b.prof = null; b.busca = ''; renderDialogo(); $('#busca').focus(); break;
      case 'elegir-prof': {
        if (b.modo === 'ausencia') { b.prof = el.dataset.p; b.busca = ''; renderDialogo(); const g = $('#dlg [data-acc="guardar"]'); if (g) g.focus(); }
        else { b.acompanantes.push(el.dataset.p); b.busca = ''; renderDialogo(); $('#busca').focus(); }
        break;
      }
      case 'quitar-acomp': b.acompanantes = b.acompanantes.filter(p => p !== el.dataset.p); renderDialogo(); break;
      case 'tipo':
        b.tipo = el.dataset.v;
        if (b.tipo === 'excursion' && !b.excursion) {
          const l = excursionesEnFecha(b.desde || ui.fecha);
          b.excursion = l.length === 1 ? l[0].id : 'nueva';
        }
        renderDialogo(); break;
      case 'hora': cambiarHora(el.dataset.q, el.dataset.v); break;
      case 'exc-grupo': {
        const e = b.exc, g = el.dataset.g;
        e.grupos = e.grupos.some(x => x.grupo === g) ? e.grupos.filter(x => x.grupo !== g)
          : e.grupos.concat({ grupo: g, asig: null }).sort((p, q) => idx.grupoIds.indexOf(p.grupo) - idx.grupoIds.indexOf(q.grupo));
        renderDialogo(); break;
      }
      case 'hmodo': ui.horarios.modo = el.dataset.v; renderHorarios(); break;
      case 'hdia': ui.horarios.dia = el.dataset.v; renderHorarios(); break;
      case 'ir-fecha': irAFecha(el.dataset.f); break;
      case 'borrar-ausencia': {
        const a = estado.ausencias.find(x => x.id === el.dataset.id);
        if (a && confirm('¿Borrar la ausencia de ' + nombreLargo(a.prof) + '?')) {
          estado.ausencias = estado.ausencias.filter(x => x.id !== a.id); guardar(); render();
        }
        break;
      }
      case 'borrar-excursion':
        if (confirm('¿Borrar la excursión y sus acompañantes?')) { borrarExcursion(el.dataset.id); guardar(); render(); }
        break;
      case 'borrar-pasadas': {
        const hoy = hoyISO();
        if (!confirm('¿Borrar todas las ausencias y excursiones ya terminadas?')) break;
        estado.excursiones.filter(e => (e.hasta || e.desde) < hoy).forEach(e => borrarExcursion(e.id));
        estado.ausencias = estado.ausencias.filter(a => a.tipo === 'excursion' || (a.hasta || a.desde) >= hoy);
        guardar(); render(); break;
      }
      case 'subir': case 'bajar': {
        const orden = $$('#orden li').map(li => li.dataset.n);
        const i = Number(el.dataset.i), j = acc === 'subir' ? i - 1 : i + 1;
        [orden[i], orden[j]] = [orden[j], orden[i]];
        guardarOrden(orden); break;
      }
      case 'orden-defecto': guardarOrden(M.ORDEN_POR_DEFECTO.slice()); break;
      case 'borrar-todo':
        if (confirm('Se borrarán TODAS las ausencias, excursiones, asignaciones y ajustes guardados en este navegador. ¿Continuar?')) {
          estado = window.Almacen.borrarTodo(); guardar(); render(); toast('Todo borrado');
        }
        break;
    }
  }

  function alCambiar(ev) {
    const el = ev.target;
    const acc = el.dataset && el.dataset.acc;
    const b = ui.borrador;
    if (el.id === 'fecha') { irAFecha(el.value, true); return; }
    if (el.name === 'exc' && b) { b.excursion = el.value; renderDialogo(); return; }
    if (!acc) return;
    switch (acc) {
      case 'elegir': {
        let v = el.value;
        if (v === 'JUNTAR') {
          const b0 = ui.resultado.bloques.find(x => x.huecos.some(h => h.key === el.dataset.key));
          const h = b0.huecos.find(x => x.key === el.dataset.key);
          v = 'JUNTAR:' + (h.juntables[0] || '');
        }
        elegir(el.dataset.key, v); break;
      }
      case 'juntar': elegir(el.dataset.key, 'JUNTAR:' + el.value); break;
      case 'recreo': objDe(el.dataset.q).recreo = el.checked; break;
      case 'desde': case 'hasta': {
        const o = objDe(el.dataset.q);
        if (!el.value) { el.value = o[acc]; break; }
        o[acc] = el.value;
        if (acc === 'desde' && (!o.hasta || o.hasta < o.desde)) o.hasta = o.desde;
        if (acc === 'hasta' && o.hasta < o.desde) o.desde = o.hasta;
        renderDialogo(); break;
      }
      case 'exc-parte': {
        const x = b.exc.grupos.find(g => g.grupo === el.dataset.g);
        if (x) x.asig = el.value || null;
        break;
      }
      case 'hprof': ui.horarios.prof = el.value; renderHorarios(); break;
      case 'hgrupo': ui.horarios.grupo = el.value; renderHorarios(); break;
      case 'ajuste': {
        estado.ajustes = Object.assign(ajustes(), { [el.dataset.k]: el.checked });
        guardar(); renderAjustes(); break;
      }
    }
  }

  function alEscribir(ev) {
    const el = ev.target;
    const b = ui.borrador;
    if (!b) return;
    if (el.id === 'busca') {
      b.busca = el.value;
      $('#resultados').innerHTML = resultadosHTML(el.value, b.modo === 'ausencia' ? [] : b.acompanantes);
      return;
    }
    const campo = el.dataset && el.dataset.campo;
    if (campo === 'nota') b.nota = el.value;
    else if (campo === 'exc.nombre') b.exc.nombre = el.value;
    else if (campo === 'exc.nota') b.exc.nota = el.value;
  }

  function alTeclear(ev) {
    if (ev.key === 'Enter' && ev.target.id === 'busca') {
      ev.preventDefault();
      const primero = $('#resultados .resultado');
      if (primero) primero.click();
    } else if (ev.key === 'Enter' && ev.target.closest && ev.target.closest('#dlg') && ev.target.tagName === 'INPUT' && ev.target.type !== 'checkbox' && ev.target.type !== 'radio') {
      ev.preventDefault();
      guardarDialogo();
    }
  }

  document.addEventListener('DOMContentLoaded', iniciar);
})();
