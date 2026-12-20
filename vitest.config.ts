import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/{component,acceptance,static}/**/*.test.ts'],
    coverage: {
      include: ['src/core/**'],
      thresholds: { lines: 90, branches: 80 },
    },
  },
});
