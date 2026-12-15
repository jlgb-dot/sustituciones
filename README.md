# Sustituciones

Aplicación web estática para que Jefatura de Estudios asigne en pocos segundos las sustituciones del profesorado ausente en un centro de ESO y Bachillerato.

- HTML + CSS + JavaScript sin frameworks, sin dependencias y sin paso de compilación.
- Pensada primero para el móvil y también para el portátil. Tiene modo oscuro automático.
- Todo se queda en el navegador: las ausencias se guardan en `localStorage` y **nada se envía a ningún servidor**.

> ⚠️ `data/horarios.json` contiene ahora un **horario ficticio de ejemplo** (nombres y horarios inventados) para poder probar la aplicación. Sustitúyelo por el horario real del centro (ver [Actualizar horarios.json](#actualizar-horariosjson-el-curso-que-viene)).

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | La página. |
| `css/app.css` | Los estilos: diseño mobile-first, modo oscuro y colores por nivel. |
| `js/motor.js` | El **cálculo puro** (huecos, candidatos, orden y asignación óptima). No toca el DOM; se puede probar con Node. |
| `js/datos.js` | Carga y revisa `data/horarios.json`. |
| `js/almacen.js` | El **único** acceso a datos guardados (`load` / `save` / `borrarTodo` sobre `localStorage`). Si algún día se quiere historial, se añade aquí. |
| `js/ui.js` | La interfaz: pantallas, diálogos y eventos. |
| `data/horarios.json` | Los horarios del centro. |
| `tests/motor.test.js` | Pruebas del motor. |

## Cómo se usa

### Pestaña «Hoy»

1. **Fecha**: por defecto es hoy. Si hoy es sábado o domingo, sale el siguiente día lectivo. Las flechas ‹ › saltan los fines de semana.
2. **＋ Añadir ausencia**: escribe 2 letras del nombre o del código y pulsa *Intro* (o toca el nombre). Por defecto la ausencia es «Falta solo» y «Día completo», así que basta con pulsar **Guardar**. Tres ausencias se meten en unos 15 segundos.
   - **Tipo**: «Falta solo» o «Va con alumnos».
   - **Horas**: «Día completo» o las sesiones de 1ª a 6ª que elijas. La casilla **«Incluye el recreo»** decide si se cubre su guardia de recreo. Al elegir las horas se marca sola si la ausencia abarca 3ª y 4ª, y se puede cambiar a mano.
   - **Desde / Hasta**: para bajas de varios días o ausencias programadas. No hay que volver a escribirlas cada día.
   - **Nota** opcional.
   - Al elegir a la persona se ve su horario de ese día.
3. **🚌 Excursión**: se crea una sola vez (grupos que salen, grupo completo o *solo los de* una optativa o desdoble, horas y fechas) y se le añaden los acompañantes que hagan falta. También se puede elegir «Va con alumnos» al añadir una ausencia y apuntarla a una excursión que ya existe, o pulsar **＋ acompañante** en la tarjeta de la excursión.
4. Debajo sale **una tarjeta por sesión** (1ª a 6ª y el recreo) con:
   - **Fuera**: los grupos, o partes de grupo, que están de excursión.
   - **Huecos**: en cada uno hay un desplegable con los candidatos ordenados y el recomendado ya elegido. Bajo el desplegable se ve el detalle del elegido: nivel, horas con el grupo y su tarea a esa hora.
   - **Liberados** (profesores que quedan sin alumnos) y **ausentes sin hueco** (tenían guardia u otro cargo, o sus alumnos también están fuera).
5. **Elegir a mano**: tu elección queda fijada (🔒) y el recálculo la respeta. Si eliges a alguien que ya cubría otro hueco, los dos se intercambian si el otro estaba fijado; si no, el otro hueco se reasigna con el siguiente mejor. Los huecos que cambian se resaltan durante 2 segundos. En el desplegable, quien ya cubre otro hueco aparece con «⇄ … — ya cubre 2ºESO A».
6. El candado 🔒/🔓 fija o suelta una elección. **Quitar fijadas** suelta todas. **Copiar resumen** copia un texto listo para pegar en WhatsApp o en el correo.

**Cambios a mitad del día**: puedes editar una ausencia en cualquier momento, por ejemplo si alguien avisa a las 10:00 o vuelve antes. Al recalcular, las sesiones que ya han terminado (salen como «pasada») conservan su asignación, y las elecciones fijadas también se mantienen.

### Otras pestañas

- **Horarios**: horario semanal de un profesor (con sus horas semanales por grupo y su tutoría) o de un grupo (con sus desdobles y optativas). En «Guardias» se ve quién está de guardia en cada franja de un día, por nivel, y las guardias de recreo por zona.
- **Ausencias**: todas las ausencias y excursiones guardadas (en curso, programadas y pasadas), con *Ver*, *Editar* y *Borrar*, y un botón «Borrar las pasadas».
- **Ajustes**: orden de los niveles (arrastra ≡ o usa ↑ ↓), si los liberados van primero cuando el ausente va con alumnos, el contador de sustituciones y **Borrar todo**.

## Cómo calcula

Para cada sesión del día:

- **A. Grupos fuera**: las entradas de las excursiones activas en esa sesión. Cada entrada es un grupo completo o solo los alumnos de una asignatura (optativa o desdoble).
- **B. Huecos**: por cada ausente con clase en esa sesión.
  - Si todos sus alumnos están fuera, no hay hueco.
  - Si en esa franja el grupo tiene varias asignaturas a la vez (desdoble u optativa), el hueco se marca como *parte del grupo (asignatura)*.
  - En las optativas comunes (4ºESO A+B, 2ºBach A+B) el hueco abarca los dos grupos, salvo el que esté fuera.
  - Si a esa hora tenía guardia u otro cargo, no deja hueco, pero tampoco está disponible.
- **C. Liberados**: profesores presentes cuya clase de esa sesión se queda sin ningún alumno. Si el grupo sale solo en parte, no quedan liberados.
- **D. Disponibles**: los presentes que no están ausentes en esa sesión. Un profesor solo puede cubrir un hueco por sesión.

**Niveles de candidatos** (el orden se cambia en Ajustes):

| Nivel | Quién |
|---|---|
| Liberados | Si el ausente va con alumnos, son la primera opción: antes los que daban clase al grupo que se ha ido (★), luego el resto. Si falta solo, van justo después de PERM1. |
| PERM1 | Guardia de PERM1 |
| PERM2 | Guardia de PERM2 (gu/GU) |
| Complementaria | co/CO, de PERM2 o PERM3 |
| PERM3 | Guardia u otra tarea de PERM3, menos Dirección |
| Dirección | DI |
| Último recurso | Pastoral, calidad, secretaría, orientación, equipo directivo y jefatura (cuando no son de PERM3), más «Juntar con otro grupo» y «Sin cubrir» |

Dentro de cada nivel se ordena por: (1) más horas semanales con ese grupo, (2) menos sustituciones (solo con el contador activado), (3) nombre. Las horas semanales se calculan a partir de `grupos[].horario`.

**Asignación automática**: en cada sesión se usa el algoritmo húngaro, que primero cubre el **máximo de huecos** y, a igualdad, elige los candidatos de mejor nivel y mejor posición. Antes de calcular se respetan las elecciones fijadas y las de las sesiones pasadas. Si no queda nadie disponible, el hueco sale en rojo, «Sin profesor disponible», con las opciones especiales.

**Recreo**: si un ausente tiene guardia de recreo ese día y su ausencia incluye el recreo, se crea un hueco en su zona. Los candidatos son quienes trabajan ese día, no tienen guardia de recreo y no están ausentes en el recreo. Van primero los que están en el centro a 3ª y 4ª.

**Contador**: viene desactivado y no se guarda historial. Si se activa, solo cuenta las sustituciones ya asignadas ese mismo día en sesiones anteriores, para repartir mejor la carga dentro del día.

**Qué se guarda** (en `localStorage`, clave `sustituciones.v1`): las ausencias y excursiones, los ajustes y las asignaciones del día en curso y de los días futuros (para conservar las sesiones pasadas y las fijadas). Las asignaciones de días pasados se borran solas al abrir la aplicación. El botón «Borrar todo» lo elimina todo.

## Probar en local

`fetch` no funciona abriendo el archivo directamente (`file://`). Sírvelo con cualquier servidor estático, por ejemplo:

```bash
python3 -m http.server 8000
```

y abre http://localhost:8000.

Pruebas del motor (Node 18 o posterior, sin instalar nada):

```bash
node tests/motor.test.js
```

Son tres casos: una ausencia sola (orden de niveles y de horas con el grupo), varias ausencias (exclusión mutua, elecciones fijadas, desdoble y recreo) y una excursión (grupos fuera, liberados primero y salida de una parte del grupo).

## Publicar en GitHub Pages

En *Settings → Pages* del repositorio, elige *Deploy from a branch*, la rama `main` y la carpeta `/ (root)`. La página quedará en `https://<usuario>.github.io/sustituciones/`.

> Ojo con la privacidad: una página de GitHub Pages es pública (salvo en GitHub Enterprise con control de acceso), y con ella `data/horarios.json`. Cualquiera que tenga la dirección puede ver los horarios con los nombres del profesorado. Las ausencias, en cambio, no salen nunca del navegador.

## Actualizar horarios.json el curso que viene

Solo hay que reemplazar `data/horarios.json`; el código no cambia. Estructura:

```jsonc
{
  "curso": "2027-2028",                       // opcional, se muestra en la cabecera
  "sesiones": [                               // 6 sesiones + recreo, en orden horario
    { "id": "1", "inicio": "08:15", "fin": "09:15" },
    { "id": "2", "inicio": "09:15", "fin": "10:15" },
    { "id": "3", "inicio": "10:15", "fin": "11:15" },
    { "id": "R", "inicio": "11:15", "fin": "11:45", "recreo": true },
    { "id": "4", "inicio": "11:45", "fin": "12:45" },
    { "id": "5", "inicio": "12:45", "fin": "13:45" },
    { "id": "6", "inicio": "13:45", "fin": "14:45" }
  ],
  "grupos": {
    "2ºESO A": {
      "horario": {                            // franjas L1..V6 (L, M, X, J, V + nº de sesión)
        "L1": [ { "asig": "Matemáticas", "prof": "FER" } ],
        "L2": [ { "asig": "Francés", "prof": "BRA" },          // varios elementos = desdoble u optativa
                { "asig": "Refuerzo", "prof": "FLO" } ]
      }
    }
  },
  "profesores": {
    "FER": {
      "nombre": "Fernández Vela, Miguel",     // «Apellidos, Nombre» (se muestra «Miguel Fernández V.»)
      "tutor": "2ºESO A",                     // o null
      "horario": {
        "L1": { "tipo": "clase", "asig": "Matemáticas", "grupos": ["2ºESO A"] },
        "L2": { "tipo": "guardia", "codigo": "GU", "perm": "PERM1" },
        "L3": { "tipo": "complementaria", "codigo": "co", "perm": "PERM3" },
        "L4": null                            // libre (no está en el centro)
      }
    }
  },
  "permanencias": {                           // opcional: se usa si falta algo en el horario del profesor
    "PERM1": { "L2": [ { "codigo": "GU", "tipo": "guardia", "prof": "FER" } ] },
    "PERM2": {}, "PERM3": {}
  },
  "recreo": {
    "zonas": ["Aseos", "Biblioteca", "Capilla", "Museo"],
    "guardias": { "L": { "Aseos": "FER", "Biblioteca": "BRA", "Capilla": "...", "Museo": "..." }, "M": { } }
  }
}
```

Reglas importantes:

- Las **claves de los profesores** (por ejemplo `FER`) deben ser las mismas en `grupos[].horario[].prof`, en `permanencias` y en `recreo.guardias`.
- Una **optativa común a dos grupos** (4ºESO A/B, 2ºBach A/B) se escribe en el horario de **los dos** grupos, y en el profesor como `"grupos": ["4ºESO A", "4ºESO B"]`.
- `tipo` puede ser `clase`, `guardia`, `complementaria`, `direccion`, `secretaria`, `orientacion`, `pastoral`, `calidad`, `equipo_directivo` o `jefatura`. `perm` puede ser `PERM1`, `PERM2`, `PERM3` o `null`.
  - Una `guardia` sin `perm` cuenta como PERM1.
  - Cualquier cargo con `perm: "PERM3"` (salvo dirección) cuenta como PERM3.
- Las horas semanales con cada grupo **no se escriben**: se calculan solas.
- Si se borra la clave `_nota`, desaparece el aviso de datos de ejemplo en Ajustes.

Después de cambiarlo:

1. Comprueba que el JSON es válido (por ejemplo con `python3 -m json.tool data/horarios.json`).
2. Abre la app en local y mira **Ajustes → Datos**: si hay profesores citados que no existen, se avisa allí y en la consola del navegador.
3. Revisa un par de profesores y grupos en la pestaña **Horarios**.
4. Al empezar el curso, pulsa **Borrar las pasadas** en «Ausencias» (o «Borrar todo» en Ajustes) en cada navegador que se use, porque las claves de los profesores pueden haber cambiado.
