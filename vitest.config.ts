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
      '@dashworthy/ui-react/versions': resolve(__dirname, 'src/versions.ts'),
      '@dashworthy/ui-react/docs': resolve(__dirname, 'src/docs.ts'),
      '@dashworthy/ui-react/problems': resolve(__dirname, 'src/problems.ts'),
      '@dashworthy/ui-react/code': resolve(__dirname, 'src/code.ts'),
      '@dashworthy/ui-react/diff': resolve(__dirname, 'src/diff.ts'),
      '@dashworthy/ui-react/branch-graph': resolve(__dirname, 'src/branch-graph.ts'),
      '@dashworthy/ui-react/run-tree': resolve(__dirname, 'src/run-tree.ts'),
      '@dashworthy/ui-react/time-split': resolve(__dirname, 'src/time-split.ts'),
      '@dashworthy/ui-react/lanes': resolve(__dirname, 'src/lanes.ts'),
      '@dashworthy/ui-react/handoff': resolve(__dirname, 'src/handoff.ts'),
      '@dashworthy/ui-react/sequence': resolve(__dirname, 'src/sequence.ts'),
      '@dashworthy/ui-react/timeline': resolve(__dirname, 'src/timeline.ts'),
      '@dashworthy/ui-react/run-timeline': resolve(__dirname, 'src/run-timeline.ts'),
      '@dashworthy/ui-react/inbox': resolve(__dirname, 'src/inbox.ts'),
      '@dashworthy/ui-react/crew': resolve(__dirname, 'src/crew.ts'),
      '@dashworthy/ui-react/fleet': resolve(__dirname, 'src/fleet.ts'),
      '@dashworthy/ui-react/markdown': resolve(__dirname, 'src/markdown.ts'),
      '@dashworthy/ui-react': resolve(__dirname, 'src/index.ts'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    // scripts/ holds the release guard, which publishing runs, and its tests.
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
    setupFiles: ['./vitest.setup.ts'],
    // Only for a test that hangs, not one that is slow. A busy machine took 89s for a test that takes 4s alone,
    // and vitest checks a test that runs without awaiting only once it ends, so a shorter timeout measured the
    // machine. A test that bounds its own time does so in CPU time, which waiting for a core does not count
    // (src/test-timing.ts).
    testTimeout: 120_000,
    // A hook gets as long as a test, for the same reason: a hook that starts a server or a workflow runs as slowly
    // on a busy machine as a test does.
    hookTimeout: 120_000,
  },
});
