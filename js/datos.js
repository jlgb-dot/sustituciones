/*
 * datos.js — Carga de data/horarios.json y comprobaciones básicas.
 */
(function (root) {
  'use strict';

  function validar(d) {
    const avisos = [];
    if (!d || typeof d !== 'object') throw new Error('horarios.json no contiene un objeto JSON.');
    if (!d.grupos || !Object.keys(d.grupos).length) throw new Error('horarios.json no tiene "grupos".');
    if (!d.profesores || !Object.keys(d.profesores).length) throw new Error('horarios.json no tiene "profesores".');
    Object.entries(d.grupos).forEach(([g, G]) => {
      Object.entries((G && G.horario) || {}).forEach(([f, lista]) => {
        (lista || []).forEach(el => {
          if (el && el.prof && !d.profesores[el.prof]) avisos.push('El grupo ' + g + ' (' + f + ') cita al profesor desconocido "' + el.prof + '".');
        });
      });
    });
    Object.entries((d.recreo && d.recreo.guardias) || {}).forEach(([dia, zonas]) => {
      Object.entries(zonas || {}).forEach(([z, p]) => {
        if (p && !d.profesores[p]) avisos.push('Guardia de recreo ' + dia + ' ' + z + ': profesor desconocido "' + p + '".');
      });
    });
    return avisos;
  }

  async function cargar(url) {
    const r = await fetch(url || 'data/horarios.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('No se pudo leer ' + (url || 'data/horarios.json') + ' (HTTP ' + r.status + ').');
    const datos = await r.json();
    const avisos = validar(datos);
    if (avisos.length) console.warn('Avisos en horarios.json:\n' + avisos.join('\n'));
    const idx = root.Motor.preparar(datos);
    idx.avisos = avisos;
    return idx;
  }

  root.Datos = { cargar, validar };
})(typeof self !== 'undefined' ? self : this);
