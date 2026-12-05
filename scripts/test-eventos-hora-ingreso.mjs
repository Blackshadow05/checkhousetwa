import assert from "node:assert/strict";
import { formatoHoraIngreso, horaIngresoParaInput, normalizarHoraIngreso } from "../src/lib/eventos-invitados.ts";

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
console.log("test-eventos-hora-ingreso: OK");
