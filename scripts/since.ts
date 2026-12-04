import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const PATTERNS: [RegExp, (version: string) => string][] = [
  [/since: 'unreleased'/g, (version) => `since: '${version}'`],
  [/"x-added-in": "unreleased"/g, (version) => `"x-added-in": "${version}"`],
  [/<Since v="unreleased" \/>/g, (version) => `<Since v="${version}" />`],
];

export function stamp(text: string, version: string): string {
  return PATTERNS.reduce((current, [pattern, replace]) => current.replace(pattern, replace(version)), text);
}

function files(folder: string, extensions: RegExp): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : files(path, extensions);
    return extensions.test(entry.name) ? [path] : [];
  });
}

export function stampAll(root: string, version: string): string[] {
  const targets = [
    join(root, 'src', 'usage.ts'),
    ...files(join(root, 'schema', 'v1'), /\.schema\.json$/),
    ...files(join(root, 'docs', 'src', 'content', 'docs'), /\.mdx$/),
  ];
  return targets.filter((file) => {
    const text = readFileSync(file, 'utf8');
    const stamped = stamp(text, version);
    if (stamped === text) return false;
    writeFileSync(file, stamped);
    return true;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
  const changed = stampAll(ROOT, version);
  process.stdout.write(
    changed.length === 0
      ? `Nothing was unreleased: no file to stamp with ${version}.\n`
      : `Stamped ${version} where ${changed.length} ${changed.length === 1 ? 'file said' : 'files said'} "unreleased".\n`,
  );
}
