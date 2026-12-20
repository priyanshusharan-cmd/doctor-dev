import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // benchmarks.test.ts is a standalone ts-node script, run separately by `npm test`
    exclude: ['src/tests/**', 'node_modules/**', 'dist/**'],
  },
});
