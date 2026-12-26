import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/{component,acceptance,static}/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    coverage: {
      include: ['src/core/**', 'src/app/**', 'src/cli/**'],
      // 入口は、まとめたものを別のプロセスで動かして確かめる（AT-04）
      exclude: ['src/cli/main.ts'],
      thresholds: { lines: 90, branches: 80 },
    },
  },
});
