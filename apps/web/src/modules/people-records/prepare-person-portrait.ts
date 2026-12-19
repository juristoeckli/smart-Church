const supportedImageTypes = ["image/jpeg", "image/png", "image/webp"];

export async function preparePersonPortrait(file: File, maxDimension: number, maxBytes: number) {
  if (!supportedImageTypes.includes(file.type)) throw new Error("Choose a JPEG, PNG or WebP image.");
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("The image could not be opened.");
  });
  try {
    const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const drawing = canvas.getContext("2d");
    if (!drawing) throw new Error("The portrait could not be prepared.");
    drawing.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!png || png.size > maxBytes) throw new Error("The portrait could not be prepared.");
    return png;
  } finally {
    image.close();
  }
}
