const { probePage, fixtureBundle, fixtureOrigin } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const out = process.env.AF_GALLERY_OUT || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'af-gallery-'));
const base = fixtureOrigin + '/azeroth-frontlines/';
const sizes = [
  [320, 568],
  [390, 844],
  [568, 320],
  [844, 390],
  [1920, 1080],
];
const gallery = '.masterwork';
const forms = { present: 'ui/portraits', origin: 'epochs', ultimate: 'ui/ultimates' };
const errors = [],
  rows = [],
  assets = [],
  evidence = [];
async function run(browser) {
  console.log('QA', out);
  const p = await probePage(browser, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    deviceScaleFactor: 1.5,
    offline: true,
  });
  p.setDefaultTimeout(6500);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 180));
  });
  await p.addInitScript(() => {
    const counters = (window.audit = { created: 0, closed: 0, contexts: 0, lost: 0, urls: 0 });
    const bitmap = window.createImageBitmap;
    window.createImageBitmap = async (...args) => {
      const pic = await bitmap.apply(window, args);
      if (args[1]?.imageOrientation !== 'flipY') return pic; // Battle sprites use a separate session cache.
      counters.created++;
      const close = pic.close.bind(pic);
      pic.close = () => {
        counters.closed++;
        close();
      };
      return pic;
    };
    const urls = new Set(),
      pictures = new WeakSet();
    const blob = Response.prototype.blob;
    Response.prototype.blob = async function () {
      const result = await blob.call(this);
      if (/\/(portraits|ultimates|epochs)\/\d+\.webp$/.test(new URL(this.url).pathname)) pictures.add(result);
      return result;
    };
    const makeURL = URL.createObjectURL,
      revokeURL = URL.revokeObjectURL;
    URL.createObjectURL = (payload) => {
      const url = makeURL(payload);
      if (pictures.has(payload)) {
        urls.add(url);
        counters.urls++;
      }
      return url;
    };
    URL.revokeObjectURL = (url) => {
      if (urls.delete(url)) counters.urls--;
      revokeURL(url);
    };
    const get = HTMLCanvasElement.prototype.getContext;
    const seen = new WeakSet();
    HTMLCanvasElement.prototype.getContext = function (...args) {
      const gl = get.apply(this, args);
      if (args[0] === 'webgl2' && gl && !seen.has(gl)) {
        seen.add(gl);
        counters.contexts++;
        this.addEventListener('webglcontextlost', () => counters.lost++);
      }
      return gl;
    };
  });
  await p.route('**/*', async (r) => {
    const url = r.request().url();
    if (url.startsWith('blob:')) return r.continue();
    if (!url.startsWith(base)) {
      errors.push('external request');
      return r.abort();
    }
    const sub = new URL(url).pathname.slice(new URL(base).pathname.length) || 'index.html';
    if (sub === 'events') {
      rows.push(...r.request().postDataJSON().rows);
      return r.fulfill({ status: 204 });
    }
    assets.push(sub);
    const file = path.resolve('dist', sub);
    if (!file.startsWith(path.resolve('dist') + path.sep) || !fs.existsSync(file)) {
      errors.push(sub);
      return r.abort();
    }
    if (/^assets\/index-.*\.js$/.test(sub))
      return r.fulfill({
        contentType: 'application/javascript',
        body: fixtureBundle(url, fs.readFileSync(file, 'utf8')),
      });
    return r.fulfill({ path: file });
  });
  const pick = (key, value = '', scope = '') =>
    p.locator(scope + ' [data-action="' + key + '"]' + (value ? '[data-value="' + value + '"]' : ''));
  const tap = (key, value = '', scope = '') => pick(key, value, scope).first().tap();
  const snap = async (tag) => {
    await p.waitForTimeout(215);
    await p.screenshot({ path: path.join(out, tag + '.png') });
  };
  const resize = async (width, height) => {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(85);
  };
  const save = () => p.evaluate(() => JSON.parse(localStorage.getItem('azeroth.frontlines.v4'))?.origins || []);
  const ready = async (id, form = 'present', mode = 'live2d') => {
    const source = './assets/' + forms[form] + '/' + id + '.webp' + (Number(id) === 145 ? '?v=27' : Number(id) === 136 && form !== 'origin' ? '?v=26' : [136,144].includes(Number(id)) ? '?v=24' : '');
    await p.waitForFunction(
      ({ source, mode }) => {
        const f = document.querySelector('.masterwork'),
          c = f?.querySelector('canvas'),
          img = f?.querySelector('img');
        return (
          f?.dataset.motion === mode &&
          !f.hasAttribute('aria-busy') &&
          img?.naturalWidth > 600 &&
          img.dataset.source === source &&
          (mode === 'static' ? !c : c?.dataset.source === source && f.classList.contains('painted-ready'))
        );
      },
      { source, mode },
    );
    const actual = await p.locator(gallery).evaluate((f) => {
      const sel = (k) => f.querySelector('[data-action="art-' + k + '"][aria-pressed=true]')?.dataset.value;
      return [sel('hero'), sel('form'), sel('motion')];
    });
    assert.deepEqual(actual, [String(id), form, mode]);
  };
  const fit = async (selector, tag) => {
    const result = await p.locator(selector).evaluateAll((buttons) => {
      const area = (b) => b.getBoundingClientRect();
      const errors = [];
      for (const b of buttons) {
        if (b.hidden || !b.offsetWidth) continue;
        const r = area(b),
          hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        // The glint on .discover-era is an oversized, clipped pseudo-element.
        const range = document.createRange();
        range.selectNodeContents(b);
        const content = range.getBoundingClientRect();
        const clipped = b.classList.contains('discover-era')
          ? content.left < r.left || content.right > r.right || content.width > b.clientWidth
          : b.scrollWidth > b.clientWidth + 2;
        if (
          r.x < -0.6 ||
          r.y < -0.6 ||
          r.right > innerWidth + 0.6 ||
          r.bottom > innerHeight + 0.6 ||
          !b.contains(hit) ||
          clipped
        )
          errors.push([
            b.className,
            b.innerText,
            Math.round(r.x),
            Math.round(r.y),
            b.scrollWidth,
            b.clientWidth,
            hit?.className,
          ]);
      }
      return { errors, count: buttons.length };
    });
    assert(result.count > 0, tag);
    assert.deepEqual(result.errors, [], tag + ' ' + JSON.stringify(result.errors));
    evidence.push([tag, result.count]);
  };
  const off = async () =>
    p.waitForFunction(
      () =>
        !document.querySelector('.epoch-canvas') && audit.created === audit.closed && audit.lost === audit.contexts,
    );
  try {
    await p.goto(base + '?hall=1');
    await p.waitForSelector('.hall .art-link');
    await p.waitForTimeout(950);
    const origins = await save();
    for (const [w, h] of sizes) {
      await resize(w, h);
      await snap('hall-' + w);
      await fit('.hall button', 'hall-' + w);
      assert((await p.locator('.hall .art-link').boundingBox()).height <= 32);
    }
    assert(!assets.some((k) => /Gallery-|ArtRenderer-|ui\/(portraits|ultimates)\/|epochs\//.test(k)));
    const first = Number(await p.locator('.hall .art-link').getAttribute('data-value'));
    await tap('art-open');
    await ready(first);
    assert.equal(assets.filter((x) => /ui\/(portraits|ultimates)\/|epochs\/\d+\.webp/.test(x)).length, 1);
    for (const [w, h] of sizes) {
      await resize(w, h);
      await tap('art-hero', 244);
      await tap('art-form', 'ultimate');
      await ready(244, 'ultimate');
      await snap('live-' + w);
      await fit('.masterwork button', 'live-' + w);
      await tap('art-motion', 'static');
      await ready(244, 'ultimate', 'static');
      await off();
      await snap('static-' + w);
      await fit('.masterwork button', 'static-' + w);
      assert(
        await p.locator('.art-window img').evaluate((img) => {
          const css = getComputedStyle(img);
          return (
            css.opacity === '1' &&
            css.filter === 'none' &&
            css.transform === 'none' &&
            css.objectFit === 'contain' &&
            getComputedStyle(img.parentElement).filter === 'none'
          );
        }),
      );
      assert.equal(await p.evaluate(() => audit.urls), 1);
      await p.locator('.art-pure').tap();
      await snap('pure-' + w);
      assert(
        await p
          .locator('.masterwork.immersive')
          .evaluate((f) =>
            ['header', 'figcaption'].every(
              (s) => f.querySelector(s).inert && +getComputedStyle(f.querySelector(s)).opacity === 0,
            ),
          ),
      );
      await p.locator('.art-window').tap();
      await tap('art-motion', 'live2d');
      await ready(244, 'ultimate');
      await tap('art-form', 'origin');
      await ready(244, 'origin');
      await snap('origin-' + w);
      await fit('.masterwork button', 'origin-' + w);
      console.log('gallery', w);
    }
    await resize(390, 844);
    for (const id of [136, 244, 144, 145]) {
      await tap('art-hero', id);
      for (const f of Object.keys(forms)) {
        await tap('art-form', f);
        await ready(id, f);
        await snap(id + '-' + f);
        await tap('art-motion', 'static');
        await ready(id, f, 'static');
        await off();
        await tap('art-motion', 'live2d');
        await ready(id, f);
        assert.deepEqual(await save(), origins);
      }
    }
    await p.evaluate(() => {
      for (const id of [144, 244, 136, 145])
        document.querySelector('.art-medallion[data-value="' + id + '"]').click();
    });
    await ready(145, 'ultimate');
    await p.keyboard.press('ArrowRight');
    await ready(136, 'ultimate');
    await p.keyboard.press('ArrowLeft');
    await ready(145, 'ultimate');
    await p.locator('.art-turn').last().tap();
    await ready(136, 'ultimate');
    await p.locator('.art-window').tap();
    await snap('live-pure');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('.immersive').count(), 0);
    await tap('showcase', 136, '.masterwork');
    await p.waitForSelector('.show-field canvas');
    assert.equal(await p.locator('.epoch-canvas').count(), 0);
    await tap('close');
    await ready(136, 'ultimate');
    await tap('close');
    await p.waitForSelector('.hall');
    await off();
    const balances = await p.evaluate(() => window.audit);
    console.log('released', balances);
    assert.equal(balances.urls, 0);
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await tap('art-open');
    await ready(first, 'present', 'static');
    await tap('art-motion', 'live2d');
    await ready(first);
    await snap('reduced-manual');
    await p.evaluate(() => {
      document.querySelector('[data-action=art-form][data-value=origin]').click();
      document.querySelector('.gallery button.close').click();
    });
    await off();
    await p.waitForTimeout(150);
    assert.equal(await p.evaluate(() => audit.urls), 0);
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    await tap('choose-faction', 'alliance');
    await tap('guide-sortie');
    await p.waitForSelector('#field canvas');
    assert.equal(await p.locator('.epoch-canvas').count(), 0);
    await p.evaluate(() => window.__AZEROTH_DEBUG__.forceSettleBattle(true));
    await tap('home');
    for (const [tab, sel] of [
      ['battle', '.feature .art-link'],
      ['deck', '.forge-bar .art-link'],
      ['talents', '.tree-title .art-avatar'],
    ]) {
      if (tab !== 'battle') await tap('tab', tab);
      if (tab === 'talents') await p.locator('#hero').selectOption('244');
      const entry = p.locator(sel);
      await entry.waitFor();
      // The feature's clipped 1.045x arrival zoom can add 7 px to scrollWidth until it settles.
      if (tab === 'battle') {
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await entry.evaluate((el) =>
          Promise.all(el.parentElement.querySelector('.paint').getAnimations().map((a) => a.finished)),
        );
        assert(await entry.evaluate((el) => getComputedStyle(el).backgroundImage.includes('gradient')));
      }
      for (const [w, h] of sizes) {
        await resize(w, h);
        await entry.scrollIntoViewIfNeeded();
        await snap(tab + '-' + w);
        await fit(tab === 'deck' ? '.forge-bar button' : sel, tab + '-' + w);
        assert(await entry.evaluate((e) => e.parentElement.scrollWidth <= e.parentElement.clientWidth + 1));
      }
      await entry.tap();
      await ready(244);
      if (tab === 'battle') {
        await tap('art-form', 'origin');
        await ready(244, 'origin');
        await tap('epoch', 244, '.masterwork');
        assert((await save()).includes(244));
        assert(await p.locator('.art-equip').isDisabled());
        assert(
          (await p.evaluate(() => document.documentElement.style.getPropertyValue('--skin-244'))).includes(
            'epochs/244-card',
          ),
        );
        await tap('art-form', 'present');
        await ready(244);
        await tap('epoch', 244, '.masterwork');
        assert.deepEqual(await save(), origins);
      }
      await tap('close');
      if (tab === 'battle') {
        const gift = p.locator('.gift-box .art-avatar');
        const giftId = Number(await gift.getAttribute('data-value'));
        await snap('gift');
        await gift.tap();
        await ready(giftId);
        await tap('close');
      }
      console.log('entry', tab);
    }
    await tap('tab', 'battle');
    await tap('launch', 'campaign');
    await p.waitForSelector('#field canvas');
    assert.equal(await p.locator('.epoch-canvas').count(), 0);
    await p.waitForTimeout(400);
    for (let i = 0; i < 65 && !rows.some((r) => r[3] === 'art-open' && r[5] === 'talents'); i++)
      await p.waitForTimeout(100);
    const events = rows.filter((r) => r[2] === 'button' && r[3].startsWith('art-')).map((r) => r.slice(3, 6));
    for (const screen of ['hall', 'battle', 'deck', 'talents'])
      assert(
        events.some(([k, , s]) => k === 'art-open' && s === screen),
        screen,
      );
    for (const [k, values] of Object.entries({
      'art-hero': ['136', '244', '144', '145'],
      'art-page': ['136'],
      'art-form': Object.keys(forms),
      'art-motion': ['live2d', 'static'],
    }))
      for (const v of values)
        assert(
          events.some(([key, x, s]) => k === key && x === v && s === 'gallery'),
          k + ' ' + v,
        );
    assert.deepEqual(
      events.filter((x) => x[0] === 'art-page').map((x) => x[1]),
      ['136', '145', '136'],
    );
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      path.join(out, 'measurements.json'),
      JSON.stringify({ sizes, evidence, balances, events, errors }, null, 2),
    );
    console.log('PASS gallery', evidence.length, 'layouts', events.length, 'actions');
  } catch (e) {
    console.log('fixture', errors, await p.evaluate(() => window.audit));
    await snap('failure');
    throw e;
  }
}
(async () => {
  const b = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--use-gl=angle'],
  });
  try {
    await run(b);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
