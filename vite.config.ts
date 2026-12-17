import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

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
      const rsi = process.env.VITE_PUBLIC_RSI === '1';
      const cover = 'assets/ui/warcraft-dual-faction-hall.jpg';
      const escapeText = (s = '') => s.trim().replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      const owner = escapeText(process.env.VITE_PUBLIC_COPYRIGHT);
      const filing = escapeText(process.env.VITE_PUBLIC_ICP);
      const credit = [
        owner && `<span>${owner}</span>`,
        filing && `<a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">${filing}</a>`,
      ].join('');
      for (const section of ['', 'guide/']) {
        const file = path.join(outDir, section, 'index.html');
        const url = origin + '/' + section;
        const head = origin
          ? `<link rel="canonical" href="${url}" />\n    <meta property="og:url" content="${url}" />`
          : '';
        let html = fs.readFileSync(file, 'utf8')
          .replace('<!--__PUBLIC_ORIGIN_HEAD__-->', head)
          .replace('<!--__PUBLIC_CREDIT__-->', () => credit ? `<div class="site-credit">${credit}</div>` : '')
          .replace('<!--__PUBLIC_RSI_LINK__-->', rsi ? '<a class="btn btn-ghost" href="../rsi/">📊 RSI 自进化实时审计台</a>' : '')
          .replace('<!--__PUBLIC_RSI_FOOTER__-->', rsi ? '<a href="../rsi/">RSI 自进化审计台</a> ·' : '');
        if (origin) {
          html = html.replaceAll(`content="${section ? '..' : '.'}/${cover}"`, `content="${origin}/${cover}"`);
          if (!html.includes(head) || html.split(`content="${origin}/${cover}"`).length !== 3)
            throw new Error('Missing canonical or social card tags in ' + file);
        }
        fs.writeFileSync(file, html);
      }
      if (!origin) return;
      const entries = ['', 'guide/', ...(rsi ? ['rsi/'] : []), 'llms.txt'];
      const sitemap = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...entries.map(page => `  <url><loc>${origin}/${page}</loc></url>`),
        '</urlset>', '',
      ].join('\n');
      fs.writeFileSync(path.join(outDir, 'sitemap.xml'), sitemap);
      const list = [
        '', '## 在线入口', '',
        `- [开始游戏](${origin}/)`,
        `- [疾速战役](${origin}/?pace=quick)`,
        `- [玩法百科与羁绊图鉴](${origin}/guide/)`,
        ...(rsi ? [`- [RSI 自进化实时审计台](${origin}/rsi/)`] : []), '',
      ].join('\n');
      fs.appendFileSync(path.join(outDir, 'llms.txt'), list);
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
