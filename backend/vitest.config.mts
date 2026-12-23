import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Whole scans with real git repositories: a busy laptop or a small CI runner needs the room
    testTimeout: 30_000,
    include: ['src/**/*.test.ts'],
    // benchmarks.test.ts is a standalone ts-node script, run separately by `npm test`
    exclude: ['src/tests/**', 'node_modules/**', 'dist/**'],
  },
});
