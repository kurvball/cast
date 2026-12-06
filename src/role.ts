import { CastError } from './errors.ts';
import { canonical, hashOf, isObject, type JsonObject, type JsonValue } from './json.ts';
import { turnRole, turnsOf, type Turns } from './turns.ts';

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
  readonly thinking?: 'adaptive' | JsonObject;
  readonly maxTokens?: number;
}

export interface ClaudeCodeNative {
  readonly settingSources?: string;
  readonly permissionMode?: string;
  readonly allowedTools?: readonly string[];
  readonly disallowedTools?: readonly string[];
}

export interface SkillNative {
  readonly name?: string;
  readonly description: string;
}

export interface Native {
  readonly 'claude-code'?: ClaudeCodeNative;
  readonly messages?: JsonObject;
  readonly skill?: SkillNative;
}

export interface Example<I> {
  readonly name: string;
  readonly input: I;
}

export interface RoleSpec<I, T extends Turns = {}> {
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
  examples?: readonly Example<I>[];
  turns?: T;
}

export interface Role<I = never, T extends Turns = {}> {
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
  readonly examples: readonly Example<I>[];
  readonly turns: T;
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
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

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

const AUTO_NAME = /^(identity|protocol|rules|knowledge|task)\.\d+$/;

export function sectionNames<I>(told: readonly Told<I>[]): string[] {
  const counts = new Map<Part, number>();
  return sectionsOf(told).map((item) => {
    const n = (counts.get(item.part) ?? 0) + 1;
    counts.set(item.part, n);
    return item.name ?? `${item.part}.${n}`;
  });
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
  let at = 0;
  const walk = (item: Told<I>): Item => {
    if (item.kind === 'section') {
      const name = names[at]!;
      at += 1;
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

export function skillProblem(skill: unknown): string | null {
  if (!isObject(skill)) return 'its native skill options are {name?, description}.';
  const extra = Object.keys(skill).find((key) => key !== 'name' && key !== 'description');
  if (extra !== undefined) return `its native skill options have no \`${extra}\`: name, description.`;
  const { name, description } = skill;
  if (name !== undefined && (typeof name !== 'string' || !SKILL_NAME.test(name) || name.length > 64))
    return 'its skill name is lowercase words joined by hyphens, at most 64 characters, such as "release-notes".';
  if (
    typeof description !== 'string' ||
    description.trim() === '' ||
    description.length > 1024 ||
    /[\r\n]/.test(description)
  )
    return 'its skill description is one line of at most 1024 characters, saying when to use it.';
  return null;
}

function refuse(id: string, says: string): never {
  throw new CastError('role', `Role ${id}: ${says}`);
}

function checkTold(id: string, told: readonly unknown[], where: string): void {
  told.forEach((item, i) => {
    if (!isObject(item) || (item.kind !== 'section' && item.kind !== 'group')) {
      refuse(
        id,
        `${where}[${i}] isn't a section or a group: make it with identity(), protocol(), rules(), knowledge(), task() or group().`,
      );
    }
    if (item.kind === 'group') checkTold(id, item.told as unknown[], `${where}[${i}].told`);
  });
}

const SPEC_KEYS = [
  'id',
  'version',
  'told',
  'join',
  'end',
  'tools',
  'toolServer',
  'contract',
  'defaults',
  'native',
  'examples',
  'turns',
];

function checkExamples(id: string, examples: readonly unknown[], where: string): void {
  const seen = new Set<string>();
  for (const example of examples) {
    if (!isObject(example) || typeof example.name !== 'string')
      refuse(id, `each example${where} is {name, input}.`);
    if (seen.has(example.name)) refuse(id, `two examples${where} are named "${example.name}".`);
    seen.add(example.name);
    try {
      canonical(example.input);
    } catch (error) {
      refuse(
        id,
        `the example "${example.name}"${where} has an input that isn't JSON: ${(error as Error).message}`,
      );
    }
  }
}

function checkNames(id: string, told: readonly Told<unknown>[], where: string): void {
  const seen = new Set<string>();
  for (const item of sectionsOf(told)) {
    if (item.name === null) continue;
    if (AUTO_NAME.test(item.name))
      refuse(id, `the section name "${item.name}"${where} looks like a name Cast gives; choose another.`);
    if (seen.has(item.name)) refuse(id, `two sections${where} are named "${item.name}".`);
    seen.add(item.name);
  }
}

const TURN_FIELDS = ['told', 'join', 'end', 'fresh', 'examples'];

function checkTurns(id: string, turns: unknown): void {
  if (!isObject(turns) || Object.getPrototypeOf(turns) !== Object.prototype)
    refuse(id, 'its turns are an object of named turns, such as {corrected: turn({told: [...]})}.');
  for (const [name, each] of Object.entries(turns)) {
    if (!ID.test(name))
      refuse(id, `the turn name "${name}" must be lowercase words joined by hyphens, such as "corrected".`);
    const where = ` of the turn "${name}"`;
    if (!isObject(each) || each.kind !== 'turn')
      refuse(id, `the turn "${name}" isn't one: make it with turn({told}).`);
    const extra = Object.keys(each).find((key) => !['kind', ...TURN_FIELDS].includes(key));
    if (extra !== undefined) refuse(id, `the turn "${name}" has no \`${extra}\`: ${TURN_FIELDS.join(', ')}.`);
    if (!Array.isArray(each.told) || each.told.length === 0)
      refuse(id, `the turn "${name}" tells the agent nothing: give its \`told\` at least one section.`);
    checkTold(id, each.told as unknown[], `turns.${name}.told`);
    for (const key of ['join', 'end'] as const)
      if (each[key] !== undefined && typeof each[key] !== 'string')
        refuse(id, `the \`${key}\`${where} must be text.`);
    if (typeof each.fresh !== 'boolean') refuse(id, `the turn "${name}" has fresh true or false.`);
    if (!Array.isArray(each.examples)) refuse(id, `the examples${where} are a list of {name, input}.`);
    checkExamples(id, each.examples as unknown[], where);
    checkNames(id, each.told as Told<unknown>[], where);
  }
}
const TOOL_KEYS = ['name', 'description', 'inputSchema', 'strict'];

function checkSpec<I>(spec: RoleSpec<I, Turns>): void {
  const id = typeof spec.id === 'string' ? spec.id : String(spec.id);
  for (const key of Object.keys(spec)) {
    if (!SPEC_KEYS.includes(key)) refuse(id, `a role has no \`${key}\`: ${SPEC_KEYS.join(', ')}.`);
  }
  for (const [what, value] of [
    ['tools', spec.tools],
    ['contract', spec.contract],
    ['defaults', spec.defaults],
    ['native options', spec.native],
  ] as const) {
    if (value === undefined) continue;
    try {
      canonical(value);
    } catch (error) {
      refuse(id, `its ${what} hold something that isn't JSON: ${(error as Error).message}`);
    }
  }
  if (!ID.test(id)) refuse(id, 'its id must be lowercase words joined by hyphens, such as "idea-summary".');
  if (!Number.isInteger(spec.version) || spec.version < 1)
    refuse(id, 'its version must be a whole number, 1 or more.');
  if (!Array.isArray(spec.told) || spec.told.length === 0)
    refuse(id, 'it tells the agent nothing: give `told` at least one section.');
  checkTold(id, spec.told, 'told');
  for (const key of ['join', 'end'] as const) {
    if (spec[key] !== undefined && typeof spec[key] !== 'string') refuse(id, `its \`${key}\` must be text.`);
  }
  checkNames(id, spec.told as readonly Told<unknown>[], '');
  const tools = spec.tools ?? [];
  const seenTools = new Set<string>();
  for (const declared of tools) {
    if (!isObject(declared) || typeof declared.name !== 'string')
      refuse(id, 'each tool needs a name: make it with tool({name, description, inputSchema}).');
    if (!TOOL_NAME.test(declared.name))
      refuse(
        id,
        `the tool name "${declared.name}" isn't one an engine takes (letters, digits, _ and -, at most 64).`,
      );
    if (seenTools.has(declared.name)) refuse(id, `the tool "${declared.name}" is declared twice.`);
    for (const key of Object.keys(declared)) {
      if (!TOOL_KEYS.includes(key))
        refuse(id, `the tool "${declared.name}" has no \`${key}\`: ${TOOL_KEYS.join(', ')}.`);
    }
    if (declared.strict !== undefined && typeof declared.strict !== 'boolean')
      refuse(id, `the tool "${declared.name}" has strict true or false.`);
    if (typeof declared.description !== 'string' || !isObject(declared.inputSchema)) {
      refuse(id, `the tool "${declared.name}" needs a description and an input schema.`);
    }
    seenTools.add(declared.name);
  }
  const contract = spec.contract as unknown;
  if (contract !== undefined) {
    const kinds = isObject(contract) ? ['schema', 'endsWith', 'none'].filter((key) => key in contract) : [];
    if (kinds.length !== 1 || !isObject(contract))
      refuse(id, 'its contract is one of {schema}, {endsWith: "<tool>"} or {none: true}.');
    if ('schema' in contract && !isObject(contract.schema))
      refuse(id, 'its contract schema must be a JSON Schema object.');
    if ('providerSchema' in contract && !isObject(contract.providerSchema))
      refuse(id, 'its providerSchema must be a JSON Schema object.');
    if ('mode' in contract && contract.mode !== 'format' && contract.mode !== 'prompt')
      refuse(id, 'its contract mode is "format" or "prompt".');
    if ('endsWith' in contract && typeof contract.endsWith !== 'string')
      refuse(id, "its contract ends with a tool: give the tool's name.");
  }
  const defaults = (spec.defaults ?? {}) as Record<string, unknown>;
  if (!isObject(defaults)) refuse(id, 'its defaults must be an object.');
  for (const key of ['model', 'effort'] as const) {
    if (defaults[key] !== undefined && (typeof defaults[key] !== 'string' || defaults[key] === ''))
      refuse(id, `its default ${key} must be text.`);
  }
  if (
    defaults.maxTokens !== undefined &&
    (!Number.isInteger(defaults.maxTokens) || (defaults.maxTokens as number) < 1)
  ) {
    refuse(id, 'its default maxTokens must be a whole number, 1 or more.');
  }
  if (defaults.thinking !== undefined && defaults.thinking !== 'adaptive' && !isObject(defaults.thinking)) {
    refuse(
      id,
      'its default thinking is "adaptive", or the object the API takes, such as {type: "adaptive", display: "summarized"}.',
    );
  }
  for (const key of Object.keys(defaults)) {
    if (!['model', 'effort', 'thinking', 'maxTokens'].includes(key))
      refuse(id, `its defaults have no \`${key}\`: model, effort, thinking, maxTokens.`);
  }
  if (
    spec.native !== undefined &&
    (!isObject(spec.native) || Object.values(spec.native).some((value) => !isObject(value)))
  ) {
    refuse(id, 'its native options are an object per target, such as {messages: {inference_geo: "us"}}.');
  }
  const skill = isObject(spec.native) ? spec.native.skill : undefined;
  const problem = skill === undefined ? null : skillProblem(skill);
  if (problem !== null) refuse(id, problem);
  checkExamples(id, spec.examples ?? [], '');
  if (spec.turns !== undefined) checkTurns(id, spec.turns);
  if (spec.toolServer !== undefined && !TOOL_NAME.test(spec.toolServer))
    refuse(id, `the tool server "${spec.toolServer}" isn't a valid MCP server name.`);
}

function frozen<T>(value: T): T {
  const copy = structuredClone(value);
  const freeze = (node: unknown): void => {
    if (typeof node !== 'object' || node === null || Object.isFrozen(node)) return;
    Object.freeze(node);
    for (const child of Object.values(node)) freeze(child);
  };
  freeze(copy);
  return copy;
}

function definitionOf<I>(told: readonly Told<I>[], names: readonly string[]): JsonValue[] {
  let at = 0;
  const walk = (items: readonly Told<I>[]): JsonValue[] =>
    items.map((item): JsonValue => {
      if (item.kind === 'group') return { group: walk(item.told), join: item.join };
      const name = names[at]!;
      at += 1;
      return {
        name,
        outside: item.outside,
        outsideIsData: item.outsideIsData,
        part: item.part,
        stability: item.stability,
        text: item.text,
      };
    });
  return walk(told);
}

function writtenExamples<I>(played: Role<I, Turns>, examples: readonly Example<I>[]): JsonValue[] {
  return examples.map((example) => ({
    input: example.input as JsonValue,
    name: example.name,
    sections: writeTold(played, example.input).sections.map(({ name, text }) => ({ name, text })),
  }));
}

export function role<I, T extends Turns = {}>(spec: RoleSpec<I, T>): Role<I, T> {
  checkSpec(spec as RoleSpec<I, Turns>);
  const base = {
    kind: 'role' as const,
    id: spec.id,
    version: spec.version,
    told: Object.freeze([...spec.told]),
    join: spec.join ?? '\n\n',
    end: spec.end ?? '',
    tools: frozen([...(spec.tools ?? [])]),
    toolServer: spec.toolServer ?? null,
    contract: frozen(spec.contract ?? ({ none: true } as Contract)),
    defaults: frozen(spec.defaults ?? {}),
    native: frozen(spec.native ?? {}),
    examples: Object.freeze([...(spec.examples ?? [])]),
    turns: Object.freeze({ ...spec.turns }) as T,
    hash: '',
  };
  const names = sectionNames(base.told);
  const examples = writtenExamples(base, base.examples);
  const turns = Object.fromEntries(
    turnsOf(base as Role<unknown, Turns>).map(([name, each]) => {
      const played = turnRole(base as Role<unknown, Turns>, name);
      return [
        name,
        {
          end: played.end,
          examples: writtenExamples(played, played.examples),
          fresh: each.fresh,
          join: played.join,
          told: definitionOf(played.told, sectionNames(played.told)),
        },
      ];
    }),
  );
  const hash = hashOf({
    as: JSON.stringify([base.tools, base.contract, base.defaults, base.native]),
    end: base.end,
    examples,
    id: base.id,
    join: base.join,
    told: definitionOf(base.told, names),
    toolServer: base.toolServer,
    ...(Object.keys(turns).length === 0 ? {} : { turns }),
    version: base.version,
  });
  return Object.freeze({ ...base, hash });
}

export const isRole = (value: unknown): value is Role<unknown> =>
  isObject(value) && value.kind === 'role' && typeof value.id === 'string' && typeof value.hash === 'string';
