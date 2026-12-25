'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PNG } = require('pngjs');

// Read inside rAF immediately after the real WebGL draw. The default framebuffer
// is transient. Map landmarks through the gallery fit, overscan and t=0 breath.
async function capture(page, lid, landmarks, file) {
  const result = await page.locator('.masterwork .epoch-canvas').evaluate(async (canvas, { lid, landmarks }) => {
    window.__AZEROTH_ART_BLINK__ = lid;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const gl = canvas.getContext('webgl2');
    const img = canvas.parentElement.querySelector(':scope > img');
    const { naturalWidth: w, naturalHeight: h } = img;
    const { clientWidth: cw, clientHeight: ch } = canvas.parentElement;
    const fit = .958 * Math.min(cw / w, ch / h);
    const sx = fit * canvas.width / cw, sy = fit * canvas.height / ch;
    const px = x => canvas.width / 2 + sx * 1.032 * (x - w/2);
    const py = y => canvas.height / 2 + sy * (1.032 * (y - h/2) + .00125*h);
    const [[x,y], [u,v] = [x,y]] = landmarks;
    const face = document.createElement('canvas');
    face.width = 216;
    face.height = 140;
    const left = Math.round(px((x+u)/2)) - face.width/2, top = Math.round(py((y+v)/2)) - face.height/2;
    const rgba = new Uint8Array(face.width * face.height * 4);
    gl.readPixels(left, canvas.height - top - face.height, face.width, face.height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    const ctx = face.getContext('2d'), pixels = ctx.createImageData(face.width, face.height);
    const stride = face.width * 4;
    for (let i = 0; i < face.height; i++)
      pixels.data.set(rgba.subarray(i*stride, (i+1)*stride), (face.height-1-i)*stride);
    ctx.putImageData(pixels, 0, 0);
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      png: face.toDataURL(), size: [w,h], canvas: [canvas.width,canvas.height], glError: gl.getError(),
      renderer: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      map: [px(0)-left, py(0)-top, 1.032*sx, 1.032*sy],
    };
  }, { lid, landmarks });
  assert.equal(result.glError, 0);
  if (file) await page.screenshot({ path: file, animations: 'disabled' });
  return result;
}

// Compose lossless crops from the readbacks. Each panel uses the same origin.
async function sheet(page, rows, zoom, file) {
  const uri = await page.evaluate(async ({ rows, zoom }) => {
    const canvas = document.createElement('canvas');
    const w = 216*zoom, h = 140*zoom, gap = 8, header = 36;
    const cols = rows.length > 5 ? 2 : 1;
    canvas.width = (3*w + 4*gap)*cols;
    canvas.height = (header+h+gap)*Math.ceil(rows.length/cols);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#101421';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    for (const [i,row] of rows.entries()) {
      const y = Math.floor(i/cols)*(header+h+gap);
      for (const [j,uri] of row.images.entries()) {
        const x = (i%cols)*(3*w+4*gap) + gap + j*(w+gap);
        const img = new Image();
        img.src = uri;
        await img.decode();
        ctx.fillStyle = j ? '#e2e8f4' : '#ffd788';
        ctx.font = 'bold ' + (zoom > 2 ? 21 : 15) + 'px sans-serif';
        ctx.fillText([row.title + '   /   Open', 'Mid-Blink   0.55', 'Closed   1.0'][j], x, y+25);
        ctx.drawImage(img, x, y+header, w, h);
      }
    }
    return canvas.toDataURL();
  }, { rows, zoom });
  fs.writeFileSync(file, Buffer.from(uri.split(',')[1], 'base64'));
}

function measure(key, landmarks, frames, controls) {
  const [dx,dy,sx,sy] = frames[0].map;
  const images = frames.map(f => PNG.sync.read(Buffer.from(f.png.split(',')[1], 'base64')));
  function patch(image, [x,y], radius) {
    const cx = Math.floor(dx+x*sx), cy = Math.floor(dy+y*sy);
    const values = [];
    for (let j=cy-radius; j<=cy+radius; j++) for (let i=cx-radius; i<=cx+radius; i++) {
      assert(i>=0 && i<image.width && j>=0 && j<image.height, key + ' sample outside crop');
      const n = (j*image.width+i)*4;
      assert.equal(image.data[n+3], 255, key + ' empty WebGL read');
      values.push(...image.data.subarray(n,n+3));
    }
    return values;
  }
  const [[x,y], [u,v] = [x,y]] = landmarks;
  const angle = Math.atan2(v-y, u-x);
  const eyes = landmarks.map(point => {
    const rgb = images.map(image => {
      const values = patch(image, point, 1);
      return [0,1,2].map(c => Math.round(values.filter((_,i)=>i%3===c).reduce((a,b)=>a+b,0)/9));
    });
    // A uniform dissolve would also affect the bottom of the iris at 55%.
    const sweep = distance => {
      const p = [point[0]-Math.sin(angle)*distance, point[1]+Math.cos(angle)*distance];
      const [open, ...rest] = images.map(image => patch(image, p, 0));
      return rest.map(channels => Math.max(...channels.map((n,i)=>Math.abs(n-open[i]))));
    };
    const dy = key === 2136 ? 2.5 : 4;
    const centerRedMinusBlue = images.map(image => {
      const [r,,b] = patch(image, point, 0);
      return r-b;
    });
    return { point, rgb, redMinusBlue: rgb.map(([r,,b])=>r-b), centerRedMinusBlue,
      above: sweep(-dy), below: sweep(dy) };
  });
  const outside = (controls[key] || []).map(point => {
    const [open,mid,closed] = images.map(image => patch(image, point, 2));
    const maxDelta = Math.max(...open.map((v,i)=>Math.max(Math.abs(mid[i]-v), Math.abs(closed[i]-v))));
    return { point, maxDelta };
  });
  const changed = images.slice(1).map(image => {
    let count = 0;
    for (let i=0; i<image.data.length; i+=4) {
      if ([0,1,2].some(c => Math.abs(images[0].data[i+c]-image.data[i+c]) > 4)) count++;
    }
    return count;
  });
  return { eyes, outside, changed };
}

module.exports = { capture, sheet, measure };
