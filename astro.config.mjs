// @ts-check
import { defineConfig } from 'astro/config';

export default defineConfig({
  // GitHub Pages project site: https://vision-eer.github.io/website/
  // `base` is required — without it every asset and internal link resolves
  // against the domain root and 404s. Remove it if a custom domain is added.
  site: 'https://vision-eer.github.io',
  base: '/website',
  trailingSlash: 'never',
  build: { inlineStylesheets: 'auto' },
  devToolbar: { enabled: false },
});
