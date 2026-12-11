import assert from "node:assert/strict";
import { buscarInvitadosPriorizados, expandirConGrupo, idsSugeridosPorGrupo, separarResultadosBusqueda } from "../src/lib/eventos-invitados.ts";

// Caso de la Vista en vivo: "Ang" coincide con nombres y con notas.
const invitados = [
  { id: "1", nombre_invitado: "Alana Ramirez", id_invitado: null, placa: "CCG-882", tipo: "Invitado", nota: "Viene junto con Angelica y Joseph.", grupo: "Joseph Ramirez" },
  { id: "2", nombre_invitado: "Angelica Esquivel Duran", id_invitado: null, placa: null, tipo: "Invitado", nota: "Llega a las 4:00 p.m.", grupo: "Armando Esquivel Duran" },
  { id: "3", nombre_invitado: "Angelica Lopez", id_invitado: null, placa: "CCG-882", tipo: "Invitado", nota: "Viene junto con Alana y Joseph.", grupo: "Joseph Ramirez" },
  { id: "4", nombre_invitado: "Joseph Ramirez", id_invitado: null, placa: "CCG-882", tipo: "Invitado", nota: "Viene junto con Alana y Angelica.", grupo: "Joseph Ramirez" },
  { id: "5", nombre_invitado: "Pedro Mora", id_invitado: null, placa: null, tipo: "Invitado", nota: null, grupo: null },
];

const nombres = buscarInvitadosPriorizados(invitados, "Ang").map((i) => i.nombre_invitado);
assert.deepEqual(nombres.slice(0, 2), ["Angelica Esquivel Duran", "Angelica Lopez"], "los nombres van antes que las notas");
assert.ok(!nombres.includes("Pedro Mora"));
const conGrupo = expandirConGrupo(buscarInvitadosPriorizados(invitados, "Ang"), invitados);
assert.equal(conGrupo[0].nombre_invitado, "Angelica Esquivel Duran");

const directos = buscarInvitadosPriorizados(invitados, "Pedro");
const expandidos = expandirConGrupo(directos, invitados);
assert.equal(idsSugeridosPorGrupo(directos, expandidos).size, 0, "sin grupo no hay sugerencias");
const grupoInv = [
  { id: "a", nombre_invitado: "Luis Mora", id_invitado: null, placa: null, tipo: "Invitado", nota: null, grupo: "Familia Mora" },
  { id: "b", nombre_invitado: "Carla Soto", id_invitado: null, placa: null, tipo: "Invitado", nota: null, grupo: "familia mora" },
  { id: "c", nombre_invitado: "Rita Vega", id_invitado: null, placa: null, tipo: "Invitado", nota: null, grupo: null },
];
const d2 = buscarInvitadosPriorizados(grupoInv, "Luis");
const e2 = expandirConGrupo(d2, grupoInv);
assert.deepEqual([...idsSugeridosPorGrupo(d2, e2)], ["b"], "Carla es sugerencia por el grupo");

// Al marcar a alguien durante la búsqueda se queda en su lugar (no se mueve ni desaparece).
const lista = [
  { id: "p1", hora_ingreso: null, fecha_ingreso: null },
  { id: "p2", hora_ingreso: "19:40", fecha_ingreso: "2026-12-10" }, // marcado ahora
  { id: "p3", hora_ingreso: "18:00", fecha_ingreso: "2026-12-10" }, // ya había ingresado
];
const conMarcado = separarResultadosBusqueda(lista, new Set(["p2"]));
assert.deepEqual(conMarcado.pendientes.map((i) => i.id), ["p1", "p2"], "el recién marcado se queda en su lugar");
assert.deepEqual(conMarcado.ingresaron.map((i) => i.id), ["p3"]);
const otraBusqueda = separarResultadosBusqueda(lista, new Set());
assert.deepEqual(otraBusqueda.ingresaron.map((i) => i.id), ["p2", "p3"], "con otra búsqueda pasa a Ya ingresaron");
console.log("test-eventos-busqueda: OK");
