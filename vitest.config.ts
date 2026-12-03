import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: '@kurvball/cast',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'test/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
