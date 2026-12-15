// Pruebas del motor. Ejecutar con:  node tests/motor.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const Motor = require('../js/motor.js');

// Horario mínimo de prueba (solo lunes). Fecha 2026-12-14 = lunes.
const LUNES = '2026-12-14';
function datosPrueba() {
  const clase = (asig, ...grupos) => ({ tipo: 'clase', asig, grupos });
  const g = (tipo, perm, codigo) => ({ tipo, perm, codigo });
  const profesores = {
    A: { nombre: 'Alonso, Ana', horario: { L1: clase('Matemáticas', '1ºESO A'), L2: clase('Matemáticas', '1ºESO A') } },
    B: { nombre: 'Blanco, Berta', horario: { L1: clase('Lengua', '2ºESO A'), L2: clase('Lengua', '3ºESO A') } },
    E: { nombre: 'Esteban, Eva', horario: { L1: g('guardia', 'PERM2', 'gu'), L2: clase('Inglés', '2ºESO A'), L3: clase('Inglés', '2ºESO A') } },
    F: { nombre: 'Flores, Fran', horario: { L1: clase('Francés', '4ºESO A'), L2: g('guardia', 'PERM1', 'GU') } },
    H: { nombre: 'Hidalgo, Hugo', horario: { L1: clase('TIC', '4ºESO A') } },
    G1: { nombre: 'Gil, Gema', horario: { L1: g('guardia', 'PERM1', 'GU'), L3: clase('Matemáticas', '1ºESO A') } },
    G2: { nombre: 'García, Gonzalo', horario: { L1: g('guardia', 'PERM1', 'GU') } },
    C: { nombre: 'Campos, Carla', horario: { L1: g('complementaria', 'PERM3', 'co'), L2: g('complementaria', 'PERM2', 'CO') } },
    D: { nombre: 'Díaz, Dani', horario: { L1: g('direccion', null, 'DI') } },
    P: { nombre: 'Pérez, Pilar', horario: { L1: g('pastoral', null, 'PA'), L2: g('pastoral', null, 'PA') } },
  };
  const grupos = {
    '1ºESO A': { horario: { L1: [{ asig: 'Matemáticas', prof: 'A' }], L2: [{ asig: 'Matemáticas', prof: 'A' }], L3: [{ asig: 'Matemáticas', prof: 'G1' }] } },
    '2ºESO A': { horario: { L1: [{ asig: 'Lengua', prof: 'B' }], L2: [{ asig: 'Inglés', prof: 'E' }], L3: [{ asig: 'Inglés', prof: 'E' }] } },
    '3ºESO A': { horario: { L2: [{ asig: 'Lengua', prof: 'B' }] } },
    '4ºESO A': { horario: { L1: [{ asig: 'Francés', prof: 'F' }, { asig: 'TIC', prof: 'H' }] } },
  };
  return {
    sesiones: [{ id: '1', inicio: '08:15', fin: '09:15' }, { id: '2', inicio: '09:15', fin: '10:15' }, { id: '3', inicio: '10:15', fin: '11:15' },
      { id: 'R', inicio: '11:15', fin: '11:45', recreo: true }, { id: '4', inicio: '11:45', fin: '12:45' }, { id: '5', inicio: '12:45', fin: '13:45' }, { id: '6', inicio: '13:45', fin: '14:45' }],
    grupos, profesores, permanencias: {}, recreo: { zonas: ['Biblioteca'], guardias: { L: { Biblioteca: 'B' } } },
  };
}
const idx = Motor.preparar(datosPrueba());
const solo = (prof, extra) => Object.assign({ id: prof, prof, tipo: 'solo', sesiones: 'todo', recreo: true, desde: LUNES, hasta: LUNES }, extra);
const bloque = (r, n) => r.bloques.find(b => b.id === String(n));

test('1. Una ausencia sola: hueco y candidatos ordenados por nivel y horas con el grupo', () => {
  const r = Motor.calcularDia(idx, { ausencias: [solo('A')], excursiones: [] }, LUNES);
  const s1 = bloque(r, 1);
  assert.equal(s1.huecos.length, 1);
  const h = s1.huecos[0];
  assert.deepEqual(h.grupos, ['1ºESO A']);
  // PERM1: G1 (1 h con 1ºESO A) antes que G2 (0 h); luego PERM2, complementaria, Dirección y último recurso.
  assert.deepEqual(h.candidatos.map(c => c.prof), ['G1', 'G2', 'E', 'C', 'D', 'P']);
  assert.deepEqual(h.candidatos.map(c => c.nivel), ['PERM1', 'PERM1', 'PERM2', 'CO', 'DI', 'ULT']);
  assert.equal(h.candidatos[0].horas, 1);
  assert.equal(s1.asignacion[h.key], 'G1');
  // 2ª sesión: F tiene guardia PERM1.
  assert.equal(bloque(r, 2).asignacion['2|A'], 'F');
});

test('2. Varias ausencias: exclusión mutua y respeto de las elecciones fijadas', () => {
  const estado = { ausencias: [solo('A'), solo('B'), solo('H')], excursiones: [] };
  let r = Motor.calcularDia(idx, estado, LUNES);
  const s1 = bloque(r, 1);
  assert.equal(s1.huecos.length, 3);
  const asignados = Object.values(s1.asignacion);
  assert.equal(new Set(asignados).size, 3, 'nadie cubre dos huecos a la vez');
  assert.deepEqual([...asignados].sort(), ['E', 'G1', 'G2'], 'se usan los mejores niveles disponibles');
  assert.equal(s1.huecos.find(h => h.prof === 'H').parcial, true, 'TIC es parte del grupo (desdoble)');
  // Fijamos a G1 en el hueco de 2ºESO A: el de 1ºESO A se reasigna a otro.
  r = Motor.calcularDia(idx, estado, LUNES, { fijadas: { '1|B': 'G1' } });
  const a = bloque(r, 1).asignacion;
  assert.equal(a['1|B'], 'G1');
  assert.notEqual(a['1|A'], 'G1');
  assert.ok(bloque(r, 1).fijadas.has('1|B'));
  // Recreo: B tiene guardia de recreo en Biblioteca.
  const rec = bloque(r, 'R');
  assert.equal(rec.huecos.length, 1);
  assert.equal(rec.huecos[0].zona, 'Biblioteca');
  assert.ok(rec.asignacion['R|Biblioteca']);
});

test('3. Excursión: grupos fuera, liberados como primera opción y parte de grupo', () => {
  const estado = {
    excursiones: [{ id: 'x1', nombre: 'Museo', grupos: [{ grupo: '2ºESO A', asig: null }, { grupo: '4ºESO A', asig: 'Francés' }], sesiones: [1, 2], recreo: false, desde: LUNES, hasta: LUNES }],
    ausencias: [{ id: 'a1', prof: 'B', tipo: 'excursion', excursion: 'x1' }],
  };
  const r = Motor.calcularDia(idx, estado, LUNES);
  const s1 = bloque(r, 1), s2 = bloque(r, 2);
  // 1ª: B daba clase a 2ºESO A, que está fuera → no hay hueco. F queda liberado (Francés fuera); H no (TIC sigue).
  assert.equal(s1.huecos.length, 0);
  assert.deepEqual(s1.liberados.map(l => l.prof), ['F']);
  // 2ª: B tenía 3ºESO A → hueco. E queda liberado (su 2ºESO A se ha ido con B) y es la primera opción.
  assert.equal(s2.huecos.length, 1);
  const h = s2.huecos[0];
  assert.deepEqual(h.grupos, ['3ºESO A']);
  assert.equal(h.candidatos[0].prof, 'E');
  assert.equal(h.candidatos[0].nivel, 'LIB');
  assert.equal(h.candidatos[0].mismoGrupo, true);
  assert.equal(s2.asignacion[h.key], 'E');
  // Con ausencia "sola", los liberados van justo después de PERM1.
  const r2 = Motor.calcularDia(idx, { excursiones: estado.excursiones, ausencias: [solo('A', { sesiones: [2] })] }, LUNES);
  assert.deepEqual(bloque(r2, 2).huecos[0].candidatos.map(c => c.nivel).slice(0, 3), ['PERM1', 'LIB', 'CO']);
  // Recreo: no se marca recreo en la excursión → no hay hueco de recreo.
  assert.equal(bloque(r, 'R').huecos.length, 0);
});
