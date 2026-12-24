import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Plugin } from 'esbuild';
import { defineConfig } from 'tsup';

/**
 * A `?raw` import, read as Vite reads it in the tests, Storybook and an app
 * that builds the source: the file's text, as a string. The markdown entry
 * reads mermaid's single-file build and the diagram frame's runtime so, to
 * put them in the frame's srcdoc. The text is bundled into dist, so an app
 * needs no `?raw` support of its own.
 */
const raw: Plugin = {
  name: 'raw',
  setup(build) {
    build.onResolve({ filter: /\?raw$/ }, (args) => {
      const path = args.path.slice(0, -'?raw'.length);

      return {
        path: path.startsWith('.') ? join(args.resolveDir, path) : createRequire(join(args.resolveDir, 'importer.js')).resolve(path),
        namespace: 'raw',
      };
    });
    build.onLoad({ filter: /.*/, namespace: 'raw' }, async (args) => ({ contents: await readFile(args.path, 'utf8'), loader: 'text' }));
  },
};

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
});
