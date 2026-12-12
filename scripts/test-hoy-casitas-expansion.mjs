import assert from "node:assert/strict";
import {
  HOY_GRUPO_CHIP_LIMITE,
  alternarExpansionGrupo,
  casitasAlcanzablesHoy,
  chipsVisiblesGrupo,
  conteoEncabezadoGrupo,
  etiquetaExpansionGrupo,
  grupoMuestraExpansion,
  vistaExpansionGrupo,
  vistasTableroHoy,
} from "../src/lib/hoy-casitas-expansion.ts";
import { contarCasitasHoy } from "../src/lib/revisiones-display.ts";

function chip(casita, tone = "teal") {
  return {
    row: { id: `rev-${casita}`, casita: String(casita) },
    casita: String(casita),
    tone,
  };
}

function grupo({ id, label, tone = "sage", n = 0, casitas, sections }) {
  const rows = casitas
    ? casitas.map((numero) => chip(numero, tone))
    : Array.from({ length: n }, (_, index) => chip(`${id}-${index + 1}`, tone));
  return {
    id,
    label,
    tone,
    rows,
    ...(sections ? { sections } : {}),
  };
}

function vistaDe(tablero, id, expandidoPorId) {
  const vista = vistasTableroHoy(tablero, expandidoPorId).find((item) => item.id === id);
  assert.ok(vista, `falta el grupo ${id}`);
  return vista;
}

const ocupacionScreenshot = grupo({
  id: "ocupacion",
  label: "En ocupación",
  tone: "teal",
  n: 14,
  sections: [
    grupo({
      id: "pendiente_guardar",
      label: "Pendiente de Guardar",
      tone: "amber",
      casitas: ["20", "21", "22"],
    }),
  ],
});

const tableroRico = [
  grupo({ id: "check_in_hoy", label: "Check in de hoy", tone: "sage", n: 15 }),
  ocupacionScreenshot,
  grupo({ id: "upsell", label: "Upsell", tone: "blue", n: 15 }),
  grupo({ id: "check_out", label: "Check out", tone: "rose", n: 14 }),
  grupo({ id: "check_in_manana", label: "Check in de mañana", tone: "sage", n: 5 }),
];

const ocupacionNestedOverflow = grupo({
  id: "ocupacion",
  label: "En ocupación",
  tone: "teal",
  n: 14,
  sections: [
    grupo({
      id: "pendiente_guardar",
      label: "Pendiente de Guardar",
      tone: "amber",
      n: 15,
    }),
  ],
});

const tests = [
  {
    name: "el límite visible por defecto es 14",
    run() {
      assert.equal(HOY_GRUPO_CHIP_LIMITE, 14);
    },
  },
  {
    name: "<=14 filas directas no muestra control y deja todas visibles",
    run() {
      for (const n of [0, 1, 6, 7, 8, 12, 13, 14]) {
        assert.equal(grupoMuestraExpansion(n), false, `n=${n}`);
        const filas = Array.from({ length: n }, (_, index) => index + 1);
        assert.deepEqual(chipsVisiblesGrupo(filas, false), filas);
        assert.deepEqual(chipsVisiblesGrupo(filas, true), filas);
      }
    },
  },
  {
    name: "exactamente 14 no trunca ni ofrece Ver todas",
    run() {
      const group = grupo({ id: "check_out", label: "Check out", tone: "rose", n: 14 });
      const vista = vistaExpansionGrupo(group, false);
      assert.equal(vista.encabezado, 14);
      assert.equal(vista.muestraControl, false);
      assert.equal(vista.etiquetaControl, null);
      assert.equal(vista.filasVisibles.length, 14);
    },
  },
  {
    name: "15+ colapsado muestra las primeras 14 y Ver todas",
    run() {
      const group = grupo({ id: "check_in_hoy", label: "Check in de hoy", n: 15 });
      const vista = vistaExpansionGrupo(group, false);
      assert.equal(vista.encabezado, 15);
      assert.equal(vista.muestraControl, true);
      assert.equal(vista.etiquetaControl, "Ver todas");
      assert.deepEqual(
        vista.filasVisibles.map((item) => item.casita),
        group.rows.slice(0, 14).map((item) => item.casita),
      );
      assert.equal(vista.filasVisibles.length, 14);
    },
  },
  {
    name: "15+ expandido muestra TODAS las fichas, sin tope extra, y Ver menos",
    run() {
      const group = grupo({ id: "upsell", label: "Upsell", tone: "blue", n: 50 });
      const vista = vistaExpansionGrupo(group, true);
      assert.equal(vista.encabezado, 50);
      assert.equal(vista.muestraControl, true);
      assert.equal(vista.etiquetaControl, "Ver menos");
      assert.equal(vista.filasVisibles.length, 50);
      assert.equal(vista.filasVisibles[49]?.casita, "upsell-50");
      assert.equal(chipsVisiblesGrupo(group.rows, true).length, 50);
    },
  },
  {
    name: "colapsar vuelve a 14 y a Ver todas, sin perder el total",
    run() {
      const group = grupo({ id: "check_in_hoy", label: "Check in de hoy", n: 15 });
      let expandido = new Set();
      expandido = alternarExpansionGrupo(expandido, "check_in_hoy");
      assert.equal(vistaExpansionGrupo(group, true).filasVisibles.length, 15);
      expandido = alternarExpansionGrupo(expandido, "check_in_hoy");
      assert.equal(expandido.has("check_in_hoy"), false);
      const colapsado = vistaExpansionGrupo(group, false);
      assert.equal(colapsado.filasVisibles.length, 14);
      assert.equal(colapsado.etiquetaControl, "Ver todas");
      assert.equal(colapsado.encabezado, 15);
    },
  },
  {
    name: "ocupación 14 directas + 3 pendientes: encabezado 14, pendiente 3, sin Ver todas en el padre",
    run() {
      const vista = vistaExpansionGrupo(ocupacionScreenshot, false);
      assert.equal(conteoEncabezadoGrupo(ocupacionScreenshot), 14);
      assert.equal(vista.encabezado, 14);
      assert.equal(vista.muestraControl, false);
      assert.equal(vista.filasVisibles.length, 14);
      const nested = vistaExpansionGrupo(ocupacionScreenshot.sections[0], false);
      assert.equal(conteoEncabezadoGrupo(ocupacionScreenshot.sections[0]), 3);
      assert.equal(nested.encabezado, 3);
      assert.equal(nested.muestraControl, false);
      assert.equal(nested.filasVisibles.length, 3);
      assert.equal(contarCasitasHoy([ocupacionScreenshot]), 17);
      assert.deepEqual(
        casitasAlcanzablesHoy([ocupacionScreenshot], new Set()),
        [...ocupacionScreenshot.rows.map((item) => item.casita), "20", "21", "22"],
      );
    },
  },
  {
    name: "el padre no se abre porque el agregado pasa de 14 si la grilla directa no pasa de 14",
    run() {
      const expandido = alternarExpansionGrupo(new Set(), "ocupacion");
      const padre = vistaDe([ocupacionNestedOverflow], "ocupacion", expandido);
      assert.equal(padre.encabezado, 14);
      assert.equal(padre.muestraControl, false);
      assert.equal(padre.filasVisibles.length, 14);
      assert.equal(padre.etiquetaControl, null);
      assert.equal(contarCasitasHoy([ocupacionNestedOverflow]), 29);
    },
  },
  {
    name: "Pendiente de Guardar anidado tiene su propio Ver todas/Ver menos",
    run() {
      let expandido = new Set();
      const colapsado = vistaDe([ocupacionNestedOverflow], "pendiente_guardar", expandido);
      assert.equal(colapsado.muestraControl, true);
      assert.equal(colapsado.filasVisibles.length, 14);
      assert.equal(colapsado.encabezado, 15);

      expandido = alternarExpansionGrupo(expandido, "pendiente_guardar");
      const abierto = vistaDe([ocupacionNestedOverflow], "pendiente_guardar", expandido);
      assert.equal(abierto.etiquetaControl, "Ver menos");
      assert.equal(abierto.filasVisibles.length, 15);

      const padre = vistaDe([ocupacionNestedOverflow], "ocupacion", expandido);
      assert.equal(padre.muestraControl, false);
      assert.equal(padre.filasVisibles.length, 14);
      assert.equal(padre.encabezado, 14);
    },
  },
  {
    name: "hermanos conservan su propio estado de expansión",
    run() {
      let expandido = new Set();
      expandido = alternarExpansionGrupo(expandido, "check_in_hoy");
      const vistas = vistasTableroHoy(tableroRico, expandido);
      const porId = Object.fromEntries(vistas.map((vista) => [vista.id, vista]));

      assert.equal(porId.check_in_hoy.filasVisibles.length, 15);
      assert.equal(porId.check_in_hoy.etiquetaControl, "Ver menos");
      assert.equal(porId.upsell.filasVisibles.length, 14);
      assert.equal(porId.upsell.etiquetaControl, "Ver todas");
      assert.equal(porId.ocupacion.muestraControl, false);
      assert.equal(porId.pendiente_guardar.muestraControl, false);
      assert.equal(porId.check_out.muestraControl, false);
      assert.equal(porId.check_out.filasVisibles.length, 14);
      assert.equal(porId.check_in_manana.filasVisibles.length, 5);

      expandido = alternarExpansionGrupo(expandido, "upsell");
      const despues = vistasTableroHoy(tableroRico, expandido);
      const otra = Object.fromEntries(despues.map((vista) => [vista.id, vista]));
      assert.equal(otra.check_in_hoy.filasVisibles.length, 15);
      assert.equal(otra.upsell.filasVisibles.length, 15);
      assert.equal(otra.upsell.etiquetaControl, "Ver menos");
    },
  },
  {
    name: "expandir no oculta el pendiente anidado ni acopla su control",
    run() {
      const padreGrande = grupo({
        id: "ocupacion",
        label: "En ocupación",
        tone: "teal",
        n: 15,
        sections: [
          grupo({
            id: "pendiente_guardar",
            label: "Pendiente de Guardar",
            tone: "amber",
            n: 15,
          }),
        ],
      });
      let expandido = alternarExpansionGrupo(new Set(), "ocupacion");
      const padre = vistaDe([padreGrande], "ocupacion", expandido);
      const nested = vistaDe([padreGrande], "pendiente_guardar", expandido);
      assert.equal(padre.encabezado, 15);
      assert.equal(padre.filasVisibles.length, 15);
      assert.equal(nested.encabezado, 15);
      assert.equal(nested.filasVisibles.length, 14);
      assert.equal(nested.etiquetaControl, "Ver todas");
      assert.equal(contarCasitasHoy([padreGrande]), 30);
      const alcanzables = casitasAlcanzablesHoy([padreGrande], expandido);
      assert.equal(alcanzables.length, 29);
      assert.ok(alcanzables.includes("pendiente_guardar-14"));
      assert.equal(alcanzables.includes("pendiente_guardar-15"), false);

      expandido = alternarExpansionGrupo(expandido, "pendiente_guardar");
      assert.equal(casitasAlcanzablesHoy([padreGrande], expandido).length, 30);
      assert.ok(casitasAlcanzablesHoy([padreGrande], expandido).includes("pendiente_guardar-15"));
    },
  },
  {
    name: "todas las fichas visibles conservan tono, casita y enlace de detalle",
    run() {
      const group = grupo({ id: "check_in_hoy", label: "Check in de hoy", n: 15 });
      const clicks = [];
      const abrir = (item) => {
        clicks.push({
          casita: item.casita,
          tone: item.tone,
          detalle: Boolean(item.row?.id),
        });
      };
      chipsVisiblesGrupo(group.rows, false).forEach(abrir);
      assert.equal(clicks.length, 14);
      assert.equal(clicks.at(-1)?.casita, "check_in_hoy-14");
      clicks.length = 0;
      chipsVisiblesGrupo(group.rows, true).forEach(abrir);
      assert.equal(clicks.length, 15);
      assert.ok(clicks.every((item) => item.detalle && item.tone === "sage"));
      assert.deepEqual(
        clicks.map((item) => item.casita),
        group.rows.map((item) => item.casita),
      );
    },
  },
  {
    name: "el encabezado cuenta solo las fichas propias, no el recorte visible ni el pendiente",
    run() {
      const group = grupo({
        id: "ocupacion",
        label: "En ocupación",
        tone: "teal",
        n: 15,
        sections: [grupo({ id: "pendiente_guardar", label: "Pendiente de Guardar", n: 4 })],
      });
      const colapsado = vistaExpansionGrupo(group, false);
      const abierto = vistaExpansionGrupo(group, true);
      const nested = vistaExpansionGrupo(group.sections[0], false);
      assert.equal(colapsado.filasVisibles.length, 14);
      assert.equal(abierto.filasVisibles.length, 15);
      assert.equal(colapsado.encabezado, 15);
      assert.equal(abierto.encabezado, 15);
      assert.equal(nested.encabezado, 4);
      assert.equal(contarCasitasHoy([group]), 19);
    },
  },
  {
    name: "tablero 24: ocupación 12, pendiente 3, total global 24 con todas las casitas",
    run() {
      const tablero24 = [
        grupo({ id: "check_in_hoy", label: "Check in de hoy", n: 4 }),
        grupo({
          id: "ocupacion",
          label: "En ocupación",
          tone: "teal",
          n: 12,
          sections: [
            grupo({
              id: "pendiente_guardar",
              label: "Pendiente de Guardar",
              tone: "amber",
              n: 3,
            }),
          ],
        }),
        grupo({ id: "upsell", label: "Upsell", tone: "blue", n: 2 }),
        grupo({ id: "check_out", label: "Check out", tone: "rose", n: 2 }),
        grupo({ id: "check_in_manana", label: "Check in de mañana", n: 1 }),
      ];
      const vistas = vistasTableroHoy(tablero24, new Set());
      const porId = Object.fromEntries(vistas.map((vista) => [vista.id, vista]));
      assert.equal(porId.ocupacion.encabezado, 12);
      assert.equal(porId.ocupacion.filasVisibles.length, 12);
      assert.equal(porId.ocupacion.muestraControl, false);
      assert.equal(porId.pendiente_guardar.encabezado, 3);
      assert.equal(porId.pendiente_guardar.filasVisibles.length, 3);
      assert.equal(porId.pendiente_guardar.muestraControl, false);
      assert.equal(porId.check_in_hoy.encabezado, 4);
      assert.equal(porId.upsell.encabezado, 2);
      assert.equal(porId.check_out.encabezado, 2);
      assert.equal(porId.check_in_manana.encabezado, 1);
      assert.equal(contarCasitasHoy(tablero24), 24);
      assert.equal(casitasAlcanzablesHoy(tablero24, new Set()).length, 24);
    },
  },
  {
    name: "etiquetas en español llano",
    run() {
      assert.equal(etiquetaExpansionGrupo(false), "Ver todas");
      assert.equal(etiquetaExpansionGrupo(true), "Ver menos");
    },
  },
];

let failed = 0;
for (const item of tests) {
  try {
    item.run();
    console.log(`ok  ${item.name}`);
  } catch (error) {
    failed += 1;
    console.error(`not ok  ${item.name}`);
    console.error(error);
  }
}

if (failed) {
  console.error(`\n${failed}/${tests.length} pruebas fallaron`);
  process.exit(1);
}

console.log(`\n${tests.length} pruebas ok`);
