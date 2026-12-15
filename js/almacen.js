/*
 * almacen.js — Único punto de acceso a datos persistentes (localStorage de este navegador).
 * Solo se guardan las ausencias/excursiones introducidas, los ajustes y las asignaciones de los días
 * en curso o futuros (para conservar sesiones pasadas y elecciones fijadas). No se guarda historial.
 * Si en el futuro se quiere historial o contador acumulado, este es el sitio para añadirlo.
 */
(function (root) {
  'use strict';
  const CLAVE = 'sustituciones.v1';

  function vacio() {
    return { version: 1, ausencias: [], excursiones: [], asignaciones: {}, ajustes: null };
  }

  function load() {
    let e = vacio();
    try {
      const txt = root.localStorage && root.localStorage.getItem(CLAVE);
      if (txt) e = Object.assign(vacio(), JSON.parse(txt));
    } catch (err) { console.warn('No se pudo leer el almacenamiento local', err); }
    return e;
  }

  function save(estado) {
    try { root.localStorage && root.localStorage.setItem(CLAVE, JSON.stringify(estado)); return true; }
    catch (err) { console.warn('No se pudo guardar', err); return false; }
  }

  function borrarTodo() {
    try { root.localStorage && root.localStorage.removeItem(CLAVE); } catch (err) { /* nada */ }
    return vacio();
  }

  root.Almacen = { load, save, borrarTodo, vacio };
})(typeof self !== 'undefined' ? self : this);
