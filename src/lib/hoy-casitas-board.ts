import {
  casitasConLlegada,
  casitasConLlegadaHoy,
  casitasConLlegadaManana,
  casitasConSalidaHoy,
  casitasInHouseGuestsDelDia,
  estadiasEnCasa,
  ultimasSalidasPrevias,
  type OperacionMemo,
} from "@/lib/operaciones-memo";
import {
  casitaNumber,
  groupHoyCasitas,
  hoyBoardGroup,
  type HoyBoardGroup,
} from "@/lib/revisiones-display";
import type { InicioRevisionRow } from "@/types/database";

// Misma entrada que Inicio: el tablero no recibe sets a mano, sale del memo.
export function groupHoyCasitasConMemo(
  rows: InicioRevisionRow[],
  today: string,
  upsells: InicioRevisionRow[] = [],
  memoRows: readonly OperacionMemo[] | null = null,
): HoyBoardGroup[] {
  if (!memoRows) return groupHoyCasitas(rows, today, upsells);
  return groupHoyCasitas(
    rows,
    today,
    upsells,
    casitasConLlegada(memoRows, today),
    estadiasEnCasa(memoRows, today),
    casitasInHouseGuestsDelDia(memoRows, today),
    casitasConLlegadaHoy(memoRows, today),
    casitasConSalidaHoy(memoRows, today),
    casitasConLlegadaManana(memoRows, today),
    ultimasSalidasPrevias(memoRows, today),
  );
}

// Casitas que aparecen en el bloque "En ocupación" del tablero de Inicio,
// excluyendo aquellas cuya última revisión confirmada es Room Move para que
// las Room Move sigan visibles en "Sin revisión" si superan los días elegidos.
export function casitasEnOcupacion(
  groups: readonly HoyBoardGroup[],
  rows: readonly InicioRevisionRow[] = [],
): Set<string> {
  const ultimaPorCasita = new Map<string, InicioRevisionRow>();
  for (const row of rows) {
    if (row.pendiente) continue;
    const number = casitaNumber(row.casita);
    if (!number) continue;
    const actual = ultimaPorCasita.get(number);
    if (
      !actual ||
      row.created_at > actual.created_at ||
      (row.created_at === actual.created_at && (row.id ?? "") > (actual.id ?? ""))
    ) {
      ultimaPorCasita.set(number, row);
    }
  }
  const ocupadas = new Set<string>();
  const ocupacion = groups.find((group) => group.id === "ocupacion");
  if (ocupacion) {
    for (const chip of ocupacion.rows) {
      const ultima = ultimaPorCasita.get(chip.casita);
      if (ultima && hoyBoardGroup(ultima.caja_fuerte) === "room_move") continue;
      ocupadas.add(chip.casita);
    }
  }
  return ocupadas;
}
