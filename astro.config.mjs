import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

const basePath = process.env.PUBLIC_BASE_PATH || '/';
const siteUrl = process.env.PUBLIC_SITE_URL || 'https://ryzone.de';

export default defineConfig({
  site: siteUrl,
  base: basePath,
  output: 'static',
  build: {
    format: 'directory',
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
