const { probePage, mountCandidate, fixtureBundle, fixtureOrigin, fixtureURL } = require('./probe.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const out = process.env.AF_GALLERY_OUT || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'af-gallery-'));
const base = fixtureOrigin + '/';
const collections = {
  alliance: [[245, 240, 226], [238, 242, 227, 236], [243, 237, 229], [235, 234, 233], [251, 253, 252]],
  horde: [[134, 135, 143, 125], [133, 142, 139], [127, 140, 126], [138, 148, 128], [151, 153, 152]],
};
const captions = {
  245: ['暴风父子', '瓦里安', '安度因', '格雷迈恩'],
  238: ['暗夜眷侣', '玛法里奥', '泰兰德', '珊蒂斯', '玛维'],
  243: ['白银三杰', '乌瑟尔', '弗丁', '图拉扬'],
  235: ['洛萨之子', '奥蕾莉亚', '卡德加', '洛萨'],
  251: ['龙火圣契', '阿莱克丝', '怀特', '麦迪'],
  134: ['血契兄弟', '萨尔', '格罗玛什', '雷克萨', '杜隆坦'],
  133: ['银月剑星', '萨穆罗', '索兰莉安', '洛瑟玛'],
  127: ['雷霆血蹄', '凯恩', '贝恩', '沃金'],
  138: ['邪能之血', '古尔丹', '玛诺洛斯', '卡加斯'],
  151: ['日怒鲜血', '凯尔', '兰娜', '祖尔'],
};
const bondIds = Object.values(collections).flat(2);
const leaders = [136, 244, 144, 145, 151, 251];
const expansion = new Set([151, 152, 153, 251, 252, 253]);
assert.equal(new Set(bondIds).size, 32);
assert.equal(new Set([...leaders, ...bondIds]).size, 36);
const coverage = [];
const screenshots = [];
const sizes = [
  [320, 568],
  [390, 844],
  [568, 320],
  [360, 640],
  [1280, 800],
  [844, 390],
  [1920, 1080],
];
const gallery = '.masterwork';
const forms = { present: 'ui/portraits', origin: 'epochs', ultimate: 'ui/ultimates', winter: 'winter' };
const errors = [],
  rows = [],
  assets = [],
  evidence = [];
const thumbFor = id => '/retina/' + id + (leaders.includes(id) ? '-card' : '') + '.webp?v=' +
  ([227, 235].includes(+id) ? 37 : [151, 253].includes(id) ? 34 : expansion.has(id) ? 33 : 29);

async function checkBond(page, group, team, id, checkImages = false) {
  const [bond, ...names] = captions[team[0]];
  const groupIds = collections[group].flat();
  const index = groupIds.indexOf(id);
  const details = await page.locator(gallery).evaluate(async (fig, checkImages) => {
    const find = selector => fig.querySelector(selector);
    const all = selector => [...fig.querySelectorAll(selector)];
    const pressed = action => all('[data-action="art-' + action + '"][aria-pressed=true]').map(b => b.dataset.value);
    const medals = all('.art-medallion');
    const thumbs = medals.map(b => getComputedStyle(b.querySelector('i')).backgroundImage.slice(5, -2));
    const decoded = checkImages && await Promise.all(thumbs.map(async url => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }));
    const clipped = all('figcaption, .art-gain, .art-gain div, .art-medallion').some(el =>
      el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
    return {
      group: fig.dataset.group, bond: fig.dataset.bond,
      selected: [pressed('group'), pressed('bond'), pressed('hero')],
      ids: medals.map(b => Number(b.dataset.value)),
      names: medals.map(b => b.querySelector('span')?.innerText),
      labels: all('.art-gain b').map(b => b.textContent),
      gain: find('.art-gain').innerText,
      counter: find('.art-caption small').textContent.replace(/\s/g, ''),
      arrows: all('.art-turn').map(b => Number(b.dataset.value)),
      forms: find('.art-forms').hidden, clipped, thumbs, decoded,
    };
  }, checkImages);
  assert.equal(details.group, group);
  assert.equal(details.bond, bond);
  assert.deepEqual(details.selected, [[group], [String(team[0])], [String(id)]]);
  assert.deepEqual(details.ids, team);
  assert.deepEqual(details.names, names);
  assert.deepEqual(details.labels, [
    '核心　' + names.slice(0, 2).join(' × '),
    names.length === 4 ? '任上其一（' + names.slice(2).join(' / ') + '）' : '再上' + names[2],
  ]);
  assert.match(details.gain, /满编3人.+/);
  assert(!details.gain.includes('undefined'));
  assert.equal(details.counter, String(index + 1).padStart(2, '0') + '/' + groupIds.length);
  assert.deepEqual(details.arrows, [groupIds.at(index - 1), groupIds[(index + 1) % groupIds.length]]);
  assert(details.forms && !details.clipped, JSON.stringify(details));
  assert(details.thumbs.every((url, i) => url.endsWith(thumbFor(team[i]))));
  if (checkImages) assert.deepEqual(details.decoded, team.map(() => [384, 384]));
  return details;
}

// Follow real rack and detail links in fresh saves, separately from the analytics fixture.
async function checkDeckRoutes(browser) {
  const routes = [];
  for (const [group, teams] of Object.entries(collections)) {
    const page = await probePage(browser, {
      viewport: { width: 390, height: 844 }, hasTouch: true, offline: true, reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(10000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
    const isolated = await mountCandidate(page);
    const tap = (action, value, scope = '') => page.locator(scope + ' [data-action="' + action + '"]' +
      (value ? '[data-value="' + value + '"]' : '')).first().tap();
    const portrait = async id => {
      await page.locator('.masterwork[data-motion="static"]:not([aria-busy]) .art-window > img[data-source*="/' +
        id + '.webp"]').waitFor();
      assert.equal(await page.locator('.masterwork canvas').count(), 0);
    };
    try {
      await page.goto(fixtureURL + '?hall=1');
      await tap('choose-faction', group);
      await tap('skip-guide');
      await tap('tab', 'deck');
      for (const team of teams) {
        const id = team[0];
        await tap('art-open', id, '.bond-rack');
        await portrait(id);
        await checkBond(page, group, team, id);
        if (leaders.includes(id)) {
          // The same ID can remain selected while its available forms and tabs change.
          await tap('art-group', 'myths');
          await tap('art-hero', id);
          await portrait(id);
          assert.deepEqual(await page.locator('.art-forms button:visible').evaluateAll(bs =>
            bs.map(b => b.dataset.value)), ['present', 'ultimate', 'winter']);
          await tap('art-group', group);
          await portrait(id);
          await checkBond(page, group, team, id);
          await tap('art-hero', team[1]);
          await portrait(team[1]);
          await page.keyboard.press('ArrowLeft');
          await portrait(id);
          await checkBond(page, group, team, id);
          await tap('showcase', id, gallery);
          await page.waitForSelector('.show-field canvas');
          await tap('art-page', id, '.showcase-body');
          await portrait(id);
          await checkBond(page, group, team, id);
          assert(await page.locator('.play-hero').evaluate(b => b === document.activeElement));
        }
        await tap('close');
        await tap('detail', id, '.grid-cards');
        await tap('art-open', id, '.bond-detail');
        await portrait(id);
        await checkBond(page, group, team, id);
        if (leaders.includes(id)) {
          await tap('showcase', id, gallery);
          await page.waitForSelector('.show-field canvas');
          await tap('close');
          await portrait(id);
          await checkBond(page, group, team, id);
        }
        await tap('close');
        await page.waitForSelector('[data-guide="' + id + '"]');
        assert(await page.locator('.bond-portrait-open').evaluate(b => b === document.activeElement));
        await tap('close');
        routes.push({ group, id, bond: captions[id][0], rack: true, detail: true, demoReturn: leaders.includes(id) });
      }
      await isolated();
    } catch (error) {
      await page.screenshot({ timeout: 30000, path: path.join(out, 'failed-' + group + '-route.png') });
      throw error;
    } finally {
      await page.context().close();
    }
  }
  assert.equal(routes.length, 10);
  assert.deepEqual(errors, []);
  console.log('PASS 10 rack + 10 detail routes, both shared commanders');
  return routes;
}

async function run(browser) {
  fs.mkdirSync(out, { recursive: true });
  console.log('QA', out);
  const routes = await checkDeckRoutes(browser);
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
      if (/\/(portraits|ultimates|epochs|winter)\/\d+\.webp$/.test(new URL(this.url).pathname)) pictures.add(result);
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
    const route = new URL(url).pathname;
    const sub = route === '/__frontlines_qa' ? 'index.html' : route.slice(1);
    if (sub === 'azeroth-frontlines/events' && r.request().method() === 'POST') {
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
        // Only this in-memory fixture has analytics enabled; its endpoint is
        // fulfilled by our route above, on the same non-routable .invalid origin.
        body: fixtureBundle(url, fs.readFileSync(file, 'utf8')).replace(
          /\.pathname\.startsWith\(["']\/azeroth-frontlines\/["']\)/,
          '.pathname.startsWith("/__frontlines_qa")',
        ),
      });
    return r.fulfill({ path: file });
  });
  const pick = (key, value = '', scope = '') =>
    p.locator(scope + ' [data-action="' + key + '"]' + (value ? '[data-value="' + value + '"]' : ''));
  const tap = (key, value = '', scope = '') => pick(key, value, scope).first().tap();
  const snap = async (tag) => {
    await p.waitForTimeout(215);
    await p.screenshot({ timeout: 30000, path: path.join(out, tag + '.png') });
  };
  const resize = async (width, height) => {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(85);
  };
  const save = () => p.evaluate(() => JSON.parse(localStorage.getItem('azeroth.frontlines.v4'))?.origins || []);
  const ready = async (id, form = 'present', mode = 'live2d') => {
    const source = './assets/' + forms[form] + '/' + id + '.webp' + (form === 'winter' ? '?v=59' : [227,235].includes(+id) ? '?v=37' : [151,253].includes(+id) ? '?v=34' : expansion.has(Number(id)) ? '?v=33' : bondIds.includes(Number(id)) ? '?v=29' : Number(id) === 145 ? '?v=27' : Number(id) === 136 && form !== 'origin' ? '?v=26' : [136,144].includes(Number(id)) ? '?v=24' : '');
    await p.waitForFunction(
      ({ source, mode }) => {
        const f = document.querySelector('.masterwork'),
          c = f?.querySelector('canvas'),
          img = f?.querySelector('img');
        return (
          f?.dataset.motion === mode &&
          !f.hasAttribute('aria-busy') && !f.querySelector('[data-error]') &&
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
    await p.goto(fixtureURL + '?hall=1');
    assert.equal(p.url().split('?')[0], fixtureURL);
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
    assert(!assets.some(k => k.endsWith('/chessboard.jpg')));
    assert.deepEqual(assets.filter(k => /^assets\/ui\/retina\/\d+\.webp$/.test(k) && bondIds.includes(Number(path.basename(k, '.webp')))), []);
    assert(!assets.some(k => /retina\/(15[1-4]|25[1-4])(-card)?\.webp$/.test(k)), 'new thumbnails must be lazy on the hall');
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
    assert.deepEqual(await p.locator('.art-medallion').evaluateAll(bs => bs.map(b => +b.dataset.value)), leaders);
    assert.deepEqual(await p.locator('.art-groups em').allTextContents(), ['6', '16', '16']);
    for (const id of leaders) {
      await tap('art-hero', id);
      const available = expansion.has(id) ? ['present', 'ultimate', 'winter'] : Object.keys(forms);
      assert.deepEqual(await p.locator('.art-forms button:visible').evaluateAll(bs => bs.map(b => b.dataset.value)), available);
      for (const f of available) {
        await tap('art-form', f);
        await ready(id, f);
        if (expansion.has(id)) {
          assert.deepEqual(await p.locator('.art-window > img').evaluate(img => [img.naturalWidth, img.naturalHeight]), [1024, 1536]);
          assert.equal(await p.locator('.art-equip:visible').count(), f === 'winter' ? 1 : 0);
          const thumb = await p.locator('.art-medallion[aria-pressed=true] i').evaluate(el => getComputedStyle(el).backgroundImage);
          assert(thumb.includes('/' + id + '-card.webp?v=' + (+id===151 ? 34 : 33)));
          await fit('.masterwork button', 'myth-' + id + '-' + f);
        }
        await snap(id + '-' + f);
        await tap('art-motion', 'static');
        await ready(id, f, 'static');
        await off();
        await tap('art-motion', 'live2d');
        await ready(id, f);
        assert.deepEqual(await save(), origins);
        await tap('art-immerse');
        assert.equal(await p.locator('.masterwork.immersive figcaption[inert]').count(), 1);
        await p.keyboard.press('Escape');
        assert.equal(await p.locator('.immersive').count(), 0);
        coverage.push([id, f]);
      }
    }
    await tap('art-form', 'ultimate');
    await ready(leaders.at(-1), 'ultimate');
    await p.evaluate(() => {
      for (const id of [144, 244, 136, 145])
        document.querySelector('.art-medallion[data-value="' + id + '"]').click();
    });
    await ready(145, 'ultimate');
    await p.keyboard.press('ArrowRight');
    await ready(151, 'ultimate');
    await p.keyboard.press('ArrowLeft');
    await ready(145, 'ultimate');
    for (const id of [151, 251, 136]) {
      await p.locator('.art-turn').last().tap();
      await ready(id, 'ultimate');
    }
    assert(!assets.some(k => /epochs\/(151|251)(-card)?\.webp$/.test(k)));
    await p.locator('.art-window').tap();
    await snap('live-pure');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('.immersive').count(), 0);
    await tap('showcase', 136, '.masterwork');
    await p.waitForSelector('.show-field canvas');
    assert.equal(await p.locator('.epoch-canvas').count(), 0);
    await tap('close');
    await ready(136, 'ultimate');
    const fullDownloads = () => assets.filter(k => /^assets\/ui\/portraits\/\d+\.webp$/.test(k)).length;
    for (const [group, teams] of Object.entries(collections)) {
      let count = fullDownloads();
      await tap('art-group', group);
      await ready(teams[0][0]);
      assert.equal(fullDownloads(), ++count, 'one full image per collection selection');
      assert.equal(await p.locator('.art-bonds button').count(), 5);
      for (const team of teams) {
        if (team !== teams[0]) {
          await tap('art-bond', team[0]);
          await ready(team[0]);
          assert.equal(fullDownloads(), ++count);
        }
        assert.deepEqual(
          await p.locator('.art-medallion').evaluateAll(bs => bs.map(b => Number(b.dataset.value))),
          team,
        );
        assert.equal(await p.locator('.art-equip:visible, .art-forms:visible').count(), 0);
        assert.match(await p.locator('.art-gain').innerText(), /满编/);
        for (const [width, height] of [[390, 844], [1280, 800]]) {
          await resize(width, height);
          const tag = 'bond-' + group + '-' + team[0] + '-' + width + 'x' + height;
          const details = await checkBond(p, group, team, team[0], true);
          await fit('.masterwork button', tag);
          await snap(tag);
          screenshots.push({ file: tag + '.png', width, height, ...details });
        }
        await resize(390, 844);
        for (const id of team) {
          if (id !== team[0]) {
            await tap('art-hero', id);
            await ready(id);
            assert.equal(fullDownloads(), ++count);
          }
          const selected = p.locator('.art-medallion[aria-pressed=true] i');
          assert((await selected.evaluate(el => getComputedStyle(el).backgroundImage)).includes(thumbFor(id)));
          await checkBond(p, group, team, id);
          assert.deepEqual(await p.locator('.art-window > img').evaluate(img => [img.naturalWidth, img.naturalHeight]), [1024, 1536]);
          await fit('.masterwork button', 'bond-' + id);
          await tap('art-motion', 'static');
          await ready(id, 'present', 'static');
          await off();
          await tap('art-immerse');
          assert.equal(await p.locator('.masterwork.immersive figcaption[inert]').count(), 1);
          await p.keyboard.press('Escape');
          assert.equal(await p.locator('.immersive').count(), 0);
          await tap('art-motion', 'live2d');
          await ready(id);
          assert.equal(fullDownloads(), count, 'reused decoded portrait on mode switch');
          assert.equal(await p.evaluate(() => audit.urls), 1);
          assert.deepEqual(await save(), origins);
          coverage.push([id, 'present']);
          if ([238, 134, 142, 153, 253].includes(id)) {
            for (const [w, h] of sizes) {
              await resize(w, h);
              await snap('bond-' + id + '-' + w);
              await fit('.masterwork button', 'bond-' + id + '-' + w);
              const clipped = await p.locator('.masterwork').evaluate(f => {
                const panel = f.querySelector('figcaption');
                const gain = f.querySelector('.art-gain');
                return panel.scrollWidth > panel.clientWidth + 1 || panel.scrollHeight > panel.clientHeight + 1 ||
                  gain.scrollWidth > gain.clientWidth + 1 || f.scrollHeight > f.clientHeight + 1;
              });
              assert(!clipped, 'panel ' + w + ' ' + id);
            }
            await resize(390, 844);
          }
        }
      }
      const last = teams.at(-1).at(-1);
      await tap('showcase', last, '.masterwork');
      await p.waitForSelector('.show-field canvas');
      assert.equal(await p.locator('.epoch-canvas').count(), 0);
      await tap('close');
      await ready(last);
    }
    assert.equal(screenshots.length, 20);
    assert.equal(coverage.length, 54);
    assert.equal(new Set(coverage.map(([id, form]) => id + '-' + form)).size, 52);
    assert.equal(new Set(coverage.map(([id]) => id)).size, 36);
    await tap('art-group', 'myths');
    await ready(136); // A new gallery after practice starts with the equipped form.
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
    const battleIndex = assets.length;
    await tap('choose-faction', 'alliance');
    await tap('guide-sortie');
    await p.waitForSelector('#field canvas');
    assert.equal(await p.locator('.epoch-canvas').count(), 0);
    assert(!assets.slice(battleIndex).some(k => /^assets\/ui\/portraits\/\d+\.webp$/.test(k) && bondIds.includes(Number(path.basename(k, '.webp')))));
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
      'art-hero': leaders.map(String),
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
      ['151', '145', '151', '251', '136'],
    );
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      path.join(out, 'measurements.json'),
      JSON.stringify({ sizes, coverage, screenshots, routes, evidence, balances, events, errors }, null, 2),
    );
    console.log('PASS gallery', coverage.length, 'selections, 52 paintings', evidence.length, 'layouts', events.length, 'actions');
  } catch (e) {
    console.log('fixture', errors, await p.evaluate(() => window.audit));
    await snap('failure');
    throw e;
  }
}
(async () => {
  const b = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH,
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
