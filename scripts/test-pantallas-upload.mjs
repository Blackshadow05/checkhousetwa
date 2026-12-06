import assert from "node:assert/strict";
import { progresoSubida } from "../src/lib/pantallas-upload.ts";

assert.equal(progresoSubida(0, 3, 0), 0);
assert.equal(progresoSubida(0, 3, 0.5), 17);
assert.equal(progresoSubida(1, 3, 0), 33);
assert.equal(progresoSubida(2, 3, 1), 100);
assert.equal(progresoSubida(0, 1, 1.4), 100, "no pasa de 100");
assert.equal(progresoSubida(0, 2, -1), 0, "no baja de 0");
assert.equal(progresoSubida(0, 0, 0), 100, "sin fotos");
console.log("test-pantallas-upload: OK");
