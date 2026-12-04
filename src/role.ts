import { CastError } from './errors.ts';
import { hashOf, isObject, type JsonObject, type JsonValue } from './json.ts';

export const PARTS = ['identity', 'protocol', 'rules', 'knowledge', 'task'] as const;
export const STABILITIES = ['fixed', 'project', 'run'] as const;

export type Part = (typeof PARTS)[number];
export type Stability = (typeof STABILITIES)[number];
export type Write<I> = (input: I) => string | null | undefined;

export interface SectionOptions {
  name?: string;
  outside?: boolean;
  outsideIsData?: boolean;
}

export interface Section<I> {
  readonly kind: 'section';
  readonly part: Part;
  readonly stability: Stability;
  readonly name: string | null;
  readonly text: string | null;
  readonly write: Write<I> | null;
  readonly outside: boolean;
  readonly outsideIsData: boolean;
}

export interface Group<I> {
  readonly kind: 'group';
  readonly join: string;
  readonly told: readonly Told<I>[];
}

export type Told<I> = Section<I> | Group<I>;

export interface Tool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
  readonly strict?: boolean;
}

export type Contract =
  | { readonly schema: JsonObject; readonly providerSchema?: JsonObject; readonly mode?: 'format' | 'prompt' }
  | { readonly endsWith: string }
  | { readonly none: true };

export interface Defaults {
  readonly model?: string;
  readonly effort?: string;
  readonly thinking?: string | JsonObject;
  readonly maxTokens?: number;
}

export interface ClaudeCodeNative {
  readonly settingSources?: string;
  readonly permissionMode?: string;
  readonly allowedTools?: readonly string[];
  readonly disallowedTools?: readonly string[];
}

export interface Native {
  readonly 'claude-code'?: ClaudeCodeNative;
  readonly messages?: JsonObject;
}

export interface Example<I> {
  readonly name: string;
  readonly input: I;
}

export interface RoleSpec<I> {
  id: string;
  version: number;
  told: readonly Told<I>[];
  join?: string;
  end?: string;
  tools?: readonly Tool[];
  toolServer?: string;
  contract?: Contract;
  defaults?: Defaults;
  native?: Native;
  cache?: boolean;
  examples?: readonly Example<I>[];
}

export interface Role<I = never> {
  readonly kind: 'role';
  readonly id: string;
  readonly version: number;
  readonly told: readonly Told<I>[];
  readonly join: string;
  readonly end: string;
  readonly tools: readonly Tool[];
  readonly toolServer: string | null;
  readonly contract: Contract;
  readonly defaults: Defaults;
  readonly native: Native;
  readonly cache: boolean;
  readonly examples: readonly Example<I>[];
  readonly hash: string;
}

export interface Written {
  readonly name: string;
  readonly part: Part;
  readonly stability: Stability;
  readonly text: string;
  readonly hash: string;
  readonly outside: boolean;
}

interface Item {
  readonly text: string | null;
  readonly stabilities: ReadonlySet<Stability>;
}

const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/;

function section<I>(
  part: Part,
  stability: Stability,
  text: string | null,
  write: Write<I> | null,
  options: SectionOptions = {},
): Section<I> {
  return Object.freeze({
    kind: 'section',
    part,
    stability,
    name: options.name ?? null,
    text,
    write,
    outside: options.outside === true,
    outsideIsData: options.outsideIsData === true,
  });
}

function partOf(part: Part) {
  const fixed = (text: string, options?: SectionOptions): Section<unknown> => {
    if (typeof text !== 'string') {
      throw new CastError(
        'role',
        `A fixed ${part} section takes text; use ${part}.project(fn) or ${part}.run(fn) for a function.`,
      );
    }
    return section<unknown>(part, 'fixed', text, null, options);
  };
  const changing =
    (stability: 'project' | 'run') =>
    <I>(write: Write<I>, options?: SectionOptions): Section<I> => {
      if (typeof write !== 'function') {
        throw new CastError(
          'role',
          `${part}.${stability}() takes a function of the role's input; give fixed text to ${part}() instead.`,
        );
      }
      return section(part, stability, null, write, options);
    };
  return Object.assign(fixed, { project: changing('project'), run: changing('run') });
}

export const identity = partOf('identity');
export const protocol = partOf('protocol');
export const rules = partOf('rules');
export const knowledge = partOf('knowledge');
export const task = partOf('task');

export function group<I>(join: string, told: readonly Told<I>[]): Group<I> {
  if (typeof join !== 'string')
    throw new CastError('role', 'group(join, sections) takes the text between its sections first.');
  return Object.freeze({ kind: 'group', join, told: Object.freeze([...told]) });
}

export const tool = (definition: Tool): Tool => Object.freeze({ ...definition });

export function sectionsOf<I>(told: readonly Told<I>[]): Section<I>[] {
  return told.flatMap((item) => (item.kind === 'group' ? sectionsOf(item.told) : [item]));
}

export function sectionNames<I>(told: readonly Told<I>[]): Map<Section<I>, string> {
  const counts = new Map<Part, number>();
  const names = new Map<Section<I>, string>();
  for (const item of sectionsOf(told)) {
    const n = (counts.get(item.part) ?? 0) + 1;
    counts.set(item.part, n);
    names.set(item, item.name ?? `${item.part}.${n}`);
  }
  return names;
}

function textOf<I>(item: Section<I>, input: I, roleId: string, name: string): string | null {
  if (item.stability === 'fixed') return item.text;
  let written: unknown;
  try {
    written = item.write!(input);
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    throw new CastError('write', `Role ${roleId}: the section "${name}" failed to write its text: ${said}`);
  }
  if (written === null || written === undefined) return null;
  if (typeof written !== 'string') {
    throw new CastError(
      'write',
      `Role ${roleId}: the section "${name}" returned ${typeof written}, not text or null.`,
    );
  }
  return written;
}

export interface Writing {
  readonly sections: readonly Written[];
  readonly items: readonly Item[];
}

export function writeTold<I>(played: Role<I>, input: I): Writing {
  const names = sectionNames(played.told);
  const sections: Written[] = [];
  const walk = (item: Told<I>): Item => {
    if (item.kind === 'section') {
      const name = names.get(item)!;
      const text = textOf(item, input, played.id, name);
      if (text !== null) {
        sections.push({
          name,
          part: item.part,
          stability: item.stability,
          text,
          hash: hashOf(text),
          outside: item.outside,
        });
      }
      return { text, stabilities: new Set([item.stability]) };
    }
    const children = item.told.map(walk);
    const texts = children.map((child) => child.text).filter((text): text is string => text !== null);
    return {
      text: texts.length === 0 ? null : texts.join(item.join),
      stabilities: new Set(children.flatMap((child) => [...child.stabilities])),
    };
  };
  const items = played.told.map(walk);
  return { sections, items };
}

export const joined = (texts: readonly (string | null)[], join: string): string =>
  texts.filter((text): text is string => text !== null).join(join);

function refuse(id: string, says: string): never {
  throw new CastError('role', `Role ${id}: ${says}`);
}

function checkSpec<I>(spec: RoleSpec<I>): void {
  const id = typeof spec.id === 'string' ? spec.id : String(spec.id);
  if (!ID.test(id)) refuse(id, 'its id must be lowercase words joined by hyphens, such as "idea-summary".');
  if (!Number.isInteger(spec.version) || spec.version < 1)
    refuse(id, 'its version must be a whole number, 1 or more.');
  if (!Array.isArray(spec.told) || spec.told.length === 0)
    refuse(id, 'it tells the agent nothing: give `told` at least one section.');
  const sections = sectionsOf(spec.told);
  for (const item of sections) {
    if (!isObject(item) || item.kind !== 'section')
      refuse(id, '`told` takes sections and groups made with the part helpers.');
  }
  const named = sections.map((item) => item.name).filter((name): name is string => name !== null);
  const seenNames = new Set<string>();
  for (const name of named) {
    if (seenNames.has(name)) refuse(id, `two sections are named "${name}".`);
    seenNames.add(name);
  }
  const tools = spec.tools ?? [];
  const seenTools = new Set<string>();
  for (const declared of tools) {
    if (!TOOL_NAME.test(declared.name))
      refuse(
        id,
        `the tool name "${declared.name}" isn't one an engine takes (letters, digits, _ and -, at most 64).`,
      );
    if (seenTools.has(declared.name)) refuse(id, `the tool "${declared.name}" is declared twice.`);
    if (typeof declared.description !== 'string' || !isObject(declared.inputSchema)) {
      refuse(id, `the tool "${declared.name}" needs a description and an input schema.`);
    }
    seenTools.add(declared.name);
  }
  const seenExamples = new Set<string>();
  for (const example of spec.examples ?? []) {
    if (seenExamples.has(example.name)) refuse(id, `two examples are named "${example.name}".`);
    seenExamples.add(example.name);
  }
  if (spec.toolServer !== undefined && !TOOL_NAME.test(spec.toolServer))
    refuse(id, `the tool server "${spec.toolServer}" isn't a valid MCP server name.`);
}

function definitionOf<I>(told: readonly Told<I>[], names: Map<Section<I>, string>): JsonValue[] {
  return told.map((item): JsonValue => {
    if (item.kind === 'group') return { group: definitionOf(item.told, names), join: item.join };
    return {
      name: names.get(item)!,
      outside: item.outside,
      outsideIsData: item.outsideIsData,
      part: item.part,
      stability: item.stability,
      text: item.text,
    };
  });
}

export function role<I>(spec: RoleSpec<I>): Role<I> {
  checkSpec(spec);
  const base = {
    kind: 'role' as const,
    id: spec.id,
    version: spec.version,
    told: Object.freeze([...spec.told]),
    join: spec.join ?? '\n\n',
    end: spec.end ?? '',
    tools: Object.freeze([...(spec.tools ?? [])]),
    toolServer: spec.toolServer ?? null,
    contract: spec.contract ?? { none: true as const },
    defaults: spec.defaults ?? {},
    native: spec.native ?? {},
    cache: spec.cache === true,
    examples: Object.freeze([...(spec.examples ?? [])]),
    hash: '',
  };
  const names = sectionNames(base.told);
  const examples = base.examples.map((example) => ({
    input: example.input as JsonValue,
    name: example.name,
    sections: writeTold(base, example.input).sections.map(({ name, text }) => ({ name, text })),
  }));
  const hash = hashOf({
    cache: base.cache,
    contract: base.contract as JsonValue,
    defaults: base.defaults as JsonValue,
    end: base.end,
    examples,
    id: base.id,
    join: base.join,
    native: base.native as JsonValue,
    told: definitionOf(base.told, names),
    toolServer: base.toolServer,
    tools: base.tools as unknown as JsonValue,
    version: base.version,
  });
  return Object.freeze({ ...base, hash });
}

export const isRole = (value: unknown): value is Role<unknown> =>
  isObject(value) && value.kind === 'role' && typeof value.id === 'string' && typeof value.hash === 'string';
