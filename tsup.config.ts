import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/grid.ts', 'src/widgets.ts', 'src/headless.ts', 'src/versions.ts', 'src/docs.ts', 'src/problems.ts', 'src/code.ts', 'src/diff.ts', 'src/run-tree.ts', 'src/time-split.ts', 'src/lanes.ts', 'src/handoff.ts', 'src/sequence.ts', 'src/timeline.ts', 'src/run-timeline.ts', 'src/inbox.ts', 'src/crew.ts', 'src/fleet.ts', 'src/branch-graph.ts', 'src/markdown.ts'],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  external: ['react', 'react-dom'],
});
