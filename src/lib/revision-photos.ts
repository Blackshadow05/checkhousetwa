import { MAX_PHOTO_BYTES, type RevisionPhoto } from "@/lib/revision-form";
import { evidenceDateMark, evidenceFileName } from "@/lib/revision-evidence";
import { createUuid } from "@/lib/uuid";
import { withTimeout } from "@/lib/async-guards";

// Some phones never settle decode()/toBlob() on huge photos or under memory pressure.
const PHOTO_STEP_TIMEOUT_MS = 20_000;
import { revisionPhotoDimensions, revisionPhotoEncoding, revisionPhotoExtension } from "@/lib/revision-photo-format";

export function revisionShareFiles(photos: RevisionPhoto[], casita: string) {
  const mark = evidenceDateMark();
  return photos.map((photo, index) => new File(
    [photo.blob],
    evidenceFileName(casita, index, revisionPhotoExtension(photo.blob.type), mark),
    { type: photo.blob.type },
  ));
}

export async function prepareRevisionPhoto(file: File): Promise<RevisionPhoto> {
  return (await prepareRevisionPhotoWith(file, () => null)).photo;
}

export async function prepareRevisionPhotoWith<T>(file: File, extra: (image: HTMLImageElement) => T): Promise<{ photo: RevisionPhoto; extra: T | null }> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type))
    throw new Error("Elige una foto JPG, PNG, WebP o una foto de tu cámara.");
  if (file.size > 20 * 1024 * 1024)
    throw new Error("Esta foto es muy grande. Elige una de menos de 20 MB.");
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await withTimeout(image.decode(), PHOTO_STEP_TIMEOUT_MS, "photo-decode");
    let value: T | null = null;
    try { value = extra(image); } catch { value = null; }
    const encoding = revisionPhotoEncoding(navigator.userAgent);
    const dimensions = revisionPhotoDimensions(image.naturalWidth, image.naturalHeight, encoding.maxSide);
    const canvas = document.createElement("canvas");
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("photo-canvas");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await withTimeout(new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error("photo-conversion")), encoding.type, encoding.quality);
    }), PHOTO_STEP_TIMEOUT_MS, "photo-conversion");
    // Unsupported encoders can silently produce PNG; never mislabel those bytes.
    if (blob.type !== encoding.type) throw new Error("photo-format");
    if (blob.size > MAX_PHOTO_BYTES) throw new Error("photo-size");
    return { photo: { id: createUuid(), name: file.name, blob }, extra: value };
  } catch {
    throw new Error("No pudimos preparar esta foto. Prueba con una imagen JPG o PNG.");
  } finally {
    URL.revokeObjectURL(source);
  }
}
