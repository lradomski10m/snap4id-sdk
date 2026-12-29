import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: [
      {
        // `examples/` imports this package by name, as a partner does. In the published SDK that name is the built
        // `dist/`, a second copy of the error classes the tests throw from `src/`, so `instanceof` would fail.
        // Text, not a regex literal: the export renames the scope by plain text.
        find: new RegExp('^@snap4id-sdk/partner-api$'),
        replacement: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
      },
    ],
  },
});
