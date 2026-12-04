import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMMANDS } from '../../src/usage.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CONTENT = fileURLToPath(new URL('../src/content/docs/', import.meta.url));
const PUBLIC_SCHEMAS = fileURLToPath(new URL('../public/schema/v1/', import.meta.url));
const EDIT = 'https://github.com/kurvball/cast/edit/main';

interface Page {
  path: string;
  title: string;
  description: string;
  type: string;
  editUrl: string;
  source: string;
}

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
  'x-added-in'?: string;
}

function mdxSafe(text: string): string {
  let fenced = false;
  return text
    .split('\n')
    .map((line) => {
      const fence = /^\s*```/.test(line);
      if (fence) fenced = !fenced;
      if (fenced || fence) return line;
      return line
        .split(/(`[^`]*`)/)
        .map((part) =>
          part.startsWith('`')
            ? part
            : part.replace(/[{}]/g, (brace) => `\\${brace}`).replace(/<(?!\/?[A-Z])/g, '&lt;'),
        )
        .join('');
    })
    .join('\n');
}

function page(meta: Page, imports: string[], body: string[]): void {
  const file = join(CONTENT, meta.path);
  mkdirSync(dirname(file), { recursive: true });
  rmSync(file.replace(/\.mdx$/, '.md'), { force: true });
  const components = '../'.repeat(meta.path.split('/').length + 1);
  writeFileSync(
    file,
    [
      '---',
      `title: ${meta.title}`,
      `description: ${meta.description}`,
      `type: ${meta.type}`,
      `editUrl: ${meta.editUrl}`,
      '---',
      '',
      `import DontEditWarning from '${components}components/DontEditWarning.astro';`,
      ...imports.map((name) => `import ${name} from '${components}components/${name}.astro';`),
      '',
      `<DontEditWarning source="${meta.source}" />`,
      '',
      body.join('\n'),
      '',
    ].join('\n'),
  );
}

const since = (version: string): string => `<Since v="${version}" />`;

function cli(): string[] {
  const sections = COMMANDS.flatMap((command) => [
    `## ${command.name === '--version' ? 'rolecast --version' : `rolecast ${command.name}`}`,
    '',
    since(command.since),
    '',
    mdxSafe(command.says),
    '',
    'Its usage:',
    '',
    '```sh title="Terminal"',
    command.synopsis,
    '```',
    '',
    ...(command.options.length === 0
      ? []
      : [
          '| Option | Means | Added in |',
          '| --- | --- | --- |',
          ...command.options.map(
            (option) =>
              `| \`${`${option.flag}${option.value ? ` ${option.value}` : ''}`.replaceAll('|', '\\|')}\` | ${mdxSafe(option.says).replaceAll('|', '\\|')}${option.values ? ` ${option.values.map((each) => `\`${each.value}\` ${since(each.since)}`).join(', ')}` : ''} | ${since(option.since)} |`,
          ),
          '',
        ]),
    `It exits with ${mdxSafe(command.exits)}`,
    '',
    'For example:',
    '',
    '```sh title="Terminal"',
    `pnpm exec ${command.example}`,
    '```',
    '',
  ]);
  return [
    'Run `rolecast` from inside the project, through your package manager: `pnpm exec rolecast`, `yarn rolecast` or',
    '`npx --no-install rolecast`. It finds `cast.config.ts` in the folder you run it from, or the nearest one above it.',
    'The command is `rolecast`, not `cast`: other tools already own that name.',
    '',
    '| Exit code | Means |',
    '| --- | --- |',
    '| 0 | It did what it was asked, and nothing failed. |',
    '| 1 | It ran, and something failed: a check, a validation or a fake run. |',
    "| 2 | It couldn't run: the command line, the config, a role or an input is wrong. It says why on stderr. |",
    '',
    'Every command that takes `--json` prints one JSON object. The [JSON contract](/reference/json/) describes each.',
    '',
    ...sections,
  ];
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
    const says = mdxSafe(value.description ?? '').replaceAll('|', '\\|');
    const added = value['x-added-in'] === undefined ? '' : ` ${since(value['x-added-in'])}`;
    rows.push(`| \`${path}\` | ${mdxSafe(typeOf(value)).replaceAll('|', '\\|')} | ${says}${added} |`);
    if (value.type === 'object') rows.push(...fields(value, `${path}.`));
    if (value.type === 'array' && value.items?.type === 'object')
      rows.push(...fields(value.items, `${path}[].`));
  }
  return rows;
}

function json(): string[] {
  const folder = join(ROOT, 'schema', 'v1');
  const sections = readdirSync(folder)
    .filter((file) => file.endsWith('.schema.json') && file !== 'common.schema.json')
    .sort()
    .flatMap((file) => {
      const name = file.replace(/\.schema\.json$/, '');
      const schema = JSON.parse(readFileSync(join(folder, file), 'utf8')) as Schema;
      const sample = join(folder, 'samples', `${name}.json`);
      const rows = fields(schema);
      return [
        `## ${mdxSafe(schema.title ?? name)}`,
        '',
        since(schema['x-added-in'] ?? 'unreleased'),
        '',
        `${mdxSafe(schema.description ?? '')} Its schema is \`schema/v1/${file}\`.`,
        '',
        ...(rows.length > 0 ? ['| Field | Type | Means |', '| --- | --- | --- |', ...rows, ''] : []),
        ...(existsSync(sample)
          ? [
              'A real sample, kept in `schema/v1/samples/` and validated by a test:',
              '',
              `\`\`\`json title="schema/v1/samples/${name}.json"`,
              readFileSync(sample, 'utf8').trim(),
              '```',
              '',
            ]
          : []),
      ];
    });
  return [
    'Every command that takes `--json` prints one JSON object on stdout and nothing else. Each carries `"v": 1` and has',
    'a JSON Schema in `schema/v1/`, shipped in the package as `@kurvball/cast/schema/v1/<name>.schema.json` and served',
    'at its `$id`, `https://cast.kurvball.ca/schema/v1/<name>.schema.json`. A refusal prints',
    '`{"v": 1, "ok": false, "error": {"code", "says"}}`. A new optional field is added within v1; a field that changes or',
    'goes is a new folder, `schema/v2/`, and a major release.',
    '',
    '`rolecast check --gate` prints instead the gate answer every Kurvball tool gives a pull request, whose shape is',
    '`https://marquee.kurvball.ca/schema/v1/check.schema.json#/$defs/answer`. It exits 0 when `ok` is true and',
    '1 when it is false. [Cast at a gate](/guides/check/) shows one.',
    '',
    ...sections,
  ];
}

function changelog(): string[] {
  const text = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
  const start = text.indexOf('\n## ');
  return [
    'Cast follows [semantic versioning](https://semver.org/spec/v2.0.0.html). This page is `CHANGELOG.md`, which each',
    'release writes from its changesets.',
    mdxSafe(start === -1 ? '\nNo version is released yet.' : text.slice(start)),
  ];
}

function publishSchemas(): void {
  const folder = join(ROOT, 'schema', 'v1');
  rmSync(PUBLIC_SCHEMAS, { recursive: true, force: true });
  mkdirSync(PUBLIC_SCHEMAS, { recursive: true });
  for (const file of readdirSync(folder).filter((each) => each.endsWith('.schema.json'))) {
    copyFileSync(join(folder, file), join(PUBLIC_SCHEMAS, file));
  }
}

publishSchemas();
mkdirSync(fileURLToPath(new URL('../public/', import.meta.url)), { recursive: true });
copyFileSync(
  join(ROOT, 'skill', 'cast', 'SKILL.md'),
  fileURLToPath(new URL('../public/SKILL.md', import.meta.url)),
);
page(
  {
    path: 'reference/cli.mdx',
    title: 'CLI',
    description:
      'Every rolecast command and its options, generated from the command definitions in src/usage.ts.',
    type: 'reference',
    editUrl: `${EDIT}/src/usage.ts`,
    source: 'src/usage.ts',
  },
  ['Since'],
  cli(),
);
page(
  {
    path: 'reference/json.mdx',
    title: 'JSON contract',
    description: 'What each rolecast command prints with --json, generated from the JSON Schemas Cast ships.',
    type: 'reference',
    editUrl: `${EDIT}/schema/v1/`,
    source: 'schema/v1/',
  },
  ['Since'],
  json(),
);
page(
  {
    path: 'changelog.mdx',
    title: 'Changelog',
    description: 'What changed in each version of Cast, generated from CHANGELOG.md.',
    type: 'changelog',
    editUrl: `${EDIT}/CHANGELOG.md`,
    source: 'CHANGELOG.md',
  },
  [],
  changelog(),
);
