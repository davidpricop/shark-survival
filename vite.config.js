import { defineConfig } from 'vite';

// base './' so the build works under https://<user>.github.io/<repo>/;
// the build goes to docs/, which GitHub Pages serves from the main branch
export default defineConfig({
  base: './',
  build: { outDir: 'docs', emptyOutDir: true, license: { fileName: 'licenses.md' } },
});
