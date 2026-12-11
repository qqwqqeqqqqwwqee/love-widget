import { MAX_PHOTO_DATA } from './widget.mjs';

const MAX_FILE = 20 * 1024 * 1024;
const MAX_PIXELS = 52_000_000;

async function openImage(source) {
  const image = new Image();
  image.decoding = 'async';
  const temporary = source instanceof Blob;
  const url = temporary ? URL.createObjectURL(source) : source;
  try {
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error();
    return image;
  } catch {
    throw new Error('Не удалось открыть фото. Попробуй JPG, PNG или WebP.');
  } finally {
    if (temporary) URL.revokeObjectURL(url);
  }
}

function resize(image, edge, square) {
  const { naturalWidth: width, naturalHeight: height } = image;
  const crop = Math.min(width, height);
  const sourceWidth = square ? crop : width;
  const sourceHeight = square ? crop : height;
  const factor = Math.min(1, edge / Math.max(sourceWidth, sourceHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sourceWidth * factor));
  canvas.height = Math.max(1, Math.round(sourceHeight * factor));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Браузер не смог обработать фото.');
  context.fillStyle = '#fff8f5';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, (width - sourceWidth) / 2, (height - sourceHeight) / 2, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function imageBlob(canvas, mime, quality) {
  return new Promise(resolve => canvas.toBlob(resolve, mime, quality));
}

async function encodeImage(image, square, [edge, quality]) {
  const canvas = resize(image, edge, square);
  try {
    const webp = await imageBlob(canvas, 'image/webp', quality);
    if (webp?.type === 'image/webp') return webp;
    const jpeg = await imageBlob(canvas, 'image/jpeg', quality);
    return jpeg?.type === 'image/jpeg' ? jpeg : null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function fitImage(image, square, steps, maxBytes) {
  for (const step of steps) {
    const blob = await encodeImage(image, square, step);
    if (blob && blob.size <= maxBytes) return blob;
  }
  return null;
}

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Не удалось подготовить фото.'));
    reader.readAsDataURL(blob);
  });
}

export async function optimizeUpload(file, kind) {
  if (!file.size || file.size > MAX_FILE) throw new Error('Выбери непустое фото размером до 20 МБ.');
  if (file.type === 'image/svg+xml') throw new Error('Выбери фото в JPG, PNG или WebP.');
  const image = await openImage(file);
  if (image.naturalWidth * image.naturalHeight > MAX_PIXELS) throw new Error('Фото слишком большое. Выбери версию поменьше.');
  const cover = kind === 'cover';
  const steps = cover ? [[1200, .86], [960, .72], [720, .62]] : [[320, .86], [224, .72]];
  const budget = cover ? Math.floor((MAX_PHOTO_DATA - 32) * .75) : 80_000;
  const blob = await fitImage(image, !cover, steps, budget);
  if (!blob) throw new Error('Фото не получилось уменьшить. Попробуй другое.');
  return dataUrl(blob);
}

