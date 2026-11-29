import { revisionPhotoDimensions } from "@/lib/revision-photo-format";

const EVENTO_IMAGE_MAX_SIDE = 2200;
const EVENTO_IMAGE_QUALITY = 0.86;

export async function prepararImagenInvitados(file: File): Promise<Blob> {
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const { width, height } = revisionPhotoDimensions(
      image.naturalWidth,
      image.naturalHeight,
      EVENTO_IMAGE_MAX_SIDE,
    );
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("evento-canvas");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", EVENTO_IMAGE_QUALITY),
    );
    if (!blob || blob.type !== "image/jpeg") throw new Error("evento-encode");
    return blob;
  } finally {
    URL.revokeObjectURL(source);
  }
}
