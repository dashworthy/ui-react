import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      // The package's own entries, so a test can mock an entry by the name the app imports it by.
      '@dashworthy/ui-react/grid': resolve(__dirname, 'src/grid.ts'),
      '@dashworthy/ui-react/widgets': resolve(__dirname, 'src/widgets.ts'),
      '@dashworthy/ui-react': resolve(__dirname, 'src/index.ts'),
      '@dashworthy/visualizations-react': resolve(__dirname, '../visualizations-react/src/index.ts'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./vitest.setup.ts'],
  },
});
