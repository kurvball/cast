import { existsSync, globSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CastError } from './errors.ts';
import { isObject } from './json.ts';
import { isRole, type Role } from './role.ts';

export interface CastConfig {
  roles: readonly string[];
  lock?: string;
  check?: {
    tools?: readonly string[];
    ignoreToolNames?: readonly string[] | Readonly<Record<string, readonly string[]>>;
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
      const ignore = check.ignoreToolNames;
      const lists = (list: unknown) => Array.isArray(list) && list.every((name) => typeof name === 'string');
      if (
        ignore !== undefined &&
        !lists(ignore) &&
        !(isObject(ignore) && Object.values(ignore).every(lists))
      ) {
        problems.push(
          '`check.ignoreToolNames` is a list of tool names `check` never looks for in text, or one list per role id ("*" for every role).',
        );
      }
    }
  }
  if (problems.length > 0)
    throw new CastError('config', `${where} doesn't read:\n  ${problems.join('\n  ')}`);
  return value as unknown as CastConfig;
}

async function importModule(file: string): Promise<Record<string, unknown>> {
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

export async function loadProject(cwd: string): Promise<Project> {
  const configFile = findConfig(cwd);
  if (!configFile)
    throw new CastError(
      'no_config',
      'No cast.config.ts here or above. Write one that names your role modules: export default defineConfig({ roles: ["roles/*.ts"] }).',
    );
  const root = path.dirname(configFile);
  const loaded = await importModule(configFile);
  const config = settle(loaded.default, configFile);
  const files = [
    ...new Set(
      config.roles.flatMap((pattern) =>
        globSync(pattern, { cwd: root }).map((file) => path.resolve(root, file)),
      ),
    ),
  ].sort();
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
