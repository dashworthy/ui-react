import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/grid.ts', 'src/widgets.ts', 'src/headless.ts', 'src/versions.ts', 'src/docs.ts', 'src/problems.ts', 'src/run-tree.ts', 'src/run-timeline.ts'],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  external: ['react', 'react-dom'],
});
