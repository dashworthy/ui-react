import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/grid.ts', 'src/widgets.ts'],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  external: ['react', 'react-dom'],
});
