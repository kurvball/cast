import { fileURLToPath } from 'node:url';
import { defineProject } from 'vitest/config';

export default defineProject({
  resolve: {
    alias: [
      {
        find: /^@kurvball\/cast\/schema\/v1\/(.*)$/,
        replacement: fileURLToPath(new URL('./schema/v1/$1', import.meta.url)),
      },
      { find: /^@kurvball\/cast$/, replacement: fileURLToPath(new URL('./src/index.ts', import.meta.url)) },
    ],
  },
  test: {
    name: '@kurvball/cast',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'test/**/*.test.ts', 'docs/samples/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
