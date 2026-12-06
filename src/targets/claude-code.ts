import { CastError } from '../errors.ts';
import { hashOf } from '../json.ts';
import { joined, writeTold, type Role } from '../role.ts';
import { roleRef, sectionRefs, type RoleRef, type SectionRef } from './common.ts';

export type SystemPromptMode = 'none' | 'append' | 'replace';

export interface Launch {
  settings?: string;
  toolServerConfig?: string;
  mcpConfig?: readonly string[];
  addDirs?: readonly string[];
}

export interface ClaudeCodeOptions {
  model?: string;
  effort?: string;
  systemPrompt?: SystemPromptMode;
  launch?: Launch;
}

export interface ClaudeCodeRendering {
  readonly v: 1;
  readonly target: 'claude-code';
  readonly role: RoleRef;
  readonly turn?: string;
  readonly hash: string;
  readonly sections: readonly SectionRef[];
  readonly firstMessage: string;
  readonly systemPrompt?: { readonly mode: 'append' | 'replace'; readonly text: string };
  readonly args: readonly string[];
}

function checkOptions(id: string, options: ClaudeCodeOptions): void {
  const known = ['model', 'effort', 'systemPrompt', 'launch'];
  for (const key of Object.keys(options)) {
    if (!known.includes(key))
      throw new CastError(
        'render',
        `Role ${id}: the claude-code options have no \`${key}\`: ${known.join(', ')}.`,
      );
  }
  for (const key of ['model', 'effort'] as const) {
    const value = options[key];
    if (value !== undefined && (typeof value !== 'string' || value === ''))
      throw new CastError('render', `Role ${id}: the claude-code option ${key} must be text.`);
  }
  if (options.systemPrompt !== undefined && !['none', 'append', 'replace'].includes(options.systemPrompt)) {
    throw new CastError(
      'render',
      `Role ${id}: the claude-code option systemPrompt is none, append or replace.`,
    );
  }
  const launch = (options.launch ?? {}) as Record<string, unknown>;
  for (const key of Object.keys(launch)) {
    if (!['settings', 'toolServerConfig', 'mcpConfig', 'addDirs'].includes(key)) {
      throw new CastError(
        'render',
        `Role ${id}: the launch values have no \`${key}\`: settings, toolServerConfig, mcpConfig, addDirs.`,
      );
    }
  }
  for (const key of ['settings', 'toolServerConfig']) {
    if (launch[key] !== undefined && (typeof launch[key] !== 'string' || launch[key] === ''))
      throw new CastError('render', `Role ${id}: the launch value ${key} is a file's path.`);
  }
  for (const key of ['mcpConfig', 'addDirs']) {
    const value = launch[key];
    if (
      value !== undefined &&
      (!Array.isArray(value) || value.some((each) => typeof each !== 'string' || each === ''))
    ) {
      throw new CastError('render', `Role ${id}: the launch value ${key} is a list of paths.`);
    }
  }
}

export function renderClaudeCode<I>(
  role: Role<I>,
  input: I,
  options: ClaudeCodeOptions = {},
): ClaudeCodeRendering {
  checkOptions(role.id, options);
  const writing = writeTold(role, input);
  const native = role.native['claude-code'] ?? {};
  const mode = options.systemPrompt ?? 'none';
  if (
    mode !== 'none' &&
    writing.items.some((item) => item.stabilities.has('run') && item.stabilities.size > 1)
  ) {
    throw new CastError(
      'render',
      `Role ${role.id}: a top-level group mixes per-run sections with fixed or per-project ones, so the system prompt can't take its fixed text: split the group, or keep everything in the first message.`,
    );
  }
  const launch = options.launch ?? {};
  const split = mode !== 'none';
  const stable = writing.items.filter((item) => !item.stabilities.has('run'));
  const told = split ? writing.items.filter((item) => item.stabilities.has('run')) : writing.items;
  const firstMessage = `${joined(
    told.map((item) => item.text),
    role.join,
  )}${role.end}`;
  const systemText = joined(
    stable.map((item) => item.text),
    role.join,
  );
  if (split && systemText === '') {
    throw new CastError(
      'render',
      `Role ${role.id}: nothing fixed or per-project is written, so there is no system prompt to give.`,
    );
  }
  if (split && firstMessage === role.end) {
    throw new CastError(
      'render',
      `Role ${role.id}: with the system prompt split off, nothing per-run is left for the first message.`,
    );
  }
  const model = options.model ?? role.defaults.model;
  const effort = options.effort ?? role.defaults.effort;
  if (effort !== undefined && model === undefined) {
    throw new CastError(
      'render',
      `Role ${role.id}: an effort needs a model: Cast renders --effort only beside --model.`,
    );
  }
  if (launch.toolServerConfig !== undefined && role.toolServer === null) {
    throw new CastError(
      'render',
      `Role ${role.id}: the launch gives a tool server's config, and the role names no toolServer to allow.`,
    );
  }
  const allowed = [
    ...(role.toolServer !== null && launch.toolServerConfig !== undefined ? [`mcp__${role.toolServer}`] : []),
    ...(native.allowedTools ?? []),
  ];
  const disallowed = native.disallowedTools ?? [];
  const mcpFiles = [
    ...(launch.toolServerConfig === undefined ? [] : [launch.toolServerConfig]),
    ...(launch.mcpConfig ?? []),
  ];
  const args = [
    ...(native.settingSources === undefined ? [] : ['--setting-sources', native.settingSources]),
    ...(launch.settings === undefined ? [] : ['--settings', launch.settings]),
    ...(model === undefined ? [] : ['--model', model]),
    ...(effort === undefined ? [] : ['--effort', effort]),
    ...(mcpFiles.length === 0 ? [] : ['--mcp-config', ...mcpFiles]),
    ...(allowed.length === 0 ? [] : ['--allowedTools', ...allowed]),
    ...(disallowed.length === 0 ? [] : ['--disallowedTools', disallowed.join(',')]),
    ...(launch.addDirs ?? []).flatMap((dir) => ['--add-dir', dir]),
    ...(split ? [mode === 'append' ? '--append-system-prompt' : '--system-prompt', systemText] : []),
    ...(native.permissionMode === undefined ? [] : ['--permission-mode', native.permissionMode]),
    '--',
    firstMessage,
  ];
  const systemPrompt = split ? { mode: mode as 'append' | 'replace', text: systemText } : undefined;
  const any = role as Role<unknown>;
  return {
    v: 1,
    target: 'claude-code',
    role: roleRef(any),
    hash: hashOf({
      allowedTools: allowed,
      disallowedTools: disallowed,
      effort: effort ?? null,
      firstMessage,
      model: model ?? null,
      permissionMode: native.permissionMode ?? null,
      settingSources: native.settingSources ?? null,
      systemPrompt: systemPrompt ?? null,
    }),
    sections: sectionRefs(writing.sections),
    firstMessage,
    ...(systemPrompt === undefined ? {} : { systemPrompt }),
    args,
  };
}
