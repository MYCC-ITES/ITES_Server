import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const apiTarget = process.env.ITES_API_PROXY_TARGET || 'http://127.0.0.1:5000';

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

export default defineConfig({
  base: '/',
  plugins: [htmlPartials(), cleanUrls()],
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
