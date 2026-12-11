import assert from "node:assert/strict";
import {
  formatoHoraIngreso,
  horaIngresoParaInput,
  normalizarHoraIngreso,
  ordenarIngresadosPorLlegada,
} from "../src/lib/eventos-invitados.ts";

assert.equal(normalizarHoraIngreso("14:03"), "14:03:00");
assert.equal(normalizarHoraIngreso(" 09:05:30 "), "09:05:30");
assert.equal(normalizarHoraIngreso("00:00"), "00:00:00");
for (const malo of ["24:00", "9:5", "14:60", "2:03 PM", "", null, 1403, "14:03:99"]) {
  assert.equal(normalizarHoraIngreso(malo), null, `inválida: ${malo}`);
}
assert.equal(horaIngresoParaInput("14:03:27"), "14:03");
assert.equal(horaIngresoParaInput("9:05:00"), "09:05");
assert.equal(horaIngresoParaInput(null), "");
// Ida y vuelta: lo que se guarda se muestra igual en la lista.
assert.equal(formatoHoraIngreso(normalizarHoraIngreso(horaIngresoParaInput("14:03:27"))), "2:03 PM");

// Orden de llegada en Ingresaron: de más reciente a más antiguo.
const mismoDia = [
  { id: "1", nombre_invitado: "Ana", fecha_ingreso: "2026-12-11", hora_ingreso: "09:05:00", updated_at: "2026-12-11T15:05:00.000Z" },
  { id: "2", nombre_invitado: "Bruno", fecha_ingreso: "2026-12-11", hora_ingreso: "10:00:00", updated_at: "2026-12-11T16:00:00.000Z" },
  { id: "3", nombre_invitado: "Carla", fecha_ingreso: "2026-12-11", hora_ingreso: "9:30:00", updated_at: "2026-12-11T15:30:00.000Z" },
  { id: "4", nombre_invitado: "Diego", fecha_ingreso: "2026-12-11", hora_ingreso: "19:40", updated_at: "2026-12-12T01:40:00.000Z" },
  { id: "5", nombre_invitado: "Elena", fecha_ingreso: "2026-12-11", hora_ingreso: "19:40:15", updated_at: "2026-12-12T01:40:15.000Z" },
];
const copiaOriginal = [...mismoDia];
assert.deepEqual(
  ordenarIngresadosPorLlegada(mismoDia).map((i) => i.id),
  ["5", "4", "2", "3", "1"],
  "ordena de más reciente a más antiguo dentro del mismo día",
);
assert.deepEqual(mismoDia, copiaOriginal, "no muta el arreglo original");

// Cruce de medianoche: fecha más reciente primero aunque la hora sea menor.
assert.deepEqual(
  ordenarIngresadosPorLlegada([
    { id: "noche", nombre_invitado: "Zoe", fecha_ingreso: "2026-12-11", hora_ingreso: "23:58:00" },
    { id: "madrugada", nombre_invitado: "Abel", fecha_ingreso: "2026-12-12", hora_ingreso: "00:02:00" },
  ]).map((i) => i.id),
  ["madrugada", "noche"],
  "respeta el cambio de fecha al cruzar medianoche",
);

// Editar otro dato después no altera la posición si hora_ingreso es anterior.
assert.deepEqual(
  ordenarIngresadosPorLlegada([
    { id: "temprano-editado", nombre_invitado: "Ana", fecha_ingreso: "2026-12-11", hora_ingreso: "18:00:00", updated_at: "2026-12-12T03:00:00.000Z" },
    { id: "tarde", nombre_invitado: "Zoe", fecha_ingreso: "2026-12-11", hora_ingreso: "19:00:00", updated_at: "2026-12-12T01:00:00.000Z" },
  ]).map((i) => i.id),
  ["tarde", "temprano-editado"],
  "prioriza fecha_ingreso y hora_ingreso sobre updated_at",
);

// Empate en el mismo segundo: desempata por updated_at descendente (incluyendo microsegundos).
assert.deepEqual(
  ordenarIngresadosPorLlegada([
    { id: "primero", nombre_invitado: "Ana", fecha_ingreso: "2026-12-11", hora_ingreso: "19:20:03", updated_at: "2026-12-12T01:20:03.123Z" },
    { id: "tercero", nombre_invitado: "Carlos", fecha_ingreso: "2026-12-11", hora_ingreso: "19:20:03", updated_at: "2026-12-12T01:20:03.850+00:00" },
    { id: "segundo", nombre_invitado: "Bruno", fecha_ingreso: "2026-12-11", hora_ingreso: "19:20:03", updated_at: "2026-12-12T01:20:03.123456+00:00" },
  ]).map((i) => i.id),
  ["tercero", "segundo", "primero"],
  "desempata llegadas en el mismo segundo por updated_at descendente",
);

// Empate total: desempata alfabéticamente.
assert.deepEqual(
  ordenarIngresadosPorLlegada([
    { id: "b", nombre_invitado: "Sofía", fecha_ingreso: "2026-12-11", hora_ingreso: "18:30:00", updated_at: "2026-12-12T00:30:00.000Z" },
    { id: "a", nombre_invitado: "Andrés", fecha_ingreso: "2026-12-11", hora_ingreso: "18:30:00", updated_at: "2026-12-12T00:30:00.000Z" },
  ]).map((i) => i.id),
  ["a", "b"],
  "desempata alfabéticamente cuando todo lo demás coincide",
);

// Registros incompletos (sin fecha u hora).
assert.deepEqual(
  ordenarIngresadosPorLlegada([
    { id: "sin-fecha-temprano", nombre_invitado: "A", fecha_ingreso: null, hora_ingreso: "17:00:00" },
    { id: "solo-fecha", nombre_invitado: "B", fecha_ingreso: "2026-12-11", hora_ingreso: null },
    { id: "completo", nombre_invitado: "C", fecha_ingreso: "2026-12-11", hora_ingreso: "16:00:00" },
    { id: "sin-fecha-tarde", nombre_invitado: "D", fecha_ingreso: null, hora_ingreso: "19:00:00" },
  ]).map((i) => i.id),
  ["completo", "solo-fecha", "sin-fecha-tarde", "sin-fecha-temprano"],
  "maneja registros con fecha u hora faltante",
);

console.log("test-eventos-hora-ingreso: OK");
