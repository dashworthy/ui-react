import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      // The package's own entries, so a test can mock an entry by the name the app imports it by.
      '@dashworthy/ui-react/grid': resolve(__dirname, 'src/grid.ts'),
      '@dashworthy/ui-react/widgets': resolve(__dirname, 'src/widgets.ts'),
      '@dashworthy/ui-react/headless': resolve(__dirname, 'src/headless.ts'),
      '@dashworthy/ui-react/run-tree': resolve(__dirname, 'src/run-tree.ts'),
      '@dashworthy/ui-react/run-timeline': resolve(__dirname, 'src/run-timeline.ts'),
      '@dashworthy/ui-react': resolve(__dirname, 'src/index.ts'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./vitest.setup.ts'],
    // The grid's tests click through popovers and dialogs, up to 2.5s each alone, and passed 5s on a busy machine.
    testTimeout: 20_000,
  },
});
