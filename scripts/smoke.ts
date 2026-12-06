import assert from 'node:assert/strict';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const KEEP = process.argv.includes('--keep');
const WINDOWS = process.platform === 'win32';

function run(command: string, args: string[], cwd: string, input?: string): SpawnSyncReturns<string> {
  const options = { cwd, encoding: 'utf8' as const, maxBuffer: 64 * 1024 * 1024, input };
  if (!WINDOWS || command === process.execPath) return spawnSync(command, args, options);
  const line = [command, ...args].map((part) => (/[\s"&|<>^]/.test(part) ? `"${part}"` : part)).join(' ');
  return spawnSync(line, { ...options, shell: true });
}

function must(command: string, args: string[], cwd: string): string {
  const done = run(command, args, cwd);
  assert.equal(done.status, 0, `${command} ${args.join(' ')} failed:\n${done.stderr}${done.stdout}`);
  return done.stdout;
}

function smoke(): void {
  const work = mkdtempSync(join(tmpdir(), 'cast-smoke-'));
  try {
    must('pnpm', ['pack', '--pack-destination', work], ROOT);
    const tarball = readdirSync(work).find((name) => name.endsWith('.tgz'));
    assert.ok(tarball, 'pnpm pack wrote no tarball');
    const project = join(work, 'project');
    mkdirSync(project);
    writeFileSync(
      join(project, 'package.json'),
      `${JSON.stringify({ name: 'smoke', private: true, type: 'module' }, null, 2)}\n`,
    );
    must('npm', ['install', '--no-audit', '--no-fund', '--no-package-lock', join(work, tarball)], project);
    const installed = join(project, 'node_modules', '@kurvball', 'cast');
    for (const file of [
      'dist/cli.js',
      'dist/index.js',
      'dist/index.d.ts',
      'LICENSE',
      'README.md',
      'skill/cast/SKILL.md',
    ]) {
      assert.ok(existsSync(join(installed, file)), `the package has no ${file}`);
    }
    const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
    const bin = join(project, 'node_modules', '.bin', WINDOWS ? 'rolecast.cmd' : 'rolecast');
    assert.equal(must(bin, ['--version'], project).trim(), manifest.version);
    assert.match(must(bin, ['help'], project), /^Usage: rolecast <command>/);
    const unknown = run(bin, ['nope'], project);
    assert.equal(unknown.status, 2, 'an unknown command exits with 2');
    must(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "import { VERSION } from '@kurvball/cast'; if (!VERSION) process.exit(1);",
      ],
      project,
    );
    mkdirSync(join(project, 'roles'));
    writeFileSync(join(project, 'cast.config.ts'), "export default { roles: ['roles/*.ts'] };\n");
    writeFileSync(
      join(project, 'roles', 'greeter.ts'),
      [
        "import { identity, role, task } from '@kurvball/cast';",
        '',
        'export const greeter = role({',
        "  id: 'greeter',",
        '  version: 1,',
        "  told: [identity('You greet people.'), task.run((input: { name: string }) => `Greet ${input.name}.`)],",
        "  defaults: { model: 'claude-haiku-5-5', maxTokens: 100 },",
        "  examples: [{ name: 'Ada', input: { name: 'Ada' } }],",
        '});',
        '',
      ].join('\n'),
    );
    const listed = JSON.parse(must(bin, ['list', '--json'], project)) as { roles: { id: string }[] };
    assert.deepEqual(
      listed.roles.map((role) => role.id),
      ['greeter'],
    );
    const rendered = JSON.parse(
      must(bin, ['render', 'greeter', '--target', 'messages', '--json'], project),
    ) as {
      body: { system: string; messages: { content: { text: string }[] }[] };
    };
    assert.equal(rendered.body.system, 'You greet people.');
    assert.equal(rendered.body.messages[0]?.content[0]?.text, 'Greet Ada.');
    assert.ok(
      existsSync(join(installed, 'schema', 'v1', 'render.schema.json')),
      'the package has no schema/v1/',
    );
    const served = run(
      bin,
      ['mcp'],
      project,
      [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list', arguments: {} } },
      ]
        .map((message) => JSON.stringify(message))
        .join('\n'),
    );
    const answers = served.stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { id: number; result: Record<string, unknown> });
    assert.equal(
      answers[0]?.result.protocolVersion,
      '2025-06-18',
      `rolecast mcp didn't initialize:\n${served.stderr}`,
    );
    const roles = answers[1]?.result.structuredContent as { roles: { id: string }[] } | undefined;
    assert.ok(roles, `rolecast mcp didn't answer the call:\n${served.stderr}`);
    assert.deepEqual(
      roles.roles.map((role) => role.id),
      ['greeter'],
      `rolecast mcp didn't list the roles:\n${served.stderr}`,
    );
    process.stdout.write(
      `Smoke: ${tarball} installs, rolecast ${manifest.version} runs from it, it renders a role, and its MCP server lists the roles.\n`,
    );
  } finally {
    if (KEEP) process.stdout.write(`Kept ${work}\n`);
    else rmSync(work, { recursive: true, force: true });
  }
}

smoke();
