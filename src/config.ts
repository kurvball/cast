import { existsSync, globSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CastError } from './errors.ts';
import { ignoreProblems, type IgnoredToolName } from './check.ts';
import { isObject } from './json.ts';
import { isRole, type Role } from './role.ts';

export interface CastConfig {
  roles: readonly string[];
  lock?: string;
  check?: {
    tools?: readonly string[];
    ignoreToolNames?: readonly IgnoredToolName[];
  };
}

export interface Project {
  readonly root: string;
  readonly configFile: string;
  readonly config: CastConfig;
  readonly roles: readonly Loaded[];
  readonly lockFile: string;
}

export interface Loaded {
  readonly role: Role<unknown>;
  readonly file: string;
}

export const defineConfig = (config: CastConfig): CastConfig => config;

const NAMES = ['cast.config.ts', 'cast.config.mts', 'cast.config.js', 'cast.config.mjs'];
const KEYS = new Set(['roles', 'lock', 'check']);

export function findConfigIn(folder: string): string | null {
  for (const name of NAMES) {
    const file = path.join(folder, name);
    if (existsSync(file)) return file;
  }
  return null;
}

export function findConfig(from: string): string | null {
  let folder = path.resolve(from);
  for (;;) {
    for (const name of NAMES) {
      const file = path.join(folder, name);
      if (existsSync(file)) return file;
    }
    const parent = path.dirname(folder);
    if (parent === folder) return null;
    folder = parent;
  }
}

function settle(value: unknown, file: string): CastConfig {
  const where = path.basename(file);
  if (!isObject(value))
    throw new CastError(
      'config',
      `${where} must export a config as its default: export default defineConfig({ roles: [...] }).`,
    );
  const problems: string[] = [];
  for (const key of Object.keys(value))
    if (!KEYS.has(key)) problems.push(`\`${key}\` isn't a key Cast reads: ${[...KEYS].join(', ')}.`);
  if (
    !Array.isArray(value.roles) ||
    value.roles.length === 0 ||
    !value.roles.every((entry) => typeof entry === 'string')
  ) {
    problems.push('`roles` is a list of role modules or glob patterns, such as ["roles/*.ts"].');
  }
  if (value.lock !== undefined && typeof value.lock !== 'string')
    problems.push('`lock` is the path of the lock file.');
  const check = value.check;
  if (check !== undefined) {
    const names = (key: string) =>
      isObject(check) &&
      (check[key] === undefined ||
        (Array.isArray(check[key]) && check[key].every((name) => typeof name === 'string')));
    if (!isObject(check)) problems.push('`check` is an object: { tools, ignoreToolNames }.');
    else {
      for (const key of Object.keys(check)) {
        if (key !== 'tools' && key !== 'ignoreToolNames')
          problems.push(`\`check.${key}\` isn't a key Cast reads: tools, ignoreToolNames.`);
      }
      if (!names('tools'))
        problems.push(
          '`check.tools` is a list of every tool name your product runs, so check can find one a role names and lacks.',
        );
      problems.push(...ignoreProblems(check.ignoreToolNames));
    }
  }
  if (problems.length > 0)
    throw new CastError('config', `${where} doesn't read:\n  ${problems.join('\n  ')}`);
  return value as unknown as CastConfig;
}

export const pathIn = (root: string, file: string): string =>
  path.relative(root, file).split(path.sep).join('/');

export async function importModule(file: string): Promise<Record<string, unknown>> {
  try {
    return (await import(pathToFileURL(file).href)) as Record<string, unknown>;
  } catch (error) {
    if (error instanceof CastError) throw error;
    const said = error instanceof Error ? error.message : String(error);
    const hint = /ERR_UNSUPPORTED|Unknown file extension|Cannot find module .*\.js'/.test(said)
      ? " If Node can't strip this module's TypeScript, run rolecast with your loader: NODE_OPTIONS='--import <loader>'."
      : '';
    throw new CastError('config', `Cast couldn't import ${file}: ${said}${hint}`);
  }
}

export interface Configured {
  readonly root: string;
  readonly configFile: string;
  readonly config: CastConfig;
}

export async function configAt(cwd: string): Promise<Configured> {
  const configFile = findConfig(cwd);
  if (!configFile)
    throw new CastError(
      'no_config',
      'No cast.config.ts here or above. Write one that names your role modules: export default defineConfig({ roles: ["roles/*.ts"] }).',
    );
  const loaded = await importModule(configFile);
  return { root: path.dirname(configFile), configFile, config: settle(loaded.default, configFile) };
}

export const roleFilesOf = ({ root, config }: Configured): string[] =>
  [
    ...new Set(
      config.roles.flatMap((pattern) =>
        globSync(pattern, { cwd: root }).map((file) => path.resolve(root, file)),
      ),
    ),
  ].sort((a, b) => {
    const [x, y] = [pathIn(root, a), pathIn(root, b)];
    return x < y ? -1 : x > y ? 1 : 0;
  });

export async function loadProject(cwd: string): Promise<Project> {
  const configured = await configAt(cwd);
  const { root, configFile, config } = configured;
  const files = roleFilesOf(configured);
  if (files.length === 0)
    throw new CastError('config', `No module matches ${config.roles.join(', ')} in ${root}.`);
  const roles: Loaded[] = [];
  const seen = new Map<string, Loaded>();
  for (const file of files) {
    const exports = await importModule(file);
    for (const value of new Set(Object.values(exports))) {
      if (!isRole(value)) continue;
      const other = seen.get(value.id);
      if (other !== undefined && other.role !== value) {
        const where = other.file === file ? `twice in ${file}` : `in ${other.file} and ${file}`;
        throw new CastError('config', `Two roles have the id "${value.id}": ${where}.`);
      }
      if (other === undefined) {
        const entry = { role: value, file };
        roles.push(entry);
        seen.set(value.id, entry);
      }
    }
  }
  return { root, configFile, config, roles, lockFile: path.resolve(root, config.lock ?? 'cast.lock.json') };
}

export function roleNamed(project: Project, id: string): Loaded {
  const found = project.roles.find((loaded) => loaded.role.id === id);
  if (!found) {
    const ids = project.roles.map((loaded) => loaded.role.id).join(', ');
    throw new CastError('no_role', `No role has the id "${id}". The roles here: ${ids || 'none'}.`);
  }
  return found;
}
