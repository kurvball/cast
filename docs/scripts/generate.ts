import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { USAGE } from '../../src/usage.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CONTENT = fileURLToPath(new URL('../src/content/docs/', import.meta.url));

interface Schema {
  title?: string;
  description?: string;
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  properties?: Record<string, Schema>;
  items?: Schema;
  anyOf?: Schema[];
  oneOf?: Schema[];
  $ref?: string;
}

function write(path: string, text: string): void {
  const file = join(CONTENT, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function cli(): string {
  const blocks: { command: string; says: string[] }[] = [];
  const lines = USAGE.split('\n');
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === '');
  for (const line of lines.slice(1, end === -1 ? undefined : end)) {
    if (line.startsWith('  rolecast')) blocks.push({ command: line.trim(), says: [] });
    else if (line.trim() && blocks.length > 0) blocks.at(-1)!.says.push(line.trim());
  }
  const sections = blocks.flatMap((block) => [
    `## ${block.command.split(' ').slice(0, 2).join(' ')}`,
    '',
    '```sh',
    block.command,
    '```',
    '',
    ...(block.says.length > 0 ? [block.says.join(' '), ''] : []),
  ]);
  return [
    '---',
    'title: CLI',
    'description: Every rolecast command and its options, generated from the usage text the command prints.',
    '---',
    '',
    'Run `rolecast` from inside the project, through your package manager: `pnpm exec rolecast`, `yarn rolecast` or',
    '`npx --no-install rolecast`. The command is `rolecast`, not `cast`: other tools already own that name.',
    '',
    '| Exit code | Means |',
    '| --- | --- |',
    '| 0 | It did what it was asked, and nothing failed. |',
    '| 1 | It ran, and something failed: a check, or a validation. |',
    '| 2 | It couldn’t run: the command line or the config is wrong. It says why on stderr. |',
    '',
    ...sections,
  ].join('\n');
}

const plural = (type: string): string => (/^[a-z]+$/.test(type) ? `${type}s` : type);

function typeOf(schema: Schema): string {
  if (schema.const !== undefined) return `\`${JSON.stringify(schema.const)}\``;
  if (schema.enum) return schema.enum.map((value) => `\`${JSON.stringify(value)}\``).join(' or ');
  const choices = schema.anyOf ?? schema.oneOf;
  if (choices) return choices.map(typeOf).join(' or ');
  if (schema.$ref) return `\`${schema.$ref.split('/').at(-1)!}\``;
  if (schema.type === 'array') return `list of ${schema.items ? plural(typeOf(schema.items)) : 'values'}`;
  if (Array.isArray(schema.type)) return schema.type.join(' or ');
  return schema.type ?? 'value';
}

function fields(schema: Schema, prefix = ''): string[] {
  const rows: string[] = [];
  for (const [key, value] of Object.entries(schema.properties ?? {})) {
    const path = `${prefix}${key}`;
    rows.push(`| \`${path}\` | ${typeOf(value)} | ${(value.description ?? '').replaceAll('|', '\\|')} |`);
    if (value.type === 'object') rows.push(...fields(value, `${path}.`));
    if (value.type === 'array' && value.items?.type === 'object')
      rows.push(...fields(value.items, `${path}[].`));
  }
  return rows;
}

function json(): string {
  const folder = join(ROOT, 'schema', 'v1');
  const files = existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith('.schema.json')) : [];
  const sections = files.sort().flatMap((file) => {
    const schema = JSON.parse(readFileSync(join(folder, file), 'utf8')) as Schema;
    const rows = fields(schema);
    return [
      `## ${schema.title ?? file}`,
      '',
      `${schema.description ?? ''} Schema: \`schema/v1/${file}\`.`,
      '',
      ...(rows.length > 0 ? ['| Field | Type | Means |', '| --- | --- | --- |', ...rows, ''] : []),
    ];
  });
  return [
    '---',
    'title: The JSON contract',
    'description: What each rolecast command prints with --json, generated from the JSON Schemas Cast ships.',
    '---',
    '',
    'Every command that takes `--json` prints one JSON object on stdout and nothing else. Each carries `"v": 1` and',
    'has a JSON Schema in `schema/v1/`, shipped in the package as `@kurvball/cast/schema/v1/<name>.schema.json`. A',
    'refusal prints `{"v": 1, "ok": false, "error": {"code", "says"}}`. A new optional field is added within v1; a',
    'field that changes or goes is a new folder, `schema/v2/`, and a major release.',
    '',
    ...(sections.length > 0 ? sections : ['No command prints JSON yet: the first ones come in 0.2.0.', '']),
  ].join('\n');
}

function changelog(): string {
  const text = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
  const start = text.indexOf('\n## ');
  const body = start === -1 ? '\nNo version is released yet.\n' : text.slice(start);
  return [
    '---',
    'title: Changelog',
    'description: What changed in each version of Cast, copied from CHANGELOG.md.',
    '---',
    '',
    'Cast follows [semantic versioning](https://semver.org/spec/v2.0.0.html), and this page is `CHANGELOG.md`.',
    body,
  ].join('\n');
}

write('reference/cli.md', cli());
write('reference/json.md', json());
write('changelog.md', changelog());
