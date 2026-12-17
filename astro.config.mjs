import { defineConfig } from 'astro/config';

const base = process.env.GITHUB_PAGES_BASE || '/';
const site = process.env.SITE_URL || 'https://maisonaurum.example';

export default defineConfig({
  site,
  base,
  output: 'static',
  trailingSlash: 'ignore',
  build: {
    inlineStylesheets: 'always',
  },
});
