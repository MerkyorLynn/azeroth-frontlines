import { motionPath, MOTION_W, sheetRows } from './motion';

// Study assets are baked from the same cells as the in-match textures.
// Avoid reconstructing poses from a different, compressed thumbnail atlas.
const cache = new Map<number, HTMLCanvasElement>();
let pending: AbortController | undefined;
export function cancelStudy() {
  pending?.abort();
  pending = undefined;
}
export async function motionImage(key: number) {
  cancelStudy();
  const hit = cache.get(key);
  if (hit) return hit;
  const controller = (pending = new AbortController());
  const { signal } = controller;
  const res = await fetch(motionPath(key) + '.study.webp', { signal });
  if (!res.ok) throw Error('Study HTTP ' + res.status);
  const url = URL.createObjectURL(await res.blob());
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    signal.throwIfAborted();
    if (image.width !== MOTION_W || image.height !== sheetRows(key) * 192) throw Error('Bad study atlas ' + key);
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    if (cache.size >= 2) cache.delete(cache.keys().next().value!);
    cache.set(key, canvas);
    return canvas;
  } finally {
    if (pending === controller) pending = undefined;
    URL.revokeObjectURL(url);
  }
}
