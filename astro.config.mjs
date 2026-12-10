// @ts-check
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://example.com', // replace with the real domain before deploying
  trailingSlash: 'never',
  build: { inlineStylesheets: 'auto' },
  devToolbar: { enabled: false },
});
