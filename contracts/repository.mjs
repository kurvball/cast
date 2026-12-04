import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const into = path.resolve(process.argv[2]);
const here = path.dirname(fileURLToPath(import.meta.url));
const source = path.join(here, '..', 'src', 'index.ts');
const sameEveryRun = '2026-01-01T00:00:00Z';
const env = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Cast',
  GIT_AUTHOR_EMAIL: 'cast@example.com',
  GIT_COMMITTER_NAME: 'Cast',
  GIT_COMMITTER_EMAIL: 'cast@example.com',
  GIT_AUTHOR_DATE: sameEveryRun,
  GIT_COMMITTER_DATE: sameEveryRun,
};
const git = (...args) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: into, env, stdio: 'ignore' });
const roles = path.join(into, 'roles');
const edit = (file, from, to) => {
  const at = path.join(into, file);
  const text = readFileSync(at, 'utf8');
  if (!text.includes(from)) throw new Error(`${file} has no "${from}"`);
  writeFileSync(at, text.replace(from, to));
};

mkdirSync(into, { recursive: true });
cpSync(path.join(here, 'project'), into, { recursive: true });
for (const file of readdirSync(roles))
  edit(path.join('roles', file), "'../../../src/index.ts'", JSON.stringify(source));
mkdirSync(path.join(into, '.changeset'));
writeFileSync(path.join(into, '.changeset', 'config.json'), '{}\n');
git('init', '-q', '-b', 'main');
git('add', '-A');
git('commit', '-qm', 'Two roles');
git('checkout', '-qb', 'change');
edit('roles/greeter.ts', 'You greet one person by name.', 'You greet one person warmly, by name.');
edit('roles/greeter.ts', 'version: 1', 'version: 2');
edit('roles/answerer.ts', 'You answer one question.', 'You answer one question, briefly.');
writeFileSync(
  path.join(into, '.changeset', 'warmer-greeter.md'),
  '---\n---\n\nThe greeter is warmer.\n\n```announce\ncast: greeter\ncast: helper\nwords\n```\n',
);
git('add', '-A');
git('commit', '-qm', 'A warmer greeter, a briefer answerer');
