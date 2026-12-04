import { CastError } from '../errors.ts';
import { hashOf, type JsonObject, type JsonValue } from '../json.ts';
import { joined, writeTold, type Role } from '../role.ts';
import { roleRef, sectionRefs, thinkingOf, type RoleRef, type SectionRef } from './common.ts';

export interface MessagesOptions {
  model?: string;
  effort?: string;
  maxTokens?: number;
}

export interface MessagesRendering {
  readonly v: 1;
  readonly target: 'messages';
  readonly role: RoleRef;
  readonly hash: string;
  readonly sections: readonly SectionRef[];
  readonly request: JsonObject;
  readonly body: JsonObject;
}

const EPHEMERAL = { type: 'ephemeral' };

function textBlock(text: string, cached: boolean): JsonObject {
  return cached ? { cache_control: { ...EPHEMERAL }, text, type: 'text' } : { text, type: 'text' };
}

function systemOf(role: Role<unknown>, items: ReturnType<typeof writeTold>['items']): JsonValue | undefined {
  const stable = items.filter((item) => !item.stabilities.has('run'));
  if (!role.cache) {
    if (stable.every((item) => item.text === null)) return undefined;
    return joined(
      stable.map((item) => item.text),
      role.join,
    );
  }
  const groups = (['fixed', 'project'] as const)
    .map((stability) =>
      joined(
        stable
          .filter(
            (item) =>
              item.stabilities.has(stability) &&
              (stability === 'project' || !item.stabilities.has('project')),
          )
          .map((item) => item.text),
        role.join,
      ),
    )
    .filter((text) => text !== '');
  return groups.length === 0 ? undefined : groups.map((text) => textBlock(text, true));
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
  const writing = writeTold(role, input);
  const any = role as Role<unknown>;
  const user = writing.items.filter((item) => item.stabilities.has('run'));
  const userTexts = user.map((item) => item.text).filter((text): text is string => text !== null);
  if (userTexts.length === 0) {
    throw new CastError(
      'render',
      `Role ${role.id}: a messages rendering needs a per-run section for the user turn, and this input writes none.`,
    );
  }
  const userText = `${userTexts.join(role.join)}${role.end}`;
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
  const request: JsonObject = { messages: [{ content: [textBlock(userText, false)], role: 'user' }] };
  const system = systemOf(any, writing.items);
  if (system !== undefined) request.system = system;
  const thinking = thinkingOf(role.defaults.thinking);
  if (thinking !== undefined) request.thinking = thinking;
  const outputConfig = outputConfigOf(any, options.effort ?? role.defaults.effort);
  if (outputConfig !== undefined) request.output_config = outputConfig;
  const tools = toolsOf(any);
  if (tools !== undefined) request.tools = tools;
  const body: JsonObject = { ...request, model };
  for (const [key, value] of Object.entries(role.native.messages ?? {})) {
    if (key in body || key === 'max_tokens') {
      throw new CastError(
        'render',
        `Role ${role.id}: the native messages option "${key}" would replace a field Cast renders.`,
      );
    }
    body[key] = value;
  }
  body.max_tokens = maxTokens;
  return {
    v: 1,
    target: 'messages',
    role: roleRef(any),
    hash: hashOf(body),
    sections: sectionRefs(writing.sections),
    request,
    body,
  };
}
