import { existsSync } from "node:fs";
import { register } from "node:module";
import { dirname, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolvePath(dirname(fileURLToPath(import.meta.url)), "..");

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const base = resolvePath(root, "src", specifier.slice(2));
    const candidates = [
      `${base}.ts`,
      `${base}.tsx`,
      `${base}.js`,
      `${base}.mjs`,
      resolvePath(base, "index.ts"),
      base,
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) {
        const url = pathToFileURL(candidate).href;
        // Next lets TS import JSON without attributes; Node needs { type: "json" }.
        return candidate.endsWith(".json")
          ? { shortCircuit: true, url, importAttributes: { ...context.importAttributes, type: "json" } }
          : { shortCircuit: true, url };
      }
    }
  }
  return nextResolve(specifier, context);
}

register(import.meta.url);
