import { defineConfig } from 'vite';

export default defineConfig({
  root: 'plugin',
  build: {
    target: 'es2022',
    rollupOptions: {
      input: 'plugin/module.tsx',
      external: ['react', '@grafana/data', '@grafana/ui'],
      preserveEntrySignatures: 'strict',
      output: { format: 'system', entryFileNames: 'module.js', inlineDynamicImports: true }
    }
  }
});
