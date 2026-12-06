import { CLOUDINARY_API_UPLOAD_URL, CLOUDINARY_UPLOAD_PRESET, CLOUDINARY_UPLOAD_TIMEOUT_MS, CLOUDINARY_CLOUD_NAME } from "@/lib/constants";
export function isPantallaUrl(value: string) {
  try { const url = new URL(value); return url.protocol === "https:" && url.hostname === "res.cloudinary.com" && url.pathname.startsWith(`/${CLOUDINARY_CLOUD_NAME}/image/upload/`) && url.pathname.includes("/reporte_pantallas/"); } catch { return false; }
}
/** Overall upload percentage (0–100) when photo `index` of `total` is `fraction` uploaded. */
export function progresoSubida(index: number, total: number, fraction: number) {
  if (!total) return 100;
  const done = Math.min(Math.max(fraction, 0), 1);
  return Math.round(Math.min(100, ((index + done) / total) * 100));
}

export function uploadPantalla(blob: Blob, casita: string, index: number, onProgress?: (fraction: number) => void) {
  if (!CLOUDINARY_UPLOAD_PRESET) return Promise.reject(new Error("No está configurada la carga de fotografías."));
  const data = new FormData();
  data.append("file", blob, `pantalla.${blob.type === "image/webp" ? "webp" : "jpg"}`);
  data.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  data.append("folder", "reporte_pantallas");
  data.append("public_id", `pantalla_${casita}_${index}_${Date.now()}`);
  // XHR (not fetch) so the form can show real upload progress.
  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", CLOUDINARY_API_UPLOAD_URL);
    xhr.timeout = CLOUDINARY_UPLOAD_TIMEOUT_MS;
    xhr.responseType = "json";
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress?.(event.loaded / event.total);
    };
    const fail = () => reject(new Error("No se pudo subir una foto. Puedes volver a guardar."));
    xhr.onerror = fail;
    xhr.ontimeout = () => reject(new Error("La foto tardó demasiado en subir. Revisa tu conexión y vuelve a guardar."));
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) return fail();
      const payload = xhr.response as { secure_url?: unknown } | null;
      if (typeof payload?.secure_url !== "string" || !isPantallaUrl(payload.secure_url)) {
        reject(new Error("No se pudo confirmar la fotografía subida."));
        return;
      }
      onProgress?.(1);
      resolve(payload.secure_url);
    };
    xhr.send(data);
  });
}
