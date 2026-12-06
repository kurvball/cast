import { CastError } from '../errors.ts';
import { canonical, hashOf, isObject, type JsonObject } from '../json.ts';
import { joined, writeTold, type Role } from '../role.ts';
import type { SystemPromptMode } from './claude-code.ts';
import { roleRef, sectionRefs, type RoleRef, type SectionRef } from './common.ts';

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];
export const SETTING_SOURCES = ['user', 'project', 'local'] as const;
export type SettingSource = (typeof SETTING_SOURCES)[number];
export const PERMISSION_MODES = [
  'default',
  'acceptEdits',
  'bypassPermissions',
  'plan',
  'dontAsk',
  'auto',
] as const;
export type PermissionMode = (typeof PERMISSION_MODES)[number];
export const THINKING_DISPLAYS = ['summarized', 'omitted'] as const;
export type ThinkingDisplay = (typeof THINKING_DISPLAYS)[number];

export type AgentSdkThinking =
  | { type: 'adaptive'; display?: ThinkingDisplay }
  | { type: 'enabled'; budgetTokens?: number; display?: ThinkingDisplay }
  | { type: 'disabled' };

export type AgentSdkMcpServer =
  | { type?: 'stdio'; command: string; args?: string[]; env?: Record<string, string> }
  | { type: 'sse' | 'http'; url: string; headers?: Record<string, string> };

export interface AgentSdkLaunch {
  settings?: string | JsonObject;
  toolServer?: AgentSdkMcpServer;
  mcpServers?: Readonly<Record<string, AgentSdkMcpServer>>;
  additionalDirectories?: readonly string[];
}

export interface AgentSdkOptions {
  model?: string;
  fallbackModel?: string;
  effort?: Effort;
  thinking?: 'adaptive' | AgentSdkThinking;
  systemPrompt?: SystemPromptMode;
  launch?: AgentSdkLaunch;
}

export type AgentSdkSystemPrompt = string | { type: 'preset'; preset: 'claude_code'; append?: string };

export interface AgentSdkQueryOptions {
  systemPrompt: AgentSdkSystemPrompt;
  model?: string;
  fallbackModel?: string;
  effort?: Effort;
  thinking?: AgentSdkThinking;
  settingSources?: SettingSource[];
  settings?: string | JsonObject;
  mcpServers?: Record<string, AgentSdkMcpServer>;
  allowedTools?: string[];
  disallowedTools?: string[];
  additionalDirectories?: string[];
  permissionMode?: PermissionMode;
}

export interface AgentSdkRendering {
  readonly v: 1;
  readonly target: 'agent-sdk';
  readonly role: RoleRef;
  readonly turn?: string;
  readonly hash: string;
  readonly sections: readonly SectionRef[];
  readonly prompt: string;
  readonly options: AgentSdkQueryOptions;
}

const OPTION_KEYS = ['model', 'fallbackModel', 'effort', 'thinking', 'systemPrompt', 'launch'];
const LAUNCH_KEYS = ['settings', 'toolServer', 'mcpServers', 'additionalDirectories'];

const SERVER_SHAPE = '{ command, args?, env? } or { type: "sse" | "http", url, headers? }';

function isServer(value: unknown): boolean {
  if (!isObject(value)) return false;
  if (value.type === undefined || value.type === 'stdio')
    return typeof value.command === 'string' && value.command !== '';
  return (value.type === 'sse' || value.type === 'http') && typeof value.url === 'string' && value.url !== '';
}

const THINKING_SHAPE =
  '"adaptive", or {type: "adaptive", display?}, {type: "enabled", budgetTokens?, display?} or {type: "disabled"}, display being summarized or omitted';

function plainJson<T>(value: T): T | undefined {
  try {
    const copy = JSON.parse(JSON.stringify(value)) as T;
    return canonical(copy) === canonical(value) ? copy : undefined;
  } catch {
    return undefined;
  }
}

function thinkingProblem(given: unknown): boolean {
  if (given === 'adaptive') return false;
  const thinking = plainJson(given);
  if (!isObject(thinking)) return true;
  const keys: Record<string, readonly string[]> = {
    adaptive: ['type', 'display'],
    enabled: ['type', 'budgetTokens', 'display'],
    disabled: ['type'],
  };
  const allowed = typeof thinking.type === 'string' ? keys[thinking.type] : undefined;
  if (allowed === undefined || Object.keys(thinking).some((key) => !allowed.includes(key))) return true;
  const { budgetTokens, display } = thinking;
  if (budgetTokens !== undefined && (!Number.isInteger(budgetTokens) || (budgetTokens as number) < 1))
    return true;
  return display !== undefined && !(THINKING_DISPLAYS as readonly unknown[]).includes(display);
}

function settingsFit(settings: unknown): boolean {
  if (typeof settings === 'string') return settings !== '';
  return isObject(settings) && plainJson(settings) !== undefined;
}

function checkOptions(id: string, options: AgentSdkOptions): void {
  const refuse = (says: string): never => {
    throw new CastError('render', `Role ${id}: ${says}`);
  };
  for (const key of Object.keys(options))
    if (!OPTION_KEYS.includes(key))
      refuse(`the agent-sdk options have no \`${key}\`: ${OPTION_KEYS.join(', ')}.`);
  for (const key of ['model', 'fallbackModel'] as const)
    if (options[key] !== undefined && (typeof options[key] !== 'string' || options[key] === ''))
      refuse(`the agent-sdk option ${key} must be text.`);
  if (options.thinking !== undefined && thinkingProblem(options.thinking))
    refuse(`the agent-sdk option thinking is ${THINKING_SHAPE}.`);
  if (options.effort !== undefined && !(EFFORTS as readonly string[]).includes(options.effort))
    refuse(`the agent-sdk option effort is one of ${EFFORTS.join(', ')}.`);
  if (options.systemPrompt !== undefined && !['none', 'append', 'replace'].includes(options.systemPrompt))
    refuse('the agent-sdk option systemPrompt is none, append or replace.');
  const launch = (options.launch ?? {}) as Record<string, unknown>;
  for (const key of Object.keys(launch))
    if (!LAUNCH_KEYS.includes(key))
      refuse(`the agent-sdk launch values have no \`${key}\`: ${LAUNCH_KEYS.join(', ')}.`);
  if (launch.settings !== undefined && !settingsFit(launch.settings))
    refuse(
      "the agent-sdk launch value settings is a settings file's path, or the settings themselves as an object.",
    );
  if (launch.toolServer !== undefined && !isServer(launch.toolServer))
    refuse(
      `the agent-sdk launch value toolServer is the role's tool server's config, as an object: ${SERVER_SHAPE}.`,
    );
  if (
    launch.mcpServers !== undefined &&
    (!isObject(launch.mcpServers) || !Object.values(launch.mcpServers).every((server) => isServer(server)))
  )
    refuse(`the agent-sdk launch value mcpServers maps each server name to its config: ${SERVER_SHAPE}.`);
  const dirs = launch.additionalDirectories;
  if (
    dirs !== undefined &&
    (!Array.isArray(dirs) || dirs.some((dir) => typeof dir !== 'string' || dir === ''))
  )
    refuse('the agent-sdk launch value additionalDirectories is a list of paths.');
}

function settingSourcesOf(id: string, sources: string | undefined): SettingSource[] | undefined {
  if (sources === undefined) return undefined;
  const list = sources === '' ? [] : sources.split(',').map((source) => source.trim());
  for (const source of list) {
    if (!(SETTING_SOURCES as readonly string[]).includes(source)) {
      throw new CastError(
        'render',
        `Role ${id}: its settingSources names "${source}", and the Agent SDK takes ${SETTING_SOURCES.join(', ')}.`,
      );
    }
  }
  return list as SettingSource[];
}

export function renderAgentSdk<I>(role: Role<I>, input: I, options: AgentSdkOptions = {}): AgentSdkRendering {
  checkOptions(role.id, options);
  const writing = writeTold(role, input);
  const native = role.native['claude-code'] ?? {};
  const mode = options.systemPrompt ?? 'none';
  const split = mode !== 'none';
  if (split && writing.items.some((item) => item.stabilities.has('run') && item.stabilities.size > 1)) {
    throw new CastError(
      'render',
      `Role ${role.id}: a top-level group mixes per-run sections with fixed or per-project ones, so the system prompt can't take its fixed text: split the group, or keep everything in the prompt.`,
    );
  }
  const stable = writing.items.filter((item) => !item.stabilities.has('run'));
  const told = split ? writing.items.filter((item) => item.stabilities.has('run')) : writing.items;
  const prompt = `${joined(
    told.map((item) => item.text),
    role.join,
  )}${role.end}`;
  const systemText = joined(
    stable.map((item) => item.text),
    role.join,
  );
  if (split && systemText === '')
    throw new CastError(
      'render',
      `Role ${role.id}: nothing fixed or per-project is written, so there is no system prompt to give.`,
    );
  if (prompt === '' || (split && prompt === role.end))
    throw new CastError('render', `Role ${role.id}: nothing is left for the prompt, the first user message.`);
  const model = options.model ?? role.defaults.model;
  const { fallbackModel } = options;
  if (
    fallbackModel !== undefined &&
    model !== undefined &&
    fallbackModel.split(',').some((each) => each.trim() === model)
  )
    throw new CastError(
      'render',
      `Role ${role.id}: its fallback model is its model, "${model}": the SDK falls back to another model.`,
    );
  const effort = options.effort ?? (role.defaults.effort as Effort | undefined);
  const thinking: AgentSdkThinking | undefined =
    options.thinking === 'adaptive' ? { type: 'adaptive' } : plainJson(options.thinking);
  if (effort !== undefined && !(EFFORTS as readonly string[]).includes(effort))
    throw new CastError(
      'render',
      `Role ${role.id}: its effort, "${effort}", is not one the Agent SDK takes: ${EFFORTS.join(', ')}.`,
    );
  const launch = options.launch ?? {};
  if (launch.toolServer !== undefined && role.toolServer === null)
    throw new CastError(
      'render',
      `Role ${role.id}: the launch gives a tool server's config, and the role names no toolServer to serve.`,
    );
  if (role.toolServer !== null && launch.mcpServers !== undefined && role.toolServer in launch.mcpServers)
    throw new CastError(
      'render',
      `Role ${role.id}: mcpServers names "${role.toolServer}", the role's own tool server: give its config as toolServer.`,
    );
  const systemPrompt: AgentSdkSystemPrompt =
    mode === 'replace'
      ? systemText
      : { type: 'preset', preset: 'claude_code', ...(mode === 'append' ? { append: systemText } : {}) };
  const allowedTools = [
    ...(role.toolServer === null ? [] : [`mcp__${role.toolServer}`]),
    ...(native.allowedTools ?? []),
  ];
  const disallowedTools = [...(native.disallowedTools ?? [])];
  const settingSources = settingSourcesOf(role.id, native.settingSources);
  const permissionMode = native.permissionMode as PermissionMode | undefined;
  if (permissionMode !== undefined && !(PERMISSION_MODES as readonly string[]).includes(permissionMode))
    throw new CastError(
      'render',
      `Role ${role.id}: its permissionMode, "${permissionMode}", is not one the Agent SDK takes: ${PERMISSION_MODES.join(', ')}.`,
    );
  const mcpServers: Record<string, AgentSdkMcpServer> = {
    ...(role.toolServer !== null && launch.toolServer !== undefined
      ? { [role.toolServer]: launch.toolServer }
      : {}),
    ...launch.mcpServers,
  };
  const queryOptions: AgentSdkQueryOptions = {
    systemPrompt,
    ...(model === undefined ? {} : { model }),
    ...(fallbackModel === undefined ? {} : { fallbackModel }),
    ...(effort === undefined ? {} : { effort }),
    ...(thinking === undefined ? {} : { thinking: plainJson(thinking)! }),
    ...(settingSources === undefined ? {} : { settingSources }),
    ...(launch.settings === undefined ? {} : { settings: plainJson(launch.settings)! }),
    ...(Object.keys(mcpServers).length === 0 ? {} : { mcpServers }),
    ...(allowedTools.length === 0 ? {} : { allowedTools }),
    ...(disallowedTools.length === 0 ? {} : { disallowedTools }),
    ...(launch.additionalDirectories === undefined || launch.additionalDirectories.length === 0
      ? {}
      : { additionalDirectories: [...launch.additionalDirectories] }),
    ...(permissionMode === undefined ? {} : { permissionMode }),
  };
  return {
    v: 1,
    target: 'agent-sdk',
    role: roleRef(role as Role<unknown>),
    hash: hashOf({
      allowedTools,
      disallowedTools,
      effort: effort ?? null,
      ...(fallbackModel === undefined ? {} : { fallbackModel }),
      model: model ?? null,
      permissionMode: native.permissionMode ?? null,
      prompt,
      settingSources: settingSources ?? null,
      systemPrompt,
      ...(thinking === undefined ? {} : { thinking }),
    }),
    sections: sectionRefs(writing.sections),
    prompt,
    options: queryOptions,
  };
}
