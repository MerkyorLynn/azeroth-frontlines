import type { drawAtlas } from '../../tools/pose-core.mjs';
import { UNITS } from '../data/units';
import { spriteFor, loaded } from '../data/sprites';
import { poseCount, poseRows } from '../data/motionLayout';

type Sheet = ReturnType<typeof drawAtlas>;
type Inputs = Parameters<typeof drawAtlas>;
let generation = 0;
let cancel: (() => void) | undefined;
const cache = new Map<number, HTMLCanvasElement>();
async function read(url: string, cols: number, row: number, cached?: HTMLImageElement) {
  const image = cached ?? new Image();
  if (!cached) {
    image.src = url;
    await image.decode();
  }
  const canvas = document.createElement('canvas');
  canvas.width = cols * 192;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, -row * 192);
  const data = ctx.getImageData(0, 0, canvas.width, 192).data;
  return { data, width: canvas.width };
}
function draw(args: Inputs) {
  if (typeof Worker === 'undefined') return import('../../tools/pose-core.mjs').then((m) => m.drawAtlas(...args));
  return new Promise<Sheet>((resolve, reject) => {
    const worker = new Worker(new URL('./study.worker.ts', import.meta.url), { type: 'module' });
    const stop = () => {
      worker.terminate();
      cancel = undefined;
    };
    cancel = () => {
      stop();
      reject(new DOMException('Selection changed', 'AbortError'));
    };
    worker.onmessage = ({ data }) => {
      stop();
      resolve(data);
    };
    worker.onerror = (e) => {
      stop();
      reject(Error(e.message));
    };
    const buffers: Transferable[] = [args[3].data.buffer];
    if (args[4]) buffers.push(args[4].data.buffer);
    worker.postMessage(args, buffers);
  });
}
// The study viewer alone needs all 7,432 logical poses. Keep only the
// last two 192 px sheets, with no master PNG downloads or main-thread baking.
export async function motionImage(id: number) {
  const stamp = ++generation;
  cancel?.();
  const hit = cache.get(id);
  if (hit) return hit;
  const u = UNITS[id],
    { sheet, row } = spriteFor(u.kit, true);
  const [source, stride] = await Promise.all([
    read(sheet.url, sheet.cols, row, loaded.get(sheet.name)),
    (u.rarity === 4 || u.rarity === 3 || u.id === 125) ? read('./assets/strides/' + id + '.webp', 8, 0) : undefined,
  ]);
  if (stamp !== generation) throw new DOMException('Selection changed', 'AbortError');
  const result = await draw([u, sheet, 0, source, stride]);
  if (result.width !== 1536 || result.height !== poseRows(u.rarity) * 192 || result.frames !== poseCount(u.rarity))
    throw Error('Bad study atlas ' + id);
  const canvas = document.createElement('canvas');
  canvas.width = result.width;
  canvas.height = result.height;
  canvas
    .getContext('2d')!
    .putImageData(new ImageData(new Uint8ClampedArray(result.data.buffer), result.width, result.height), 0, 0);
  if (cache.size >= 2) cache.delete(cache.keys().next().value!);
  cache.set(id, canvas);
  return canvas;
}
