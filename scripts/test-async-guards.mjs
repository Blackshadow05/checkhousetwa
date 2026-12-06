import assert from "node:assert/strict";
import { anySignal, withTimeout } from "../src/lib/async-guards.ts";

assert.equal(await withTimeout(Promise.resolve(7), 50, "lento"), 7, "resuelve si llega a tiempo");
await assert.rejects(withTimeout(new Promise(() => {}), 30, "tardó demasiado"), /tardó demasiado/, "una promesa colgada se corta");
await assert.rejects(withTimeout(Promise.reject(new Error("falló")), 50, "lento"), /falló/, "conserva el error original");

const a = new AbortController();
const b = new AbortController();
const both = anySignal(a.signal, undefined, b.signal);
assert.equal(both.aborted, false);
b.abort();
assert.equal(both.aborted, true, "aborta si cualquiera aborta");
const already = new AbortController();
already.abort();
assert.equal(anySignal(already.signal).aborted, true, "ya abortada");
console.log("test-async-guards: OK");
