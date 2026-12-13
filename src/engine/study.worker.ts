import { drawAtlas } from '../../tools/pose-core.mjs';
self.onmessage = ({ data: args }: MessageEvent<Parameters<typeof drawAtlas>>) => {
  const atlas = drawAtlas(...args);
  self.postMessage(atlas, { transfer: [atlas.data.buffer] });
};
