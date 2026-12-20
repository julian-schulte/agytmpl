import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

const basePath = process.env.PUBLIC_BASE_PATH || '/';
const siteUrl = process.env.PUBLIC_SITE_URL || 'https://ryzone.de';

const COMPONENT_ROUTE_RX = /^\/(skills|agents|commands|settings|hooks|mcps|mods|plugins)\/[^/]+(?:\/[^/]+)?\/?$/;

function componentRouteRewritePlugin() {
  const applyRewrite = (req, _res, next) => {
    const rawUrl = req.url || '';
    const [pathname, query] = rawUrl.split('?');
    if (COMPONENT_ROUTE_RX.test(pathname)) {
      req.url = '/component/' + (query ? `?${query}` : '');
    }
    next();
  };
  return {
    name: 'agytmpl-component-route-rewrite',
    configureServer(server) {
      server.middlewares.use(applyRewrite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(applyRewrite);
    },
  };
}

export default defineConfig({
  site: siteUrl,
  base: basePath,
  output: 'static',
  build: {
    format: 'directory',
  },
  vite: {
    plugins: [tailwindcss(), componentRouteRewritePlugin()],
  },
});
