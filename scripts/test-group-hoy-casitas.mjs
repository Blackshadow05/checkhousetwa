import assert from "node:assert/strict";
import { casitasSinRevision } from "../src/lib/casitas-sin-revision.ts";
import {
  casitasEnOcupacion,
  groupHoyCasitasConMemo as groupHoyCasitasConMemoReal,
} from "../src/lib/hoy-casitas-board.ts";
import {
  casitasConLlegada,
  casitasConLlegadaHoy,
  casitasConLlegadaManana,
  casitasConSalidaHoy,
  casitasInHouseGuestsDelDia,
  estadiasEnCasa,
} from "../src/lib/operaciones-memo.ts";
import { costaRicaDateTime } from "../src/lib/revision-form.ts";
import {
  INICIO_LIST_LIMIT,
  contarCasitasHoy,
  groupHoyCasitas as groupHoyCasitasReal,
  keepInicioRevisiones,
} from "../src/lib/revisiones-display.ts";

const HOY = "2026-11-05";
const AYER = "2026-11-04";
const MANANA = "2026-11-06";

function revision({
  id,
  casita,
  caja_fuerte,
  created_at,
  pendiente = false,
}) {
  return {
    id,
    casita: String(casita),
    quien_revisa: "Esteban",
    caja_fuerte,
    created_at,
    puertas_ventanas: null,
    chromecast: null,
    binoculares: null,
    trapo_binoculares: null,
    speaker: null,
    usb_speaker: null,
    controles_tv: null,
    secadora: null,
    accesorios_secadora: null,
    steamer: null,
    bolsa_vapor: null,
    plancha_cabello: null,
    bulto: null,
    sombrero: null,
    bolso_yute: null,
    evidencia_01: null,
    evidencia_02: null,
    evidencia_03: null,
    camas_ordenadas: null,
    cola_caballo: null,
    notas: null,
    nota_extra: null,
    room_move: null,
    pendiente,
  };
}

function memoFila({
  casita,
  tipo,
  fecha_memo,
  llegada_fecha = null,
  salida_fecha = null,
}) {
  return {
    casita: String(casita),
    tipo,
    fecha_memo,
    llegada_fecha,
    salida_fecha,
  };
}

// Quien llega hoy y los Check out en Pendiente de Guardar también se copian a
// En ocupación (se prueba aparte, con las funciones reales). Estos helpers
// devuelven la vista sin esas copias para que los tests existentes sigan
// comprobando la ubicación principal de cada casita.
function sinCopiaDeLlegadas(groups) {
  const llegadas = new Set(
    groups
      .filter((item) => item.id === "check_in" || item.id === "check_in_hoy")
      .flatMap((item) => item.rows.map((chip) => chip.casita)),
  );
  const salidasPendientes = new Set(
    groups
      .filter((item) => item.id === "ocupacion")
      .flatMap((item) => item.sections ?? [])
      .filter((section) => section.id === "pendiente_guardar")
      .flatMap((section) => section.rows.filter((chip) => chip.tone === "rose").map((chip) => chip.casita)),
  );
  return groups
    .map((item) =>
      item.id === "ocupacion"
        ? {
            ...item,
            rows: item.rows.filter(
              (chip) => !llegadas.has(chip.casita) && !salidasPendientes.has(chip.casita),
            ),
          }
        : item,
    )
    .filter((item) => item.id !== "ocupacion" || item.rows.length || item.sections?.length);
}

function groupHoyCasitasConMemo(...args) {
  return sinCopiaDeLlegadas(groupHoyCasitasConMemoReal(...args));
}

function agrupar({
  rows,
  today = HOY,
  upsells = [],
  llegadas = null,
  estadias = null,
  inHouseDelDia = null,
  llegadasHoy = null,
  salidasHoy = null,
  llegadasManana = null,
} = {}) {
  return sinCopiaDeLlegadas(agrupar_real({
    rows, today, upsells, llegadas, estadias, inHouseDelDia, llegadasHoy, salidasHoy, llegadasManana,
  }));
}

function agrupar_real({
  rows, today = HOY, upsells = [], llegadas = null, estadias = null, inHouseDelDia = null,
  llegadasHoy = null, salidasHoy = null, llegadasManana = null,
}) {
  return groupHoyCasitasReal(
    rows,
    today,
    upsells,
    llegadas,
    estadias,
    inHouseDelDia,
    llegadasHoy,
    salidasHoy,
    llegadasManana,
  );
}

function grupo(groups, id) {
  return groups.find((item) => item.id === id) ?? null;
}

function chips(groups, id) {
  return (grupo(groups, id)?.rows ?? []).map((chip) => ({
    casita: chip.casita,
    tone: chip.tone,
  }));
}

function seccion(groups, parentId, sectionId) {
  return grupo(groups, parentId)?.sections?.find((item) => item.id === sectionId) ?? null;
}

function chipsSeccion(groups, parentId, sectionId) {
  return (seccion(groups, parentId, sectionId)?.rows ?? []).map((chip) => ({
    casita: chip.casita,
    tone: chip.tone,
  }));
}

function todasLasCasitas(groups) {
  const out = [];
  for (const item of groups) {
    for (const chip of item.rows) out.push(chip.casita);
    for (const nested of item.sections ?? []) {
      for (const chip of nested.rows) out.push(chip.casita);
    }
  }
  return out;
}

function assertSinDuplicados(groups) {
  const casitas = todasLasCasitas(groups);
  assert.deepEqual(casitas, [...new Set(casitas)]);
}

const tests = [
  {
    name: "Upsell con llegada hoy se une a Check in de hoy en azul, sin sección Check in ni duplicados",
    run() {
      const checkInA = revision({
        id: "ci-a",
        casita: "1",
        caja_fuerte: "Check in",
        created_at: `${HOY} 09:00`,
      });
      const checkInB = revision({
        id: "ci-b",
        casita: "44",
        caja_fuerte: "Check in",
        created_at: `${HOY} 10:15`,
      });
      const upsellHoy = revision({
        id: "up-hoy",
        casita: "46",
        caja_fuerte: "Upsell",
        created_at: `${HOY} 11:30`,
      });
      const groups = agrupar({
        rows: [checkInB, checkInA],
        upsells: [upsellHoy],
        llegadas: new Set(["1", "44", "46"]),
        llegadasHoy: new Set(["1", "44", "46"]),
        estadias: new Map(),
        inHouseDelDia: new Set(),
      });

      assert.equal(grupo(groups, "check_in"), null);
      assert.deepEqual(chips(groups, "check_in_hoy"), [
        { casita: "1", tone: "sage" },
        { casita: "44", tone: "sage" },
        { casita: "46", tone: "blue" },
      ]);
      assert.equal(grupo(groups, "upsell"), null);
      assert.equal(grupo(groups, "ocupacion"), null);
      assert.equal(contarCasitasHoy(groups), 3);
      assertSinDuplicados(groups);
    },
  },
  {
    name: "La misma regla no depende de números fijos: cualquier Upsell con llegada hoy va en azul",
    run() {
      const checkIn = revision({
        id: "ci-7",
        casita: "7",
        caja_fuerte: "Check in",
        created_at: `${HOY} 08:00`,
      });
      const upsellA = revision({
        id: "up-18",
        casita: "18",
        caja_fuerte: "Upsell",
        created_at: `${HOY} 08:40`,
      });
      const upsellB = revision({
        id: "up-33",
        casita: "33",
        caja_fuerte: "upsell",
        created_at: `${AYER} 16:00`,
      });
      const groups = agrupar({
        rows: [checkIn],
        upsells: [upsellA, upsellB],
        llegadas: new Set(["7", "18", "33", "50"]),
        llegadasHoy: new Set(["7", "18", "33"]),
        estadias: new Map(),
        inHouseDelDia: new Set(),
      });

      assert.equal(grupo(groups, "check_in"), null);
      assert.deepEqual(chips(groups, "check_in_hoy"), [
        { casita: "7", tone: "sage" },
        { casita: "18", tone: "blue" },
        { casita: "33", tone: "blue" },
      ]);
      assert.equal(grupo(groups, "upsell"), null);
      assertSinDuplicados(groups);
    },
  },
  {
    name: "Upsell con llegada mañana va a Check in de mañana en azul, no a Check in de hoy",
    run() {
      const checkInHoy = revision({
        id: "ci-hoy",
        casita: "12",
        caja_fuerte: "Check in",
        created_at: `${HOY} 09:00`,
      });
      const upsellManana = revision({
        id: "up-manana",
        casita: "21",
        caja_fuerte: "Upsell",
        created_at: `${HOY} 12:00`,
      });
      const groups = agrupar({
        rows: [checkInHoy],
        upsells: [upsellManana],
        llegadas: new Set(["12", "21"]),
        llegadasHoy: new Set(["12"]),
        llegadasManana: new Set(["21"]),
        estadias: new Map(),
        inHouseDelDia: new Set(),
      });

      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "12", tone: "sage" }]);
      assert.deepEqual(chips(groups, "check_in_manana"), [{ casita: "21", tone: "blue" }]);
      assert.equal(grupo(groups, "check_in"), null);
      assert.equal(grupo(groups, "upsell"), null);
      assertSinDuplicados(groups);
    },
  },
  {
    name: "Si ya hay montaje Check in de hoy, el Upsell posterior de esa casita no se duplica",
    run() {
      const checkIn = revision({
        id: "ci-9",
        casita: "9",
        caja_fuerte: "Check inn",
        created_at: `${HOY} 07:30`,
      });
      const upsell = revision({
        id: "up-9",
        casita: "9",
        caja_fuerte: "Upsell",
        created_at: `${HOY} 13:00`,
      });
      const groups = agrupar({
        rows: [checkIn],
        upsells: [upsell],
        llegadas: new Set(["9"]),
        llegadasHoy: new Set(["9"]),
        estadias: new Map(),
        inHouseDelDia: new Set(),
      });

      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "9", tone: "blue" }]);
      assert.equal(grupo(groups, "check_in"), null);
      assert.equal(grupo(groups, "upsell"), null);
      assert.equal(todasLasCasitas(groups).filter((n) => n === "9").length, 1);
    },
  },
  {
    name: "Upsell con llegada hoy también se detecta si viene en las revisiones y no en el arreglo de upsells",
    run() {
      const upsellHoy = revision({
        id: "up-en-rows",
        casita: "17",
        caja_fuerte: "Upsell",
        created_at: `${HOY} 11:00`,
      });
      const groups = agrupar({
        rows: [upsellHoy],
        upsells: [],
        llegadas: new Set(["17"]),
        llegadasHoy: new Set(["17"]),
        estadias: new Map(),
        inHouseDelDia: new Set(),
      });

      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "17", tone: "blue" }]);
      assert.equal(grupo(groups, "check_in"), null);
      assert.equal(grupo(groups, "upsell"), null);
    },
  },
  {
    name: "Upsell In house con llegada hoy va a Check in de hoy azul, no a En ocupación",
    run() {
      const upsell = revision({
        id: "up-inhouse-hoy",
        casita: "30",
        caja_fuerte: "Upsell",
        created_at: `${HOY} 09:00`,
      });
      const groups = agrupar({
        rows: [],
        upsells: [upsell],
        llegadas: new Set(["30"]),
        llegadasHoy: new Set(["30"]),
        estadias: new Map([["30", { llegada: HOY, salida: MANANA }]]),
        inHouseDelDia: new Set(["30"]),
      });

      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "30", tone: "blue" }]);
      assert.equal(grupo(groups, "ocupacion"), null);
      assert.equal(grupo(groups, "check_in"), null);
      assertSinDuplicados(groups);
    },
  },
  {
    name: "Upsell desocupado sin llegada ni salida sigue vigente en azul",
    run() {
      const upsell = revision({
        id: "up-vigente",
        casita: "28",
        caja_fuerte: "Upsell",
        created_at: `${AYER} 18:00`,
      });
      const groups = agrupar({
        rows: [],
        upsells: [upsell],
        llegadas: new Set(["12"]),
        llegadasHoy: new Set(["12"]),
        estadias: new Map(),
        inHouseDelDia: new Set(),
      });

      assert.equal(grupo(groups, "check_in"), null);
      assert.equal(grupo(groups, "check_in_hoy"), null);
      assert.deepEqual(chips(groups, "upsell"), [{ casita: "28", tone: "blue" }]);
      assert.equal(seccion(groups, "ocupacion", "pendiente_guardar"), null);
    },
  },
  {
    name: "Sin tipo de ocupación en el memo, el Upsell sin llegada sigue en vigentes",
    run() {
      const upsell = revision({
        id: "up-vigente-sin-tipo",
        casita: "28",
        caja_fuerte: "Upsell",
        created_at: `${AYER} 18:00`,
      });
      const groups = agrupar({
        rows: [],
        upsells: [upsell],
        llegadas: new Set(["12"]),
        llegadasHoy: new Set(["12"]),
      });

      assert.deepEqual(chips(groups, "upsell"), [{ casita: "28", tone: "blue" }]);
      assert.equal(seccion(groups, "ocupacion", "pendiente_guardar"), null);
    },
  },
  {
    name: "En ocupación exige Check in o Upsell de la estadía actual y no duplica llegadas de hoy",
    run() {
      const checkInHoy = revision({
        id: "ci-hoy-5",
        casita: "5",
        caja_fuerte: "Check in",
        created_at: `${HOY} 09:00`,
      });
      const checkInEstadia = revision({
        id: "ci-estadia-8",
        casita: "8",
        caja_fuerte: "Check in",
        created_at: `${AYER} 11:00`,
      });
      const upsellEstadia = revision({
        id: "up-estadia-14",
        casita: "14",
        caja_fuerte: "Upsell",
        created_at: `${AYER} 15:00`,
      });
      const siDespues = revision({
        id: "si-14",
        casita: "14",
        caja_fuerte: "Si",
        created_at: `${HOY} 08:00`,
      });
      const groups = agrupar({
        rows: [siDespues, checkInHoy, checkInEstadia],
        upsells: [upsellEstadia],
        llegadas: new Set(["5"]),
        llegadasHoy: new Set(["5"]),
        estadias: new Map([
          ["8", { llegada: AYER, salida: MANANA }],
          ["14", { llegada: AYER, salida: MANANA }],
        ]),
        inHouseDelDia: new Set(["8", "14"]),
      });

      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "5", tone: "sage" }]);
      assert.deepEqual(chips(groups, "ocupacion"), [
        { casita: "8", tone: "sage" },
        { casita: "14", tone: "blue" },
      ]);
      assert.equal(grupo(groups, "check_in"), null);
      assertSinDuplicados(groups);
    },
  },
  {
    name: "Pendiente de Guardar: salida de hoy en rojo; el resto amber",
    run() {
      const pendienteSalida = revision({
        id: "pg-salida",
        casita: "21",
        caja_fuerte: "Check in",
        created_at: `${AYER} 10:00`,
      });
      const pendienteOtro = revision({
        id: "pg-otro",
        casita: "16",
        caja_fuerte: "Check in",
        created_at: `${AYER} 12:00`,
      });
      const groups = agrupar({
        rows: [pendienteSalida, pendienteOtro],
        upsells: [],
        llegadas: new Set(["3"]),
        llegadasHoy: new Set(["3"]),
        estadias: new Map(),
        inHouseDelDia: new Set(),
        salidasHoy: new Set(["21"]),
      });

      assert.deepEqual(chipsSeccion(groups, "ocupacion", "pendiente_guardar"), [
        { casita: "16", tone: "amber" },
        { casita: "21", tone: "rose" },
      ]);
      assert.equal(grupo(groups, "check_in_hoy"), null);
    },
  },
  {
    name: "Sin memo, los Check in de hoy van a Check in de hoy y los Upsell siguen vigentes",
    run() {
      const checkIn = revision({
        id: "ci-sin-memo",
        casita: "4",
        caja_fuerte: "Check in",
        created_at: `${HOY} 09:00`,
      });
      const upsell = revision({
        id: "up-sin-memo",
        casita: "11",
        caja_fuerte: "Upsell",
        created_at: `${HOY} 10:00`,
      });
      const groups = agrupar({
        rows: [checkIn],
        upsells: [upsell],
      });

      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "4", tone: "sage" }]);
      assert.equal(grupo(groups, "check_in"), null);
      assert.deepEqual(chips(groups, "upsell"), [{ casita: "11", tone: "blue" }]);
    },
  },
  {
    name: "Montaje de ayer con llegada hoy aparece en Check in de hoy",
    run() {
      const montajeAyer = revision({
        id: "ci-ayer-llegada-hoy",
        casita: "8",
        caja_fuerte: "Check in",
        created_at: `${AYER} 16:40`,
      });
      const groups = agrupar({
        rows: [montajeAyer],
        llegadas: new Set(["8"]),
        llegadasHoy: new Set(["8"]),
        llegadasManana: new Set(),
        estadias: new Map(),
        inHouseDelDia: new Set(),
      });

      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "8", tone: "sage" }]);
      assert.equal(grupo(groups, "check_in_manana"), null);
      assert.equal(grupo(groups, "check_in"), null);
      assert.equal(seccion(groups, "ocupacion", "pendiente_guardar"), null);
    },
  },
  {
    name: "Check in revisado hoy con llegada mañana aparece en Check in de mañana",
    run() {
      const montaje = revision({
        id: "ci-hoy-llegada-manana",
        casita: "15",
        caja_fuerte: "Check in",
        created_at: `${HOY} 17:10`,
      });
      const groups = agrupar({
        rows: [montaje],
        llegadas: new Set(["15"]),
        llegadasHoy: new Set(),
        llegadasManana: new Set(["15"]),
        estadias: new Map(),
        inHouseDelDia: new Set(),
      });

      assert.deepEqual(chips(groups, "check_in_manana"), [{ casita: "15", tone: "sage" }]);
      assert.equal(grupo(groups, "check_in_hoy"), null);
      assert.equal(grupo(groups, "check_in"), null);
    },
  },
  {
    name: "Al cambiar el día, el mismo montaje pasa de Check in de mañana a Check in de hoy",
    run() {
      const montaje = revision({
        id: "ci-rollover",
        casita: "6",
        caja_fuerte: "Check in",
        created_at: `${HOY} 18:00`,
      });
      const manana = agrupar({
        rows: [montaje],
        today: HOY,
        llegadas: new Set(["6"]),
        llegadasHoy: new Set(),
        llegadasManana: new Set(["6"]),
        estadias: new Map(),
        inHouseDelDia: new Set(),
      });
      const diaLlegada = agrupar({
        rows: [montaje],
        today: MANANA,
        llegadas: new Set(["6"]),
        llegadasHoy: new Set(["6"]),
        llegadasManana: new Set(),
        estadias: new Map(),
        inHouseDelDia: new Set(),
      });

      assert.deepEqual(chips(manana, "check_in_manana"), [{ casita: "6", tone: "sage" }]);
      assert.equal(grupo(manana, "check_in_hoy"), null);
      assert.deepEqual(chips(diaLlegada, "check_in_hoy"), [{ casita: "6", tone: "sage" }]);
      assert.equal(grupo(diaLlegada, "check_in_manana"), null);
    },
  },
  {
    name: "Upsell de estadía activa sigue en En ocupación azul y no pasa a pendiente",
    run() {
      const upsell = revision({
        id: "up-ocupacion",
        casita: "19",
        caja_fuerte: "Upsell",
        created_at: `${AYER} 09:00`,
      });
      const groups = agrupar({
        rows: [],
        upsells: [upsell],
        llegadas: new Set(),
        llegadasHoy: new Set(),
        llegadasManana: new Set(),
        estadias: new Map([["19", { llegada: AYER, salida: MANANA }]]),
        inHouseDelDia: new Set(["19"]),
      });

      assert.deepEqual(chips(groups, "ocupacion"), [{ casita: "19", tone: "blue" }]);
      assert.equal(seccion(groups, "ocupacion", "pendiente_guardar"), null);
      assert.equal(grupo(groups, "upsell"), null);
    },
  },
  {
    name: "Upsell con llegada futura no se marca pendiente ni vigente",
    run() {
      const upsell = revision({
        id: "up-futuro",
        casita: "24",
        caja_fuerte: "Upsell",
        created_at: `${AYER} 11:00`,
      });
      const groups = agrupar({
        rows: [],
        upsells: [upsell],
        llegadas: new Set(["24"]),
        llegadasHoy: new Set(),
        llegadasManana: new Set(["24"]),
        estadias: new Map(),
        inHouseDelDia: new Set(),
      });

      assert.deepEqual(chips(groups, "check_in_manana"), [{ casita: "24", tone: "blue" }]);
      assert.equal(grupo(groups, "upsell"), null);
      assert.equal(seccion(groups, "ocupacion", "pendiente_guardar"), null);
    },
  },
  {
    name: "Conteo y deduplicación no se inflan al mezclar hoy, mañana, ocupación y pendiente",
    run() {
      const groups = agrupar({
        rows: [
          revision({ id: "ci-hoy-mix", casita: "3", caja_fuerte: "Check in", created_at: `${AYER} 15:00` }),
          revision({ id: "ci-manana-mix", casita: "5", caja_fuerte: "Check in", created_at: `${HOY} 16:00` }),
          revision({ id: "ci-ocu-mix", casita: "7", caja_fuerte: "Check in", created_at: `${AYER} 10:00` }),
          revision({ id: "pg-mix", casita: "9", caja_fuerte: "Check in", created_at: `${AYER} 08:00` }),
        ],
        upsells: [
          revision({ id: "up-stale-mix", casita: "11", caja_fuerte: "Upsell", created_at: `${AYER} 12:00` }),
        ],
        llegadas: new Set(["3", "5"]),
        llegadasHoy: new Set(["3"]),
        llegadasManana: new Set(["5"]),
        estadias: new Map([["7", { llegada: AYER, salida: MANANA }]]),
        inHouseDelDia: new Set(["7"]),
      });

      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "3", tone: "sage" }]);
      assert.deepEqual(chips(groups, "check_in_manana"), [{ casita: "5", tone: "sage" }]);
      assert.deepEqual(chips(groups, "ocupacion"), [{ casita: "7", tone: "sage" }]);
      assert.deepEqual(chipsSeccion(groups, "ocupacion", "pendiente_guardar"), [
        { casita: "9", tone: "amber" },
      ]);
      assert.deepEqual(chips(groups, "upsell"), [{ casita: "11", tone: "blue" }]);
      assert.equal(contarCasitasHoy(groups), 5);
      assertSinDuplicados(groups);
    },
  },
  {
    name: "llegada_fecha del memo separa hoy y mañana sin números fijos",
    run() {
      const filas = [
        { casita: "2", llegada_fecha: HOY, salida_fecha: MANANA, tipo: "Today's Arrivals", fecha_memo: HOY },
        { casita: "10", llegada_fecha: MANANA, salida_fecha: "2026-11-08", tipo: "Tomorrow's Arrivals", fecha_memo: HOY },
      ];
      assert.deepEqual([...casitasConLlegadaHoy(filas, HOY)], ["2"]);
      assert.deepEqual([...casitasConLlegadaManana(filas, HOY)], ["10"]);
      assert.deepEqual([...casitasConLlegada(filas, HOY)].sort(), ["10", "2"]);
    },
  },
  {
    name: "keepInicioRevisiones conserva el montaje de ayer aunque haya más de 100 filas nuevas",
    run() {
      const montajeAyer = revision({
        id: "keep-ayer",
        casita: "4",
        caja_fuerte: "Check in",
        created_at: `${AYER} 14:00`,
      });
      const recientes = Array.from({ length: INICIO_LIST_LIMIT }, (_, index) =>
        revision({
          id: `keep-nueva-${index}`,
          casita: String(50 + (index % 40)),
          caja_fuerte: "Si",
          created_at: `${HOY} ${String(10 + Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}`,
        }),
      );
      const kept = keepInicioRevisiones([montajeAyer, ...recientes], HOY);
      assert.equal(kept.some((row) => row.id === "keep-ayer"), true);
      assert.equal(kept.length > INICIO_LIST_LIMIT, true);
    },
  },
  {
    name: "keepInicioRevisiones conserva montajes y última revisión confirmada de 60 días y descarta el resto",
    run() {
      const checkIn = revision({ id: "est-in", casita: "49", caja_fuerte: "Check in", created_at: "2026-10-20 18:08" });
      const checkOut = revision({ id: "est-out", casita: "7", caja_fuerte: "Check out", created_at: "2026-10-15 10:00" });
      const upsell = revision({ id: "est-up", casita: "8", caja_fuerte: "Upsell", created_at: "2026-10-10 10:00" });
      const viejo = revision({ id: "est-viejo", casita: "9", caja_fuerte: "Check in", created_at: "2026-08-01 10:00" });
      const ultimaSi = revision({ id: "est-si-ultima", casita: "10", caja_fuerte: "Si", created_at: "2026-10-18 10:00" });
      const ruido = revision({ id: "est-si-vieja", casita: "10", caja_fuerte: "Si", created_at: "2026-10-17 10:00" });
      const ruidoConReciente = revision({ id: "est-si-reemplazada", casita: "20", caja_fuerte: "Si", created_at: "2026-10-18 10:00" });
      const pendiente = revision({ id: "est-pend", casita: "11", caja_fuerte: "Check in", created_at: "2026-10-19 10:00", pendiente: true });
      const recientes = Array.from({ length: INICIO_LIST_LIMIT }, (_, index) =>
        revision({ id: `est-n-${index}`, casita: String(20 + (index % 20)), caja_fuerte: "Si", created_at: `${HOY} 10:${String(index % 60).padStart(2, "0")}` }),
      );
      const ids = new Set(
        keepInicioRevisiones(
          [checkIn, checkOut, upsell, viejo, ultimaSi, ruido, ruidoConReciente, pendiente, ...recientes],
          HOY,
        ).map((row) => row.id),
      );
      for (const id of ["est-in", "est-out", "est-up", "est-si-ultima"]) assert.equal(ids.has(id), true, id);
      for (const id of ["est-viejo", "est-si-vieja", "est-si-reemplazada", "est-pend"]) assert.equal(ids.has(id), false, id);
    },
  },
  {
    name: "Casita con Check in previo y Si / No / Guardar Upsell fuera del top 100 no sale en Pendiente de Guardar",
    run() {
      const hoy = "2026-12-12";
      const memo = [
        memoFila({ casita: "12", tipo: "In house Guests", fecha_memo: hoy, llegada_fecha: "2026-12-10", salida_fecha: "2026-12-15" }),
      ];
      const casita50CheckIn = revision({ id: "c50-ci", casita: "50", caja_fuerte: "Check in", created_at: "2026-12-04 20:51:00" });
      const casita50SiViejo = revision({ id: "c50-si-1", casita: "50", caja_fuerte: "Si", created_at: "2026-12-05 20:25:00" });
      const casita50SiUltimo = revision({ id: "c50-si-2", casita: "50", caja_fuerte: "Si", created_at: "2026-12-06 10:26:00" });
      const casita48CheckIn = revision({ id: "c48-ci", casita: "48", caja_fuerte: "Check in", created_at: "2026-12-03 18:00:00" });
      const casita48No = revision({ id: "c48-no", casita: "48", caja_fuerte: "No", created_at: "2026-12-06 10:00:00" });
      const casita2Upsell = revision({ id: "c2-up", casita: "2", caja_fuerte: "Upsell", created_at: "2026-12-02 15:00:00" });
      const casita2GuardarUpsell = revision({ id: "c2-gu", casita: "2", caja_fuerte: "Guardar Upsell", created_at: "2026-12-06 09:30:00" });
      const casita22BackToBack = revision({ id: "c22-b2b", casita: "22", caja_fuerte: "Back to Back", created_at: "2026-12-05 11:00:00" });
      const recientes = Array.from({ length: INICIO_LIST_LIMIT + 10 }, (_, index) =>
        revision({
          id: `top-${index}`,
          casita: String(10 + (index % 10)),
          caja_fuerte: "Si",
          created_at: `2026-12-11 ${String(10 + Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}:00`,
        }),
      );
      const kept = keepInicioRevisiones(
        [
          casita50CheckIn,
          casita50SiViejo,
          casita50SiUltimo,
          casita48CheckIn,
          casita48No,
          casita2Upsell,
          casita2GuardarUpsell,
          casita22BackToBack,
          ...recientes,
        ],
        hoy,
      );
      const keptIds = new Set(kept.map((row) => row.id));
      assert.equal(keptIds.has("c50-si-2"), true);
      assert.equal(keptIds.has("c50-si-1"), false);
      assert.equal(keptIds.has("c48-no"), true);
      assert.equal(keptIds.has("c2-gu"), true);
      assert.equal(keptIds.has("c22-b2b"), true);

      const groups = groupHoyCasitasConMemo(kept, hoy, [], memo);
      const pendientes = chipsSeccion(groups, "ocupacion", "pendiente_guardar").map((chip) => chip.casita);
      assert.equal(pendientes.includes("50"), false);
      assert.equal(pendientes.includes("48"), false);
      assert.equal(pendientes.includes("2"), false);
      assert.equal(pendientes.includes("22"), true);
      assert.equal(chips(groups, "upsell").some((chip) => chip.casita === "2"), false);
    },
  },
  {
    name: "Una revisión pendiente reciente no desplaza el último Si confirmado fuera del top 100",
    run() {
      const hoy = "2026-12-12";
      const memo = [
        memoFila({ casita: "12", tipo: "In house Guests", fecha_memo: hoy, llegada_fecha: "2026-12-10", salida_fecha: "2026-12-15" }),
      ];
      const checkInViejo = revision({ id: "c50-p-ci", casita: "50", caja_fuerte: "Check in", created_at: "2026-12-04 20:51:00" });
      const siConfirmado = revision({ id: "c50-p-si", casita: "50", caja_fuerte: "Si", created_at: "2026-12-06 10:26:00" });
      const borradorPendiente = revision({ id: "c50-p-pend", casita: "50", caja_fuerte: "—", created_at: "2026-12-12 09:00:00", pendiente: true });
      const recientes = Array.from({ length: INICIO_LIST_LIMIT + 5 }, (_, index) =>
        revision({
          id: `pend-top-${index}`,
          casita: String(10 + (index % 10)),
          caja_fuerte: "Si",
          created_at: `2026-12-11 ${String(10 + Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}:00`,
        }),
      );
      const kept = keepInicioRevisiones([borradorPendiente, checkInViejo, siConfirmado, ...recientes], hoy);
      assert.equal(kept.some((row) => row.id === "c50-p-si"), true);
      const groups = groupHoyCasitasConMemo(kept, hoy, [], memo);
      assert.equal(
        chipsSeccion(groups, "ocupacion", "pendiente_guardar").some((chip) => chip.casita === "50"),
        false,
      );
    },
  },
  {
    name: "En ocupación incluye la casita cuyo Check in quedó fuera de las últimas 100 revisiones",
    run() {
      const llegada = "2026-10-25";
      const salida = "2026-11-12";
      const memo = [
        memoFila({ casita: "49", tipo: "In house Guests", fecha_memo: HOY, llegada_fecha: llegada, salida_fecha: salida }),
      ];
      const checkIn = revision({ id: "oc-49", casita: "49", caja_fuerte: "Check in", created_at: "2026-10-24 18:08" });
      const ruido = Array.from({ length: INICIO_LIST_LIMIT + 20 }, (_, index) =>
        revision({ id: `oc-n-${index}`, casita: String(60 + (index % 20)), caja_fuerte: "Si", created_at: `2026-11-0${1 + (index % 4)} 10:${String(index % 60).padStart(2, "0")}` }),
      );
      const sinConservar = keepInicioRevisiones(ruido, HOY, INICIO_LIST_LIMIT);
      const conservadas = keepInicioRevisiones([checkIn, ...ruido], HOY, INICIO_LIST_LIMIT);
      assert.equal(sinConservar.some((row) => row.id === "oc-49"), false);
      assert.equal(conservadas.some((row) => row.id === "oc-49"), true);
      const groups = groupHoyCasitasConMemo(conservadas, HOY, [], memo);
      const ocupacion = grupo(groups, "ocupacion");
      assert.ok(ocupacion, "falta el grupo ocupacion");
      assert.equal(JSON.stringify(ocupacion).includes('"49"'), true);
    },
  },
  {
    name: "Quien llega hoy aparece en Check in de hoy y también en En ocupación, contado una sola vez",
    run() {
      const checkIn = revision({ id: "lh-ci", casita: "5", caja_fuerte: "Check in", created_at: `${HOY} 09:00` });
      const upsell = revision({ id: "lh-up", casita: "6", caja_fuerte: "Upsell", created_at: `${HOY} 10:00` });
      const enCasa = revision({ id: "lh-en", casita: "7", caja_fuerte: "Check in", created_at: "2026-11-03 10:00" });
      const memo = [
        memoFila({ casita: "5", tipo: "Today's Arrivals", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: "2026-11-08" }),
        memoFila({ casita: "5", tipo: "In house Guests", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: "2026-11-08" }),
        memoFila({ casita: "6", tipo: "Today's Arrivals", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: "2026-11-08" }),
        memoFila({ casita: "6", tipo: "In house Guests", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: "2026-11-08" }),
        memoFila({ casita: "7", tipo: "In house Guests", fecha_memo: HOY, llegada_fecha: "2026-11-04", salida_fecha: "2026-11-09" }),
      ];
      const groups = groupHoyCasitasConMemoReal([checkIn, enCasa], HOY, [upsell], memo);
      assert.deepEqual(chips(groups, "check_in_hoy"), [
        { casita: "5", tone: "sage" },
        { casita: "6", tone: "blue" },
      ]);
      assert.deepEqual(chips(groups, "ocupacion"), [
        { casita: "5", tone: "sage" },
        { casita: "6", tone: "blue" },
        { casita: "7", tone: "sage" },
      ]);
      assert.equal(contarCasitasHoy(groups), 3);
    },
  },
  {
    name: "Llegada de mañana no se copia a En ocupación; salida de hoy en pendiente sí aparece en rojo",
    run() {
      const manana = revision({ id: "lm-ci", casita: "8", caja_fuerte: "Check in", created_at: `${HOY} 09:00` });
      const sale = revision({ id: "lm-out", casita: "9", caja_fuerte: "Check in", created_at: `${HOY} 08:00` });
      const memo = [
        memoFila({ casita: "8", tipo: "Today's Arrivals", fecha_memo: MANANA, llegada_fecha: MANANA, salida_fecha: "2026-11-09" }),
        memoFila({ casita: "9", tipo: "Today's Arrivals", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: HOY }),
        memoFila({ casita: "9", tipo: "Today´s Departure", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: HOY }),
      ];
      const groups = groupHoyCasitasConMemoReal([manana, sale], HOY, [], memo);
      assert.deepEqual(chips(groups, "check_in_manana"), [{ casita: "8", tone: "sage" }]);
      assert.equal(chips(groups, "ocupacion").some((chip) => chip.casita === "8"), false);
      assert.deepEqual(chips(groups, "ocupacion"), [{ casita: "9", tone: "rose" }]);
      assert.deepEqual(chipsSeccion(groups, "ocupacion", "pendiente_guardar"), [
        { casita: "9", tone: "rose" },
      ]);
      assert.equal(contarCasitasHoy(groups), 2);
    },
  },
  {
    name: "Sin memo: el Check in de hoy también se copia a En ocupación",
    run() {
      const checkIn = revision({ id: "sm-ci", casita: "3", caja_fuerte: "Check in", created_at: `${HOY} 09:00` });
      const groups = groupHoyCasitasReal([checkIn], HOY, []);
      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "3", tone: "sage" }]);
      assert.deepEqual(chips(groups, "ocupacion"), [{ casita: "3", tone: "sage" }]);
      assert.equal(contarCasitasHoy(groups), 1);
    },
  },
  {
    name: "Today's Arrivals del memo de mañana no se pierden por filtrar fecha_memo === hoy",
    run() {
      const filas = [
        memoFila({ casita: "13", tipo: "Today's Arrivals", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: MANANA }),
        memoFila({ casita: "13", tipo: "In house Guests", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: MANANA }),
        memoFila({ casita: "1", tipo: "In house Guests", fecha_memo: HOY, llegada_fecha: AYER, salida_fecha: MANANA }),
        memoFila({ casita: "8", tipo: "Today's Arrivals", fecha_memo: MANANA, llegada_fecha: MANANA, salida_fecha: "2026-11-08" }),
        memoFila({ casita: "8", tipo: "In house Guests", fecha_memo: MANANA, llegada_fecha: MANANA, salida_fecha: "2026-11-08" }),
        memoFila({ casita: "16", tipo: "In house Guests", fecha_memo: MANANA, llegada_fecha: HOY, salida_fecha: "2026-11-08" }),
      ];
      assert.deepEqual([...casitasConLlegadaHoy(filas, HOY)].sort(), ["13"]);
      assert.deepEqual([...casitasConLlegadaManana(filas, HOY)].sort(), ["8"]);
      assert.equal(casitasConLlegadaHoy(filas, HOY).has("16"), false);
      assert.equal(casitasConLlegadaManana(filas, HOY).has("16"), false);
    },
  },
  {
    name: "Pipeline de Inicio: montaje el día anterior con Today's Arrivals en el memo de mañana",
    run() {
      const filas = [
        memoFila({ casita: "13", tipo: "Today's Arrivals", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: MANANA }),
        memoFila({ casita: "13", tipo: "In house Guests", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: MANANA }),
        memoFila({ casita: "1", tipo: "In house Guests", fecha_memo: HOY, llegada_fecha: AYER, salida_fecha: MANANA }),
        memoFila({ casita: "45", tipo: "Today´s Departure", fecha_memo: HOY, llegada_fecha: AYER, salida_fecha: HOY }),
        memoFila({ casita: "8", tipo: "Today's Arrivals", fecha_memo: MANANA, llegada_fecha: MANANA, salida_fecha: "2026-11-08" }),
        memoFila({ casita: "27", tipo: "Today's Arrivals", fecha_memo: MANANA, llegada_fecha: MANANA, salida_fecha: "2026-11-10" }),
        memoFila({ casita: "45", tipo: "Today's Arrivals", fecha_memo: MANANA, llegada_fecha: MANANA, salida_fecha: "2026-11-10" }),
        memoFila({ casita: "16", tipo: "In house Guests", fecha_memo: MANANA, llegada_fecha: HOY, salida_fecha: "2026-11-08" }),
      ];
      const rows = [
        revision({ id: "ci-13", casita: "13", caja_fuerte: "Check in", created_at: `${HOY} 10:00` }),
        revision({ id: "ci-8", casita: "8", caja_fuerte: "Check in", created_at: `${HOY} 22:54` }),
        revision({ id: "ci-27", casita: "27", caja_fuerte: "Check in", created_at: `${HOY} 01:12` }),
        revision({ id: "ci-1", casita: "1", caja_fuerte: "Check in", created_at: `${AYER} 09:00` }),
        revision({ id: "ci-16", casita: "16", caja_fuerte: "Check in", created_at: `${AYER} 12:00` }),
      ];
      const upsells = [
        revision({ id: "up-45", casita: "45", caja_fuerte: "Upsell", created_at: `${AYER} 03:24` }),
      ];
      const groups = groupHoyCasitasConMemo(rows, HOY, upsells, filas);

      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "13", tone: "sage" }]);
      assert.deepEqual(chips(groups, "check_in_manana"), [
        { casita: "8", tone: "sage" },
        { casita: "27", tone: "sage" },
      ]);
      assert.deepEqual(chips(groups, "ocupacion"), [{ casita: "1", tone: "sage" }]);
      assert.deepEqual(chipsSeccion(groups, "ocupacion", "pendiente_guardar"), [
        { casita: "16", tone: "amber" },
        { casita: "45", tone: "rose" },
      ]);
      assert.equal(grupo(groups, "check_in"), null);
      assertSinDuplicados(groups);
      assert.equal(contarCasitasHoy(groups), 6);
    },
  },
  {
    name: "El mismo montaje y memo de mañana pasan a Check in de hoy al cambiar el día",
    run() {
      const filas = [
        memoFila({ casita: "8", tipo: "Today's Arrivals", fecha_memo: MANANA, llegada_fecha: MANANA, salida_fecha: "2026-11-08" }),
        memoFila({ casita: "8", tipo: "In house Guests", fecha_memo: MANANA, llegada_fecha: MANANA, salida_fecha: "2026-11-08" }),
      ];
      const rows = [
        revision({ id: "ci-8-rollover", casita: "8", caja_fuerte: "Check in", created_at: `${HOY} 22:54` }),
      ];
      const vispera = groupHoyCasitasConMemo(rows, HOY, [], filas);
      const diaLlegada = groupHoyCasitasConMemo(rows, MANANA, [], filas);

      assert.deepEqual(chips(vispera, "check_in_manana"), [{ casita: "8", tone: "sage" }]);
      assert.equal(grupo(vispera, "check_in_hoy"), null);
      assert.deepEqual(chips(diaLlegada, "check_in_hoy"), [{ casita: "8", tone: "sage" }]);
      assert.equal(grupo(diaLlegada, "check_in_manana"), null);
    },
  },
  {
    name: "Apóstrofe raro de Today's Arrivals y fecha_memo mañana siguen contando como llegada",
    run() {
      const filas = [
        memoFila({ casita: "41", tipo: "Today´s Arrivals", fecha_memo: MANANA, llegada_fecha: MANANA, salida_fecha: "2026-11-10" }),
      ];
      assert.deepEqual([...casitasConLlegadaManana(filas, HOY)], ["41"]);
      const groups = groupHoyCasitasConMemo(
        [revision({ id: "ci-41", casita: "41", caja_fuerte: "Check in", created_at: `${HOY} 21:00` })],
        HOY,
        [],
        filas,
      );
      assert.deepEqual(chips(groups, "check_in_manana"), [{ casita: "41", tone: "sage" }]);
    },
  },
  {
    name: "Pipeline: última revisión Upsell sin ocupación ni salida sigue en Upsells vigentes",
    run() {
      const filas = [
        memoFila({ casita: "13", tipo: "Today's Arrivals", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: MANANA }),
        memoFila({ casita: "13", tipo: "In house Guests", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: MANANA }),
        memoFila({ casita: "1", tipo: "In house Guests", fecha_memo: HOY, llegada_fecha: AYER, salida_fecha: MANANA }),
        memoFila({ casita: "9", tipo: "Today´s Departure", fecha_memo: HOY, llegada_fecha: AYER, salida_fecha: HOY }),
      ];
      const rows = [
        revision({ id: "ci-13-pipe", casita: "13", caja_fuerte: "Check in", created_at: `${HOY} 10:00` }),
        revision({ id: "ci-1-pipe", casita: "1", caja_fuerte: "Check in", created_at: `${AYER} 09:00` }),
        revision({ id: "ci-9-pipe", casita: "9", caja_fuerte: "Check in", created_at: `${AYER} 11:00` }),
      ];
      const upsells = [
        revision({ id: "up-desocupado", casita: "18", caja_fuerte: "Upsell", created_at: `${HOY} 23:23` }),
        revision({ id: "up-salida", casita: "14", caja_fuerte: "Upsell", created_at: `${AYER} 03:24` }),
      ];
      const groups = groupHoyCasitasConMemo(rows, HOY, upsells, [
        ...filas,
        memoFila({ casita: "14", tipo: "Today´s Departure", fecha_memo: HOY, llegada_fecha: AYER, salida_fecha: HOY }),
      ]);

      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "13", tone: "sage" }]);
      assert.deepEqual(chips(groups, "ocupacion"), [{ casita: "1", tone: "sage" }]);
      assert.deepEqual(chips(groups, "upsell"), [{ casita: "18", tone: "blue" }]);
      assert.deepEqual(chipsSeccion(groups, "ocupacion", "pendiente_guardar"), [
        { casita: "9", tone: "rose" },
        { casita: "14", tone: "rose" },
      ]);
      assert.equal(todasLasCasitas(groups).filter((n) => n === "18").length, 1);
      assertSinDuplicados(groups);
    },
  },
  {
    name: "Pipeline: montaje de la víspera pasa a En ocupación al día siguiente de la llegada",
    run() {
      const llegada = "2026-11-09";
      const vispera = "2026-11-08";
      const ocupado = "2026-11-10";
      const salida = "2026-11-13";
      const rows = [
        revision({ id: "ci-38-vispera", casita: "38", caja_fuerte: "Check in", created_at: `${vispera} 23:00` }),
        revision({ id: "co-38-previo", casita: "38", caja_fuerte: "Check out", created_at: `${vispera} 09:42` }),
        revision({ id: "ci-38-previo", casita: "38", caja_fuerte: "Check in", created_at: "2026-11-04 00:49" }),
      ];
      const memoLlegada = [
        memoFila({ casita: "38", tipo: "Today's Arrivals", fecha_memo: llegada, llegada_fecha: llegada, salida_fecha: salida }),
        memoFila({ casita: "38", tipo: "In house Guests", fecha_memo: llegada, llegada_fecha: llegada, salida_fecha: salida }),
      ];
      const memoOcupado = [
        memoFila({ casita: "38", tipo: "In house Guests", fecha_memo: ocupado, llegada_fecha: llegada, salida_fecha: salida }),
      ];
      const diaLlegada = groupHoyCasitasConMemo(rows, llegada, [], memoLlegada);
      const diaOcupado = groupHoyCasitasConMemo(rows, ocupado, [], memoOcupado);

      assert.deepEqual(chips(diaLlegada, "check_in_hoy"), [{ casita: "38", tone: "sage" }]);
      assert.equal(grupo(diaLlegada, "ocupacion"), null);
      assert.deepEqual(chips(diaOcupado, "ocupacion"), [{ casita: "38", tone: "sage" }]);
      assert.equal(grupo(diaOcupado, "check_in_hoy"), null);
      assert.equal(seccion(diaOcupado, "ocupacion", "pendiente_guardar"), null);
      assert.equal(grupo(diaOcupado, "check_in_manana"), null);
    },
  },
  {
    name: "Pipeline: montaje dos días antes de la llegada pasa a En ocupación (casita 33)",
    run() {
      const llegada = "2026-11-10";
      const montaje = "2026-11-08";
      const ocupado = "2026-11-11";
      const salida = "2026-11-13";
      const rows = [
        revision({ id: "ci-33-montaje", casita: "33", caja_fuerte: "Check in", created_at: `${montaje} 23:16` }),
        revision({ id: "co-33-previo", casita: "33", caja_fuerte: "Check out", created_at: `${montaje} 09:32` }),
        revision({ id: "ci-33-previo", casita: "33", caja_fuerte: "Check in", created_at: "2026-11-06 22:54" }),
      ];
      const memoLlegada = [
        memoFila({ casita: "33", tipo: "Today's Arrivals", fecha_memo: llegada, llegada_fecha: llegada, salida_fecha: salida }),
        memoFila({ casita: "33", tipo: "In house Guests", fecha_memo: llegada, llegada_fecha: llegada, salida_fecha: salida }),
      ];
      const memoOcupado = [
        memoFila({ casita: "33", tipo: "In house Guests", fecha_memo: ocupado, llegada_fecha: llegada, salida_fecha: salida }),
      ];
      const diaLlegada = groupHoyCasitasConMemo(rows, llegada, [], memoLlegada);
      const diaOcupado = groupHoyCasitasConMemo(rows, ocupado, [], memoOcupado);

      assert.deepEqual(chips(diaLlegada, "check_in_hoy"), [{ casita: "33", tone: "sage" }]);
      assert.equal(grupo(diaLlegada, "ocupacion"), null);
      assert.deepEqual(chips(diaOcupado, "ocupacion"), [{ casita: "33", tone: "sage" }]);
      assert.equal(grupo(diaOcupado, "check_in_hoy"), null);
      assert.equal(seccion(diaOcupado, "ocupacion", "pendiente_guardar"), null);
      assert.equal(todasLasCasitas(diaOcupado).filter((n) => n === "33").length, 1);
    },
  },
  {
    name: "Sin memo de hoy: ocupación se proyecta del último In house (salida > hoy)",
    run() {
      const filas = [
        memoFila({
          casita: "33",
          tipo: "In house Guests",
          fecha_memo: AYER,
          llegada_fecha: "2026-11-03",
          salida_fecha: MANANA,
        }),
        memoFila({
          casita: "9",
          tipo: "In house Guests",
          fecha_memo: AYER,
          llegada_fecha: "2026-11-02",
          salida_fecha: HOY,
        }),
      ];
      const rows = [
        revision({ id: "ci-33-ayer", casita: "33", caja_fuerte: "Check in", created_at: `${AYER} 23:16` }),
        revision({ id: "ci-9-ayer", casita: "9", caja_fuerte: "Check in", created_at: `${AYER} 10:00` }),
      ];
      const groups = groupHoyCasitasConMemo(rows, HOY, [], filas);

      assert.deepEqual([...estadiasEnCasa(filas, HOY).keys()].sort(), ["33"]);
      assert.deepEqual([...casitasInHouseGuestsDelDia(filas, HOY)].sort(), ["33"]);
      assert.deepEqual([...casitasConSalidaHoy(filas, HOY)].sort(), ["9"]);
      assert.deepEqual(chips(groups, "ocupacion"), [{ casita: "33", tone: "sage" }]);
      assert.deepEqual(chipsSeccion(groups, "ocupacion", "pendiente_guardar"), [
        { casita: "9", tone: "rose" },
      ]);
      assert.equal(grupo(groups, "check_in_hoy"), null);
    },
  },
  {
    name: "Memo de hoy solo llegadas: In house de ayer cubre ocupación; Show Room sin estadía sigue pendiente",
    run() {
      const filas = [
        memoFila({
          casita: "5",
          tipo: "In house Guests",
          fecha_memo: AYER,
          llegada_fecha: "2026-11-03",
          salida_fecha: MANANA,
        }),
        memoFila({
          casita: "10",
          tipo: "In house Guests",
          fecha_memo: AYER,
          llegada_fecha: "2026-11-02",
          salida_fecha: MANANA,
        }),
        memoFila({
          casita: "5",
          tipo: "Today's Arrivals",
          fecha_memo: HOY,
          llegada_fecha: "2026-11-03",
          salida_fecha: MANANA,
        }),
        memoFila({
          casita: "10",
          tipo: "Today's Arrivals",
          fecha_memo: HOY,
          llegada_fecha: "2026-11-02",
          salida_fecha: MANANA,
        }),
        memoFila({
          casita: "13",
          tipo: "Today's Arrivals",
          fecha_memo: HOY,
          llegada_fecha: HOY,
          salida_fecha: MANANA,
        }),
      ];
      const rows = [
        revision({ id: "ci-5-parcial", casita: "5", caja_fuerte: "Check in", created_at: `${AYER} 23:44` }),
        revision({ id: "ci-10-parcial", casita: "10", caja_fuerte: "Check in", created_at: `${AYER} 00:25` }),
        revision({ id: "ci-13-parcial", casita: "13", caja_fuerte: "Check in", created_at: `${HOY} 08:00` }),
        revision({ id: "sr-1-parcial", casita: "1", caja_fuerte: "Show Room", created_at: `${AYER} 10:53` }),
      ];
      const groups = groupHoyCasitasConMemo(rows, HOY, [], filas);

      assert.deepEqual([...estadiasEnCasa(filas, HOY).keys()].sort(), ["10", "5"]);
      assert.deepEqual(chips(groups, "ocupacion"), [
        { casita: "5", tone: "sage" },
        { casita: "10", tone: "sage" },
      ]);
      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "13", tone: "sage" }]);
      assert.deepEqual(chipsSeccion(groups, "ocupacion", "pendiente_guardar"), [
        { casita: "1", tone: "amber" },
      ]);
      assert.equal(todasLasCasitas(groups).filter((n) => n === "5").length, 1);
    },
  },
  {
    name: "Memo de hoy con In house manda: no se proyecta ocupación de ayer",
    run() {
      const filas = [
        memoFila({
          casita: "7",
          tipo: "In house Guests",
          fecha_memo: AYER,
          llegada_fecha: "2026-11-02",
          salida_fecha: MANANA,
        }),
        memoFila({
          casita: "22",
          tipo: "In house Guests",
          fecha_memo: AYER,
          llegada_fecha: "2026-11-01",
          salida_fecha: MANANA,
        }),
        memoFila({
          casita: "7",
          tipo: "In house Guests",
          fecha_memo: HOY,
          llegada_fecha: "2026-11-02",
          salida_fecha: MANANA,
        }),
      ];
      const rows = [
        revision({ id: "ci-7-hoy", casita: "7", caja_fuerte: "Check in", created_at: `${AYER} 09:00` }),
        revision({ id: "ci-22-hoy", casita: "22", caja_fuerte: "Check in", created_at: `${AYER} 11:00` }),
      ];
      const groups = groupHoyCasitasConMemo(rows, HOY, [], filas);

      assert.deepEqual([...estadiasEnCasa(filas, HOY).keys()].sort(), ["7"]);
      assert.deepEqual(chips(groups, "ocupacion"), [{ casita: "7", tone: "sage" }]);
      assert.deepEqual(chipsSeccion(groups, "ocupacion", "pendiente_guardar"), [
        { casita: "22", tone: "amber" },
      ]);
    },
  },
  {
    name: "Memo futuro no sustituye el In house de ayer cuando hoy está vacío",
    run() {
      const filas = [
        memoFila({
          casita: "5",
          tipo: "In house Guests",
          fecha_memo: AYER,
          llegada_fecha: "2026-11-03",
          salida_fecha: MANANA,
        }),
        memoFila({
          casita: "50",
          tipo: "In house Guests",
          fecha_memo: MANANA,
          llegada_fecha: "2026-11-03",
          salida_fecha: "2026-11-10",
        }),
      ];
      const rows = [
        revision({ id: "ci-5-futuro", casita: "5", caja_fuerte: "Check in", created_at: `${AYER} 12:00` }),
        revision({ id: "ci-50-futuro", casita: "50", caja_fuerte: "Check in", created_at: `${AYER} 13:00` }),
      ];
      const groups = groupHoyCasitasConMemo(rows, HOY, [], filas);

      assert.deepEqual([...estadiasEnCasa(filas, HOY).keys()].sort(), ["5"]);
      assert.deepEqual(chips(groups, "ocupacion"), [{ casita: "5", tone: "sage" }]);
      assert.equal(chips(groups, "ocupacion").some((chip) => chip.casita === "50"), false);
    },
  },
  {
    name: "Llegadas mal etiquetadas de hoy (llegada anterior) cubren ocupación si no hay In house previo",
    run() {
      const filas = [
        memoFila({
          casita: "24",
          tipo: "Today's Arrivals",
          fecha_memo: HOY,
          llegada_fecha: AYER,
          salida_fecha: MANANA,
        }),
        memoFila({
          casita: "13",
          tipo: "Today's Arrivals",
          fecha_memo: HOY,
          llegada_fecha: HOY,
          salida_fecha: MANANA,
        }),
      ];
      const rows = [
        revision({ id: "ci-24-tag", casita: "24", caja_fuerte: "Check in", created_at: `${AYER} 22:51` }),
        revision({ id: "ci-13-tag", casita: "13", caja_fuerte: "Check in", created_at: `${HOY} 08:10` }),
      ];
      const groups = groupHoyCasitasConMemo(rows, HOY, [], filas);

      assert.deepEqual([...estadiasEnCasa(filas, HOY).keys()].sort(), ["24"]);
      assert.deepEqual(chips(groups, "ocupacion"), [{ casita: "24", tone: "sage" }]);
      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "13", tone: "sage" }]);
    },
  },
  {
    name: "todayKey Costa Rica: 05:13 CR ya es el 12; de madrugada UTC sigue siendo el 11 en CR",
    run() {
      const cincoTreceCr = new Date("2026-11-12T11:13:00.000Z");
      const ultimoMinutoOnce = new Date("2026-11-12T05:59:59.000Z");
      const medianocheCr = new Date("2026-11-12T06:00:00.000Z");

      assert.equal(costaRicaDateTime(cincoTreceCr).slice(0, 16), "2026-11-12T05:13");
      assert.equal(costaRicaDateTime(ultimoMinutoOnce).slice(0, 16), "2026-11-11T23:59");
      assert.equal(costaRicaDateTime(medianocheCr).slice(0, 16), "2026-11-12T00:00");

      const filas = [
        memoFila({
          casita: "33",
          tipo: "In house Guests",
          fecha_memo: "2026-11-11",
          llegada_fecha: "2026-11-10",
          salida_fecha: "2026-11-13",
        }),
        memoFila({
          casita: "13",
          tipo: "Today's Arrivals",
          fecha_memo: "2026-11-12",
          llegada_fecha: "2026-11-12",
          salida_fecha: "2026-11-14",
        }),
      ];
      const rows = [
        revision({
          id: "ci-33-tz",
          casita: "33",
          caja_fuerte: "Check in",
          created_at: "2026-11-08 23:16",
        }),
        revision({
          id: "ci-13-tz",
          casita: "13",
          caja_fuerte: "Check in",
          created_at: "2026-11-12 08:00",
        }),
      ];
      const hoyCr = costaRicaDateTime(cincoTreceCr).slice(0, 10);
      const groupsCr = groupHoyCasitasConMemo(rows, hoyCr, [], filas);
      assert.equal(hoyCr, "2026-11-12");
      assert.deepEqual(chips(groupsCr, "ocupacion"), [{ casita: "33", tone: "sage" }]);
      assert.deepEqual(chips(groupsCr, "check_in_hoy"), [{ casita: "13", tone: "sage" }]);

      // 23:59 CR del 11 = 05:59 UTC del 12. El tablero usa CR, no el día UTC.
      const hoyAntesMedianoche = costaRicaDateTime(ultimoMinutoOnce).slice(0, 10);
      const hoyUtcEquivocado = ultimoMinutoOnce.toISOString().slice(0, 10);
      assert.equal(hoyAntesMedianoche, "2026-11-11");
      assert.equal(hoyUtcEquivocado, "2026-11-12");
      const groupsAntesMedianoche = groupHoyCasitasConMemo(rows, hoyAntesMedianoche, [], filas);
      assert.deepEqual(chips(groupsAntesMedianoche, "ocupacion"), [{ casita: "33", tone: "sage" }]);
      assert.equal(grupo(groupsAntesMedianoche, "check_in_hoy"), null);
    },
  },
  {
    name: "In house de mañana con llegada reescrita no saca de ocupación a quien ya está en casa",
    run() {
      const hoy = "2026-11-12";
      const ayer = "2026-11-11";
      const manana = "2026-11-13";
      const filas = [
        memoFila({
          casita: "38",
          tipo: "In house Guests",
          fecha_memo: ayer,
          llegada_fecha: "2026-11-09",
          salida_fecha: manana,
        }),
        memoFila({
          casita: "38",
          tipo: "Today's Arrivals",
          fecha_memo: hoy,
          llegada_fecha: "2026-11-09",
          salida_fecha: manana,
        }),
        memoFila({
          casita: "38",
          tipo: "In house Guests",
          fecha_memo: manana,
          llegada_fecha: manana,
          salida_fecha: "2026-11-17",
        }),
        memoFila({
          casita: "21",
          tipo: "In house Guests",
          fecha_memo: ayer,
          llegada_fecha: ayer,
          salida_fecha: manana,
        }),
        memoFila({
          casita: "21",
          tipo: "Today's Arrivals",
          fecha_memo: hoy,
          llegada_fecha: ayer,
          salida_fecha: manana,
        }),
        memoFila({
          casita: "21",
          tipo: "In house Guests",
          fecha_memo: manana,
          llegada_fecha: manana,
          salida_fecha: "2026-11-17",
        }),
        memoFila({
          casita: "13",
          tipo: "Today's Arrivals",
          fecha_memo: hoy,
          llegada_fecha: hoy,
          salida_fecha: "2026-11-16",
        }),
        memoFila({
          casita: "43",
          tipo: "Today's Arrivals",
          fecha_memo: manana,
          llegada_fecha: manana,
          salida_fecha: "2026-11-17",
        }),
      ];
      const rows = [
        revision({ id: "ci-38-casa", casita: "38", caja_fuerte: "Check in", created_at: "2026-11-08 23:00" }),
        revision({ id: "ci-21-casa", casita: "21", caja_fuerte: "Check in", created_at: "2026-11-10 16:21" }),
        revision({ id: "ci-13-casa", casita: "13", caja_fuerte: "Check in", created_at: `${hoy} 08:00` }),
        revision({ id: "ci-43-casa", casita: "43", caja_fuerte: "Check in", created_at: `${hoy} 21:00` }),
      ];
      const groups = groupHoyCasitasConMemo(rows, hoy, [], filas);

      assert.deepEqual([...casitasConLlegadaHoy(filas, hoy)].sort(), ["13"]);
      assert.deepEqual([...casitasConLlegadaManana(filas, hoy)].sort(), ["43"]);
      assert.equal(casitasConLlegadaHoy(filas, hoy).has("21"), false);
      assert.equal(casitasConLlegadaHoy(filas, hoy).has("38"), false);
      assert.equal(casitasConLlegadaManana(filas, hoy).has("21"), false);
      assert.equal(casitasConLlegadaManana(filas, hoy).has("38"), false);
      assert.deepEqual(chips(groups, "ocupacion"), [
        { casita: "21", tone: "sage" },
        { casita: "38", tone: "sage" },
      ]);
      assert.deepEqual(chips(groups, "check_in_hoy"), [{ casita: "13", tone: "sage" }]);
      assert.deepEqual(chips(groups, "check_in_manana"), [{ casita: "43", tone: "sage" }]);
      assert.equal(seccion(groups, "ocupacion", "pendiente_guardar"), null);
    },
  },
  {
    name: "Today's Arrivals de mañana no pisa ocupación si la estadía de hoy cubre el día",
    run() {
      const hoy = "2026-11-12";
      const filas = [
        memoFila({
          casita: "38",
          tipo: "In house Guests",
          fecha_memo: "2026-11-11",
          llegada_fecha: "2026-11-09",
          salida_fecha: "2026-11-13",
        }),
        memoFila({
          casita: "38",
          tipo: "Today's Arrivals",
          fecha_memo: "2026-11-13",
          llegada_fecha: "2026-11-13",
          salida_fecha: "2026-11-17",
        }),
      ];
      const groups = groupHoyCasitasConMemo(
        [revision({ id: "ci-38-btb", casita: "38", caja_fuerte: "Check in", created_at: "2026-11-08 23:00" })],
        hoy,
        [],
        filas,
      );
      assert.equal(casitasConLlegadaManana(filas, hoy).has("38"), false);
      assert.deepEqual(chips(groups, "ocupacion"), [{ casita: "38", tone: "sage" }]);
      assert.equal(grupo(groups, "check_in_manana"), null);
    },
  },
  {
    name: "En ocupación no usa un Check in si hubo Check out antes de la llegada",
    run() {
      const groups = agrupar({
        rows: [
          revision({
            id: "ci-viejo",
            casita: "22",
            caja_fuerte: "Check in",
            created_at: "2026-11-02 22:00",
          }),
          revision({
            id: "co-corte",
            casita: "22",
            caja_fuerte: "Check out",
            created_at: "2026-11-03 10:00",
          }),
        ],
        today: HOY,
        llegadas: new Set(),
        llegadasHoy: new Set(),
        llegadasManana: new Set(),
        estadias: new Map([["22", { llegada: AYER, salida: MANANA }]]),
        inHouseDelDia: new Set(["22"]),
      });

      assert.equal(grupo(groups, "ocupacion"), null);
      assert.equal(seccion(groups, "ocupacion", "pendiente_guardar"), null);
    },
  },
  {
    name: "Back to Back se trata igual que Check in en Inicio (hoy, mañana, ocupación, sin memo y pendiente)",
    run() {
      const btbHoy = revision({ id: "btb-hoy", casita: "20", caja_fuerte: "Back to Back", created_at: `${AYER} 16:17` });
      const btbManana = revision({ id: "btb-man", casita: "25", caja_fuerte: "Back to Back", created_at: `${HOY} 10:00` });
      const btbCasa = revision({ id: "btb-casa", casita: "22", caja_fuerte: "Back to Back", created_at: "2026-11-01 09:31" });
      const siDespues = revision({ id: "si-22", casita: "22", caja_fuerte: "Si", created_at: `${HOY} 08:00` });
      const btbSale = revision({ id: "btb-sale", casita: "43", caja_fuerte: "Back to Back", created_at: `${AYER} 10:56` });
      const btbUpsell = revision({ id: "btb-up", casita: "12", caja_fuerte: "Back to Back", created_at: `${HOY} 08:00` });
      const upsellMisma = revision({ id: "up-12", casita: "12", caja_fuerte: "Upsell", created_at: `${HOY} 11:00` });
      const memo = [
        memoFila({ casita: "20", tipo: "Today's Arrivals", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: "2026-11-10" }),
        memoFila({ casita: "20", tipo: "In house Guests", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: "2026-11-10" }),
        memoFila({ casita: "25", tipo: "Today's Arrivals", fecha_memo: MANANA, llegada_fecha: MANANA, salida_fecha: "2026-11-10" }),
        memoFila({ casita: "22", tipo: "In house Guests", fecha_memo: HOY, llegada_fecha: "2026-11-02", salida_fecha: MANANA }),
        memoFila({ casita: "43", tipo: "Today´s Departure", fecha_memo: HOY, llegada_fecha: AYER, salida_fecha: HOY }),
        memoFila({ casita: "12", tipo: "Today's Arrivals", fecha_memo: HOY, llegada_fecha: HOY, salida_fecha: "2026-11-10" }),
      ];

      const groups = groupHoyCasitasConMemoReal(
        [btbHoy, btbManana, siDespues, btbCasa, btbSale, btbUpsell],
        HOY,
        [upsellMisma],
        memo,
      );
      assert.equal(grupo(groups, "back_to_back"), null);
      assert.deepEqual(chips(groups, "check_in_hoy"), [
        { casita: "12", tone: "blue" },
        { casita: "20", tone: "olive" },
      ]);
      assert.deepEqual(chips(groups, "check_in_manana"), [{ casita: "25", tone: "olive" }]);
      assert.deepEqual(chips(groups, "ocupacion"), [
        { casita: "12", tone: "blue" },
        { casita: "20", tone: "olive" },
        { casita: "22", tone: "olive" },
        { casita: "43", tone: "rose" },
      ]);
      assert.deepEqual(chipsSeccion(groups, "ocupacion", "pendiente_guardar"), [
        { casita: "43", tone: "rose" },
      ]);
      assert.equal(contarCasitasHoy(groups), 5);

      const sinMemo = groupHoyCasitasReal([btbManana], HOY, []);
      assert.equal(grupo(sinMemo, "back_to_back"), null);
      assert.deepEqual(chips(sinMemo, "check_in_hoy"), [{ casita: "25", tone: "olive" }]);
      assert.deepEqual(chips(sinMemo, "ocupacion"), [{ casita: "25", tone: "olive" }]);

      const sinInHouse = agrupar({
        rows: [btbHoy],
        llegadas: new Set(["99"]),
        llegadasHoy: new Set(["99"]),
      });
      assert.equal(grupo(sinInHouse, "back_to_back"), null);
      assert.deepEqual(chipsSeccion(sinInHouse, "ocupacion", "pendiente_guardar"), [
        { casita: "20", tone: "amber" },
      ]);

      const recientes = Array.from({ length: INICIO_LIST_LIMIT + 5 }, (_, index) =>
        revision({
          id: `btb-top-${index}`,
          casita: String(60 + (index % 20)),
          caja_fuerte: "Si",
          created_at: `${HOY} ${String(10 + Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}`,
        }),
      );
      const kept = keepInicioRevisiones([siDespues, btbCasa, ...recientes], HOY);
      assert.equal(kept.some((row) => row.id === "btb-casa"), true);
    },
  },
  {
    name: "Check out en Pendiente de Guardar aparece en En ocupación en rojo y desaparece de ocupación al dejar de estar pendiente",
    run() {
      const enCasa = revision({ id: "co-pg-7", casita: "7", caja_fuerte: "Check in", created_at: `${AYER} 10:00` });
      const saleCheckIn = revision({ id: "co-pg-21", casita: "21", caja_fuerte: "Check in", created_at: `${AYER} 11:00` });
      const saleUpsell = revision({ id: "co-pg-14", casita: "14", caja_fuerte: "Upsell", created_at: `${AYER} 12:00` });
      const saleParaSi = revision({ id: "co-pg-30", casita: "30", caja_fuerte: "Check in", created_at: `${AYER} 13:00` });
      const pendienteAmber = revision({ id: "co-pg-16", casita: "16", caja_fuerte: "Check in", created_at: `${AYER} 14:00` });
      const memo = [
        memoFila({ casita: "7", tipo: "In house Guests", fecha_memo: HOY, llegada_fecha: AYER, salida_fecha: MANANA }),
        memoFila({ casita: "21", tipo: "Today´s Departure", fecha_memo: HOY, llegada_fecha: AYER, salida_fecha: HOY }),
        memoFila({ casita: "14", tipo: "Today´s Departure", fecha_memo: HOY, llegada_fecha: AYER, salida_fecha: HOY }),
        memoFila({ casita: "30", tipo: "Today´s Departure", fecha_memo: HOY, llegada_fecha: AYER, salida_fecha: HOY }),
      ];

      // Mientras siguen en Pendiente de Guardar: los check out (rose) aparecen también en En ocupación en rojo;
      // el pendiente amber (sin salida hoy) NO se copia a En ocupación.
      const antes = groupHoyCasitasConMemoReal(
        [enCasa, saleCheckIn, saleParaSi, pendienteAmber],
        HOY,
        [saleUpsell],
        memo,
      );
      assert.deepEqual(chips(antes, "ocupacion"), [
        { casita: "7", tone: "sage" },
        { casita: "14", tone: "rose" },
        { casita: "21", tone: "rose" },
        { casita: "30", tone: "rose" },
      ]);
      assert.deepEqual(chipsSeccion(antes, "ocupacion", "pendiente_guardar"), [
        { casita: "14", tone: "rose" },
        { casita: "16", tone: "amber" },
        { casita: "21", tone: "rose" },
        { casita: "30", tone: "rose" },
      ]);
      assert.equal(contarCasitasHoy(antes), 5);

      // Cuando dejan de estar en Pendiente de Guardar (Check out, Guardar Upsell o Si), ya no aparecen en En ocupación.
      const checkOut21 = revision({ id: "co-done-21", casita: "21", caja_fuerte: "Check out", created_at: `${HOY} 11:30` });
      const guardarUpsell14 = revision({ id: "co-done-14", casita: "14", caja_fuerte: "Guardar Upsell", created_at: `${HOY} 11:40` });
      const si30 = revision({ id: "co-done-30", casita: "30", caja_fuerte: "Si", created_at: `${HOY} 11:50` });
      const despues = groupHoyCasitasConMemoReal(
        [checkOut21, guardarUpsell14, si30, enCasa, saleCheckIn, saleParaSi, pendienteAmber],
        HOY,
        [saleUpsell],
        memo,
      );
      assert.deepEqual(chips(despues, "ocupacion"), [{ casita: "7", tone: "sage" }]);
      assert.deepEqual(chipsSeccion(despues, "ocupacion", "pendiente_guardar"), [
        { casita: "16", tone: "amber" },
      ]);
      assert.deepEqual(chips(despues, "check_out"), [{ casita: "21", tone: "rose" }]);
      assert.equal(contarCasitasHoy(despues), 3);
    },
  },
  {
    name: "Sin revisión excluye casitas en ocupación pero mantiene las Room Move y las desocupadas",
    run() {
      const hoy = "2026-12-25";
      const vieja = "2026-12-10 10:00";
      const reciente = "2026-12-24 10:00";
      const memo = [
        // 50: In house con Check in viejo (>7 días) → en En ocupación, se excluye de Sin revisión
        memoFila({ casita: "50", tipo: "In house Guests", fecha_memo: hoy, llegada_fecha: "2026-12-17", salida_fecha: "2027-01-04" }),
        // 44: In house con Room Move viejo (>7 días) → no se excluye de Sin revisión
        memoFila({ casita: "44", tipo: "In house Guests", fecha_memo: hoy, llegada_fecha: "2026-12-10", salida_fecha: "2027-01-06" }),
        // 31: In house con Check in previo y luego Room Move (>7 días) → Room Move tampoco se excluye de Sin revisión
        memoFila({ casita: "31", tipo: "In house Guests", fecha_memo: hoy, llegada_fecha: "2026-12-10", salida_fecha: "2027-01-06" }),
        // 17: Check out hoy todavía en Pendiente de Guardar (rojo en En ocupación) → se excluye de Sin revisión
        memoFila({ casita: "17", tipo: "Today´s Departure", fecha_memo: hoy, llegada_fecha: "2026-12-15", salida_fecha: hoy }),
        // 15: Salida hoy ya guardada (Si viejo) → no está en En ocupación
        memoFila({ casita: "15", tipo: "Today´s Departure", fecha_memo: hoy, llegada_fecha: "2026-10-30", salida_fecha: hoy }),
      ];
      const rows = [
        revision({ id: "sr-50", casita: "50", caja_fuerte: "Check in", created_at: "2026-12-16 23:31" }),
        revision({ id: "sr-44", casita: "44", caja_fuerte: "Room Move", created_at: "2026-12-16 11:29" }),
        revision({ id: "sr-31-rm", casita: "31", caja_fuerte: "Room Move", created_at: "2026-12-16 12:00" }),
        revision({ id: "sr-31-ci", casita: "31", caja_fuerte: "Check in", created_at: "2026-12-10 12:00" }),
        revision({ id: "sr-17", casita: "17", caja_fuerte: "Check in", created_at: "2026-12-16 15:00" }),
        revision({ id: "sr-15", casita: "15", caja_fuerte: "Si", created_at: "2026-10-12 09:43" }),
        // 16: Pendiente de Guardar amber (desocupada, sin salida hoy) → sigue en Sin revisión
        revision({ id: "sr-16", casita: "16", caja_fuerte: "Check in", created_at: vieja }),
        // 19: Revisada ayer → no está en Sin revisión
        revision({ id: "sr-19", casita: "19", caja_fuerte: "Si", created_at: reciente }),
      ];
      const upsells = [
        // 28: Upsell vigente desocupado (>7 días) → sigue en Sin revisión
        revision({ id: "sr-28", casita: "28", caja_fuerte: "Upsell", created_at: vieja }),
      ];

      const groups = groupHoyCasitasConMemoReal(rows, hoy, upsells, memo);
      const ocupadas = casitasEnOcupacion(groups, rows);
      assert.equal(ocupadas.has("50"), true);
      assert.equal(ocupadas.has("17"), true);
      assert.equal(ocupadas.has("44"), false);
      assert.equal(ocupadas.has("31"), false);
      assert.equal(ocupadas.has("15"), false);
      assert.equal(ocupadas.has("16"), false);
      assert.equal(ocupadas.has("28"), false);

      const activity = rows.map(({ id, casita, created_at }) => ({ id, casita, created_at }));
      const sinRev7 = casitasSinRevision(activity, hoy, 7, ocupadas);
      assert.ok(sinRev7);
      assert.equal(sinRev7.includes("50"), false);
      assert.equal(sinRev7.includes("17"), false);
      assert.equal(sinRev7.includes("19"), false);
      assert.equal(sinRev7.includes("44"), true);
      assert.equal(sinRev7.includes("31"), true);
      assert.equal(sinRev7.includes("15"), true);
      assert.equal(sinRev7.includes("16"), true);
      assert.equal(sinRev7.includes("28"), true);

      // Sin exclusión, 50 y 17 sí salían en Sin revisión (>7 días).
      const sinFiltro = casitasSinRevision(activity, hoy, 7);
      assert.ok(sinFiltro);
      assert.equal(sinFiltro.includes("50"), true);
      assert.equal(sinFiltro.includes("17"), true);
    },
  },
  {
    name: "Check in viejo (casita 40) no aparece en Check in de mañana ni de hoy hasta que se registre uno nuevo",
    run() {
      const hoy = "2026-12-25";
      const manana = "2026-12-26";
      const checkInViejo = revision({
        id: "c40-viejo",
        casita: "40",
        caja_fuerte: "Check in",
        created_at: "2026-12-21 23:58",
      });
      const ocupadaVieja = revision({
        id: "c7-viejo",
        casita: "7",
        caja_fuerte: "Check in",
        created_at: "2026-12-21 23:05",
      });
      const memo = [
        memoFila({ casita: "40", tipo: "Today´s Departure", fecha_memo: "2026-12-24", llegada_fecha: "2026-12-22", salida_fecha: "2026-12-24" }),
        memoFila({ casita: "40", tipo: "Today's Arrivals", fecha_memo: manana, llegada_fecha: manana, salida_fecha: "2026-12-31" }),
        memoFila({ casita: "7", tipo: "In house Guests", fecha_memo: hoy, llegada_fecha: "2026-12-22", salida_fecha: manana }),
        memoFila({ casita: "7", tipo: "Today's Arrivals", fecha_memo: manana, llegada_fecha: manana, salida_fecha: "2026-12-30" }),
      ];

      // El 25 (víspera): el Check in del 21 NO debe salir en Check in de mañana; la 40 va a Pendiente de Guardar y la 7 sigue En ocupación.
      const diaVispera = groupHoyCasitasConMemoReal([checkInViejo, ocupadaVieja], hoy, [], memo);
      assert.equal(grupo(diaVispera, "check_in_manana"), null);
      assert.deepEqual(chips(diaVispera, "ocupacion"), [{ casita: "7", tone: "sage" }]);
      assert.deepEqual(chipsSeccion(diaVispera, "ocupacion", "pendiente_guardar"), [
        { casita: "40", tone: "amber" },
      ]);

      // Incluso si se pasa llegadasManana manualmente con una casita ocupada, no entra en Check in de mañana.
      const manual = agrupar_real({
        rows: [ocupadaVieja],
        today: hoy,
        llegadas: new Set(["7"]),
        llegadasHoy: new Set(),
        llegadasManana: new Set(["7"]),
        estadias: new Map([["7", { llegada: "2026-12-22", salida: manana }]]),
        inHouseDelDia: new Set(["7"]),
      });
      assert.equal(grupo(manual, "check_in_manana"), null);
      assert.deepEqual(chips(manual, "ocupacion"), [{ casita: "7", tone: "sage" }]);

      // Si hoy (25) se hace el nuevo Check in de la 40, entonces SÍ aparece en Check in de mañana.
      const checkInHoy = revision({
        id: "c40-hoy",
        casita: "40",
        caja_fuerte: "Check in",
        created_at: `${hoy} 18:10`,
      });
      const conNuevoHoy = groupHoyCasitasConMemoReal([checkInHoy, checkInViejo, ocupadaVieja], hoy, [], memo);
      assert.deepEqual(chips(conNuevoHoy, "check_in_manana"), [{ casita: "40", tone: "sage" }]);
      assert.equal(seccion(conNuevoHoy, "ocupacion", "pendiente_guardar"), null);

      // El 26 (día del check in) sin nuevo montaje: el del 21 tampoco cuenta como Check in de hoy.
      const diaLlegadaSinNuevo = groupHoyCasitasConMemoReal([checkInViejo], manana, [], memo);
      assert.equal(grupo(diaLlegadaSinNuevo, "check_in_hoy"), null);
      assert.deepEqual(chipsSeccion(diaLlegadaSinNuevo, "ocupacion", "pendiente_guardar"), [
        { casita: "40", tone: "amber" },
      ]);

      // El 26 con montaje hecho el 25 o el propio 26: SÍ aparece en Check in de hoy y En ocupación.
      const diaLlegadaConVispera = groupHoyCasitasConMemoReal([checkInHoy, checkInViejo], manana, [], memo);
      assert.deepEqual(chips(diaLlegadaConVispera, "check_in_hoy"), [{ casita: "40", tone: "sage" }]);
      assert.deepEqual(chips(diaLlegadaConVispera, "ocupacion"), [{ casita: "40", tone: "sage" }]);

      const checkInDia = revision({
        id: "c40-manana",
        casita: "40",
        caja_fuerte: "Check in",
        created_at: `${manana} 09:30`,
      });
      const diaLlegadaConPropio = groupHoyCasitasConMemoReal([checkInDia, checkInViejo], manana, [], memo);
      assert.deepEqual(chips(diaLlegadaConPropio, "check_in_hoy"), [{ casita: "40", tone: "sage" }]);
      assert.deepEqual(chips(diaLlegadaConPropio, "ocupacion"), [{ casita: "40", tone: "sage" }]);
    },
  },
  {
    name: "Check in anterior a una salida previa no cuenta para la nueva llegada aunque sea de hace 2 días",
    run() {
      const hoy = "2026-12-25";
      const checkInEstadiaPrevia = revision({
        id: "c18-prev",
        casita: "18",
        caja_fuerte: "Check in",
        created_at: "2026-12-23 14:00",
      });
      const memo = [
        memoFila({ casita: "18", tipo: "Today´s Departure", fecha_memo: "2026-12-24", llegada_fecha: "2026-12-23", salida_fecha: "2026-12-24" }),
        memoFila({ casita: "18", tipo: "Today's Arrivals", fecha_memo: hoy, llegada_fecha: hoy, salida_fecha: "2026-12-28" }),
      ];
      const groups = groupHoyCasitasConMemoReal([checkInEstadiaPrevia], hoy, [], memo);
      assert.equal(grupo(groups, "check_in_hoy"), null);
      assert.deepEqual(chipsSeccion(groups, "ocupacion", "pendiente_guardar"), [
        { casita: "18", tone: "amber" },
      ]);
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
