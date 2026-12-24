import { defineConfig } from 'tsup';

import { afterBuild, raw } from './scripts/build-output.mjs';

export default defineConfig({
  entry: ['src/index.ts', 'src/grid.ts', 'src/widgets.ts', 'src/headless.ts', 'src/versions.ts', 'src/docs.ts', 'src/problems.ts', 'src/code.ts', 'src/diff.ts', 'src/run-tree.ts', 'src/time-split.ts', 'src/lanes.ts', 'src/handoff.ts', 'src/sequence.ts', 'src/timeline.ts', 'src/run-timeline.ts', 'src/inbox.ts', 'src/crew.ts', 'src/fleet.ts', 'src/branch-graph.ts', 'src/markdown.ts'],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  external: ['react', 'react-dom'],
  // Mermaid is a dependency, which tsup leaves to the app, but its single-file build, read as text, is bundled.
  noExternal: [/\?raw$/],
  esbuildPlugins: [raw],
  // The text chunks lose their source maps, and dist/ gets the notices for what mermaid's build bundles.
  onSuccess: async () => afterBuild('dist', process.cwd()),
});
