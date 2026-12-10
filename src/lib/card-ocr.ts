/**
 * Reads visiting-card photos in the browser with Tesseract.js and returns the parsed vendor fields.
 * The images never leave the browser and are not stored: they live only in memory while being read.
 */
import { parseCardText, type CardFields } from "./card-parse";

/** Runs OCR (English and Arabic) on one or two card images and parses the combined text. */
export async function readCardImages(files: File[]): Promise<CardFields> {
  // Loaded on demand so the OCR engine is not part of the normal page download.
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker(["eng", "ara"]);
  try {
    let text = "";
    for (const file of files) {
      const { data } = await worker.recognize(await prepareImage(file));
      text += data.text + "\n";
    }
    return parseCardText(text);
  } finally {
    await worker.terminate();
  }
}

/** Scales the photo so its long side is about 2000 px and converts it to high-contrast grey, which OCR reads best. */
async function prepareImage(file: File): Promise<HTMLCanvasElement> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error(`Couldn't open ${file.name}. Use a JPG or PNG photo.`);
  }
  const scale = Math.min(2, 2000 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bmp.close();
    throw new Error("This browser couldn't prepare the photo for reading.");
  }
  ctx.filter = "grayscale(1) contrast(1.4)";
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas;
}