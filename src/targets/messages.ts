import { CastError } from '../errors.ts';
import { isObject, sha256, type JsonObject, type JsonValue } from '../json.ts';
import { joined, writeTold, type Role } from '../role.ts';
import { roleRef, sectionRefs, thinkingOf, type RoleRef, type SectionRef } from './common.ts';

export interface MessagesOptions {
  model?: string;
  effort?: string;
  maxTokens?: number;
  thinking?: 'adaptive' | JsonObject;
}

export interface MessagesRendering {
  readonly v: 1;
  readonly target: 'messages';
  readonly role: RoleRef;
  readonly turn?: string;
  readonly hash: string;
  readonly sections: readonly SectionRef[];
  readonly request: JsonObject;
  readonly body: JsonObject;
}

export const RESERVED_KEYS = [
  'messages',
  'system',
  'thinking',
  'output_config',
  'tools',
  'tool_choice',
  'model',
  'max_tokens',
] as const;

function checkOptions(id: string, options: MessagesOptions): void {
  if (typeof options !== 'object' || options === null)
    throw new CastError('render', `Role ${id}: the messages options must be an object.`);
  const keys = ['model', 'effort', 'maxTokens', 'thinking'];
  for (const key of Object.keys(options)) {
    if (!keys.includes(key))
      throw new CastError(
        'render',
        `Role ${id}: the messages options have no \`${key}\`: ${keys.join(', ')}.`,
      );
  }
  for (const key of ['model', 'effort'] as const) {
    const value = options[key];
    if (value !== undefined && (typeof value !== 'string' || value === '')) {
      throw new CastError('render', `Role ${id}: the messages option ${key} must be text.`);
    }
  }
  if (options.maxTokens !== undefined && (!Number.isInteger(options.maxTokens) || options.maxTokens < 1)) {
    throw new CastError(
      'render',
      `Role ${id}: the messages option maxTokens must be a whole number, 1 or more.`,
    );
  }
  if (options.thinking !== undefined && options.thinking !== 'adaptive' && !isObject(options.thinking)) {
    throw new CastError(
      'render',
      `Role ${id}: the messages option thinking is "adaptive", or the object the API takes.`,
    );
  }
}

function outputConfigOf(role: Role<unknown>, effort: string | undefined): JsonObject | undefined {
  const contract = role.contract;
  const format =
    'schema' in contract && contract.mode !== 'prompt'
      ? { schema: contract.providerSchema ?? contract.schema, type: 'json_schema' }
      : undefined;
  const config: JsonObject = {};
  if (format) config.format = format;
  if (effort !== undefined) config.effort = effort;
  return Object.keys(config).length === 0 ? undefined : config;
}

function toolsOf(role: Role<unknown>): JsonValue[] | undefined {
  if (role.tools.length === 0) return undefined;
  return role.tools.map((declared) => {
    const out: JsonObject = {
      description: declared.description,
      input_schema: declared.inputSchema,
      name: declared.name,
    };
    if (declared.strict === true) out.strict = true;
    return out;
  });
}

export function renderMessages<I>(role: Role<I>, input: I, options: MessagesOptions = {}): MessagesRendering {
  checkOptions(role.id, options);
  const writing = writeTold(role, input);
  const any = role as Role<unknown>;
  for (const item of writing.items) {
    if (item.stabilities.has('run') && item.stabilities.size > 1) {
      throw new CastError(
        'render',
        `Role ${role.id}: a top-level group mixes per-run sections with fixed or per-project ones. For the Messages API each top-level item goes either to system or to the user turn: split the group.`,
      );
    }
  }
  const user = writing.items.filter((item) => item.stabilities.has('run'));
  const stable = writing.items.filter((item) => !item.stabilities.has('run'));
  const runText = joined(
    user.map((item) => item.text),
    role.join,
  );
  if (runText === '') {
    throw new CastError(
      'render',
      `Role ${role.id}: a messages rendering needs text for the user turn, and this input writes none.`,
    );
  }
  const userText = `${runText}${role.end}`;
  const systemText = joined(
    stable.map((item) => item.text),
    role.join,
  );
  const model = options.model ?? role.defaults.model;
  const maxTokens = options.maxTokens ?? role.defaults.maxTokens;
  if (model === undefined)
    throw new CastError(
      'render',
      `Role ${role.id}: a messages rendering needs a model, from its defaults or the render options.`,
    );
  if (maxTokens === undefined)
    throw new CastError(
      'render',
      `Role ${role.id}: a messages rendering needs max_tokens, from its defaults (maxTokens) or the render options.`,
    );
  const request: JsonObject = { messages: [{ content: [{ text: userText, type: 'text' }], role: 'user' }] };
  if (systemText !== '') request.system = systemText;
  const thinking = thinkingOf(options.thinking ?? role.defaults.thinking);
  if (thinking !== undefined) request.thinking = thinking;
  const outputConfig = outputConfigOf(any, options.effort ?? role.defaults.effort);
  if (outputConfig !== undefined) request.output_config = outputConfig;
  const tools = toolsOf(any);
  if (tools !== undefined) request.tools = tools;
  const body: JsonObject = { ...request, model };
  for (const [key, value] of Object.entries(role.native.messages ?? {})) {
    if ((RESERVED_KEYS as readonly string[]).includes(key)) {
      throw new CastError(
        'render',
        `Role ${role.id}: the native messages option "${key}" is a field Cast renders itself.`,
      );
    }
    body[key] = value;
  }
  body.max_tokens = maxTokens;
  return {
    v: 1,
    target: 'messages',
    role: roleRef(any),
    hash: sha256(JSON.stringify(body)),
    sections: sectionRefs(writing.sections),
    request,
    body,
  };
}
