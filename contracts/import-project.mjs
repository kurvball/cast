import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const into = path.resolve(process.argv[2]);
const here = path.dirname(fileURLToPath(import.meta.url));
const cast = path.join(into, 'node_modules', '@kurvball', 'cast');

mkdirSync(cast, { recursive: true });
cpSync(
  path.join(here, '..', 'docs', 'samples', 'guides', 'import', 'captures'),
  path.join(into, 'captures'),
  {
    recursive: true,
  },
);
writeFileSync(
  path.join(into, 'package.json'),
  JSON.stringify({ name: 'import-fixture', private: true, type: 'module' }),
);
writeFileSync(path.join(into, 'cast.config.mjs'), "export default { roles: ['roles/*.ts'] };\n");
writeFileSync(
  path.join(cast, 'package.json'),
  JSON.stringify({ name: '@kurvball/cast', type: 'module', exports: './index.js' }),
);
writeFileSync(
  path.join(cast, 'index.js'),
  `export * from ${JSON.stringify(path.join(here, '..', 'src', 'index.ts'))};\n`,
);
