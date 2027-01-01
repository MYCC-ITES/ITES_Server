import { defineConfig } from 'vite';
import { cpSync, createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const apiTarget = process.env.ITES_API_PROXY_TARGET || 'http://127.0.0.1:5000';
const pdfjsRoot = resolve(root, 'node_modules/pdfjs-dist');

const pages = [
  'index',
  'about',
  'achievements',
  'works',
  'work',
  'news',
  'news-detail',
  'team',
  'team-detail',
  'contact',
  'join',
  'search',
  'easter-egg',
  'brand',
  'console',
  '404',
];

const cleanPages = {
  '/about': '/about.html',
  '/achievements': '/achievements.html',
  '/works': '/works.html',
  '/news': '/news.html',
  '/team': '/team.html',
  '/contact': '/contact.html',
  '/join': '/join.html',
  '/search': '/search.html',
  '/easter-egg': '/easter-egg.html',
  '/brand': '/brand.html',
  '/console-9f3c2a7e': '/console.html',
};

function htmlPartials() {
  return {
    name: 'ites-html-partials',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html.replace(/<!--\s*@include\s+([\w-]+)\s*-->/g, (_, name) =>
          readFileSync(resolve(root, 'src/partials', `${name}.html`), 'utf8'),
        );
      },
    },
  };
}

function cleanUrls() {
  return {
    name: 'ites-clean-urls',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const path = url.pathname === '/' ? '/' : url.pathname.replace(/\/+$/, '');
        let target = cleanPages[path];
        if (!target) {
          if (/^\/works\/[^/]+$/.test(path)) target = '/work.html';
          else if (/^\/news\/[^/]+$/.test(path)) target = '/news-detail.html';
          else if (/^\/team\/[^/]+$/.test(path)) target = '/team-detail.html';
        }
        if (target) req.url = `${target}${url.search}`;
        next();
      });
    },
  };
}

function pdfjsAssets() {
  let outDir = '';
  const prefixes = [
    ['/pdfjs/cmaps/', resolve(pdfjsRoot, 'cmaps')],
    ['/pdfjs/standard_fonts/', resolve(pdfjsRoot, 'standard_fonts')],
  ];

  return {
    name: 'ites-pdfjs-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url || '/', 'http://localhost');
        for (const [prefix, sourceDir] of prefixes) {
          if (!url.pathname.startsWith(prefix)) {
            continue;
          }
          let relative;
          try {
            relative = decodeURIComponent(url.pathname.slice(prefix.length));
          } catch (error) {
            res.statusCode = 400;
            res.end('Invalid PDF.js asset path');
            return;
          }
          const target = resolve(sourceDir, relative);
          if (
            !target.startsWith(`${sourceDir}${sep}`) ||
            !existsSync(target) ||
            !statSync(target).isFile()
          ) {
            next();
            return;
          }
          res.statusCode = 200;
          res.setHeader('Cache-Control', 'public, max-age=3600');
          res.setHeader(
            'Content-Type',
            extname(target) === '.js' ? 'text/javascript' : 'application/octet-stream',
          );
          createReadStream(target).pipe(res);
          return;
        }
        next();
      });
    },
    closeBundle() {
      if (!outDir) {
        return;
      }
      for (const name of ['cmaps', 'standard_fonts']) {
        const source = resolve(pdfjsRoot, name);
        if (existsSync(source)) {
          cpSync(source, join(outDir, 'pdfjs', name), { recursive: true, force: true });
        }
      }
    },
  };
}

export default defineConfig({
  base: '/',
  plugins: [htmlPartials(), cleanUrls(), pdfjsAssets()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
      '/uploads': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
      '/uploads': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: Object.fromEntries(pages.map((page) => [page, resolve(root, `${page}.html`)])),
    },
  },
});
