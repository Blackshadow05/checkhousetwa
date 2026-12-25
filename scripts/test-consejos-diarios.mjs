import assert from "node:assert/strict";
import { CONSEJOS_DIARIOS, CONSEJOS_FIJOS, consejoForDay } from "../src/lib/consejos-diarios.ts";

const aguinaldo = CONSEJOS_FIJOS["2026-12-07"];
assert.ok(aguinaldo, "hay consejo fijo para el 7 de diciembre de 2026");
assert.equal(consejoForDay("2026-12-07").consejo, aguinaldo.consejo, "sin la fila en el catálogo usa el texto de respaldo");

const db = [...CONSEJOS_DIARIOS, { id: 138, categoria: "finanzas", consejo: "Texto editado en Supabase" }];
assert.equal(consejoForDay("2026-12-07", db).consejo, "Texto editado en Supabase", "si la fila existe usa el texto de la base");

const navidad = CONSEJOS_FIJOS["2026-12-25"];
assert.ok(navidad, "hay consejo fijo para Navidad 2026");
assert.equal(
  consejoForDay("2026-12-25").consejo,
  "Lo mejor de la Navidad no está debajo del árbol, sino alrededor de la mesa. ¡Felices fiestas!",
);
assert.equal(
  consejoForDay("2026-12-25", db).consejo,
  "Lo mejor de la Navidad no está debajo del árbol, sino alrededor de la mesa. ¡Felices fiestas!",
);

// Los demás días siguen al azar y no cambian por la excepción.
for (const day of ["2026-12-06", "2026-12-08", "2027-12-07", "2026-11-24", "2026-12-24", "2026-12-26", "2027-12-25"]) {
  const tip = consejoForDay(day, db);
  assert.ok(db.some((row) => row.id === tip.id), `${day} sale del catálogo`);
  assert.notEqual(tip.consejo, navidad.consejo, `${day} no muestra la frase de Navidad`);
}
const otros = new Set(Array.from({ length: 30 }, (_, i) => consejoForDay(new Date(Date.UTC(2026, 10, 20 + i)).toISOString().slice(0, 10), db).id));
assert.ok(otros.size > 20, "los demás días siguen variando");
assert.throws(() => consejoForDay("2026-13-40"));
console.log("test-consejos-diarios: OK");
