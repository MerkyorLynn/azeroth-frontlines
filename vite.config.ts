import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { lastmod, topics } from './tools/guide-pages.mjs';

// Proxy only the exact game socket. Keep the browser's Origin unchanged.
const proxy = { '^/pvp$': { target: 'http://127.0.0.1:8787', ws: true } };

function normalizePublicOrigin(raw = '') {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  const parsed = new URL(trimmed);
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password ||
      parsed.search || parsed.hash || /[&<>"'\\]/.test(trimmed)) {
    throw new Error('VITE_PUBLIC_ORIGIN requires a public HTTP(S) URL without credentials, query or fragment');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

// Patch the built HTML only. Development and portable archives keep relative links.
function publicOriginSeo(): Plugin {
  let outDir: string;
  return {
    name: 'azeroth-public-origin-seo',
    apply: 'build',
    configResolved(cfg) {
      outDir = path.resolve(cfg.root, cfg.build.outDir);
    },
    writeBundle() {
      const origin = normalizePublicOrigin(process.env.VITE_PUBLIC_ORIGIN);
      const rsi = !!origin && process.env.VITE_PUBLIC_RSI === '1';
      const pages = [
        { section: '', label: '开始游戏' },
        { section: 'guide/', label: '玩法百科与羁绊图鉴' },
        ...topics.map(({ slug, label }) => ({ section: `guide/${slug}/`, label })),
      ];
      const cover = 'assets/ui/warcraft-dual-faction-hall.jpg';
      const escapeText = (s = '') => s.trim().replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      const owner = escapeText(process.env.VITE_PUBLIC_COPYRIGHT);
      const filing = escapeText(process.env.VITE_PUBLIC_ICP);
      const credit = origin && [
        owner && `<span>${owner}</span>`,
        filing && `<a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">${filing}</a>`,
      ].join('');
      for (const { section } of pages) {
        const file = path.join(outDir, section, 'index.html');
        const url = origin + '/' + section;
        const base = '../'.repeat(section.split('/').length - 1) || './';
        const head = origin
          ? `<link rel="canonical" href="${url}" />\n    <meta property="og:url" content="${url}" />`
          : '';
        let html = fs.readFileSync(file, 'utf8')
          .replace('<!--__PUBLIC_ORIGIN_HEAD__-->', () => head)
          .replace('<!--__PUBLIC_CREDIT__-->', () => credit ? `<div class="site-credit" data-publisher>${credit}</div>` : '')
          .replace('<!--__PUBLIC_RSI_LINK__-->', rsi ? `<a class="btn btn-ghost" href="${base}rsi/">📊 RSI 自进化实时审计台</a>` : '')
          .replace('<!--__PUBLIC_RSI_FOOTER__-->', rsi ? `<a href="${base}rsi/">RSI 自进化审计台</a>${section ? ' ·' : ''}` : '');
        if (html.includes('__PUBLIC_') || (origin && !html.includes(head)))
          throw new Error('Incomplete public metadata in ' + file);
        if (origin) {
          for (const attr of ['property="og:image"', 'name="twitter:image"']) {
            const prefix = `<meta ${attr} content="`;
            const relative = `${prefix}${base}${cover}"`;
            const absolute = `${prefix}${origin}/${cover}"`;
            if (html.split(attr).length !== 2 || !html.includes(relative))
              throw new Error(`Expected one ${attr} with ${base}${cover} in ${file}`);
            html = html.replace(relative, () => absolute);
          }
        }
        fs.writeFileSync(file, html);
      }
      if (!origin) return;
      if (rsi) pages.push({ section: 'rsi/', label: 'RSI 自进化实时审计台' });
      const entries = [...pages.map(p => p.section), 'llms.txt', 'llms-full.txt'];
      const xmlOrigin = escapeText(origin);
      const sitemap = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...entries.map(page => `  <url><loc>${xmlOrigin}/${page}</loc><lastmod>${lastmod}</lastmod></url>`),
        '</urlset>', '',
      ].join('\n');
      fs.writeFileSync(path.join(outDir, 'sitemap.xml'), sitemap);
      const list = [
        '', '## 在线入口', '',
        ...pages.map(({ section, label }) => `- [${label}](${origin}/${section})`),
        `- [疾速战役](${origin}/?pace=quick)`, '',
      ].join('\n');
      for (const file of ['llms.txt', 'llms-full.txt'])
        fs.appendFileSync(path.join(outDir, file), list);
    },
  };
}

export default defineConfig({
  plugins: [publicOriginSeo()],
  preview: { proxy },
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
  server: {
    proxy,
    host: '0.0.0.0',
    port: 5175,
  },
});
