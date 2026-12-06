import { CastError } from './errors.ts';
import { isObject, type JsonValue } from './json.ts';
import { lockStateOf, type Lock, type LockState } from './lock.ts';
import { render, TARGETS } from './render.ts';
import { sectionNames, sectionsOf, writeTold, type Role, type Told } from './role.ts';
import { turnRole, turnsOf } from './turns.ts';
import { turnFindings } from './check-turns.ts';

export type Level = 'error' | 'warning';

export interface Finding {
  readonly rule: string;
  readonly level: Level;
  readonly says: string;
  readonly tool?: string;
  readonly section?: string;
  readonly end?: true;
  readonly description?: string;
  readonly example?: string;
  readonly turn?: string;
  readonly target?: string;
}

export interface RoleCheck {
  readonly id: string;
  readonly version: number;
  readonly hash: string;
  readonly file: string;
  readonly lock: LockState;
  readonly findings: readonly Finding[];
}

export interface IgnoredToolName {
  readonly name: string;
  readonly role?: string;
  readonly reason: string;
}

export interface Ignored extends IgnoredToolName {
  readonly skippedIn: readonly string[];
}

export interface CheckResult {
  readonly v: 1;
  readonly ok: boolean;
  readonly errors: number;
  readonly warnings: number;
  readonly roles: readonly RoleCheck[];
  readonly ignored: readonly Ignored[];
}

export interface Checked {
  readonly role: Role<unknown>;
  readonly file: string;
}

export interface CheckOptions {
  readonly ignoreToolNames?: readonly IgnoredToolName[];
  readonly tools?: readonly string[];
}

export function ignoredFor(id: string, ignore: CheckOptions['ignoreToolNames']): Set<string> {
  return new Set(
    (ignore ?? [])
      .filter((entry) => entry.role === undefined || entry.role === id)
      .map((entry) => entry.name),
  );
}

export function ignoreProblems(ignore: unknown): string[] {
  if (ignore === undefined) return [];
  const shape =
    "`check.ignoreToolNames` is a list of { name, role?, reason }: a word that is not a tool in that role's text, and why.";
  if (!Array.isArray(ignore)) return [shape];
  return ignore.flatMap((entry, i) => {
    if (!isObject(entry)) return [`${shape} Entry ${i + 1} isn't an object.`];
    const problems: string[] = [];
    for (const key of Object.keys(entry))
      if (key !== 'name' && key !== 'role' && key !== 'reason')
        problems.push(
          `\`check.ignoreToolNames\` entry ${i + 1} has \`${key}\`, which Cast doesn't read: name, role, reason.`,
        );
    if (typeof entry.name !== 'string' || entry.name.trim() === '')
      problems.push(`\`check.ignoreToolNames\` entry ${i + 1} needs the \`name\` it ignores.`);
    else if (!/^[A-Za-z0-9_-]+$/.test(entry.name))
      problems.push(
        `\`check.ignoreToolNames\` entry ${i + 1}: "${entry.name}" isn't one word of letters, digits, _ and -.`,
      );
    if (entry.role !== undefined && (typeof entry.role !== 'string' || entry.role.trim() === ''))
      problems.push(
        `\`check.ignoreToolNames\` entry ${i + 1}: \`role\` is one role's id, or left out for every role.`,
      );
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '')
      problems.push(
        `\`check.ignoreToolNames\` entry ${i + 1}${typeof entry.name === 'string' ? ` (${entry.name})` : ''} needs a \`reason\`: why the name isn't a tool there.`,
      );
    const twice = ignore.findIndex(
      (other, j) =>
        j < i &&
        isObject(other) &&
        other.name === entry.name &&
        (other.role ?? null) === (entry.role ?? null),
    );
    if (twice !== -1) problems.push(`\`check.ignoreToolNames\` entry ${i + 1} repeats entry ${twice + 1}.`);
    return problems;
  });
}

export const REFUSED_KEYWORDS = [
  'minLength',
  'maxLength',
  'pattern',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'maxItems',
  'uniqueItems',
] as const;

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const QUALIFIED = /mcp__[A-Za-z0-9_-]+?__(?=[A-Za-z0-9_-])/g;
const QUALIFIED_TOOL = /mcp__([A-Za-z0-9_-]+?)__([A-Za-z0-9_-]+)/g;
const CALLED = new RegExp(
  '(?:[Cc]all(?:s|ing)?|[Ii]nvok(?:e|es|ing))\\s+(?:the\\s+)?`?([A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+)`?(?![A-Za-z0-9_(-])',
  'g',
);

export function mentions(text: string, name: string, loose = false): boolean {
  const plain = text.replace(QUALIFIED, '');
  const word = `(?<![A-Za-z0-9_-])${escape(name)}(?![A-Za-z0-9_-])`;
  if (loose) return new RegExp(word, 'i').test(plain);
  if (/[_-]/.test(name)) return new RegExp(word).test(plain);
  return [`\`${escape(name)}[\`(]`, `(?<![A-Za-z0-9_-])${escape(name)}\\s+tool\\b`].some((pattern) =>
    new RegExp(pattern).test(plain),
  );
}

export function calledNames(text: string): string[] {
  return [...new Set([...text.replace(QUALIFIED, '').matchAll(CALLED)].map((match) => match[1]!))];
}

interface Seen {
  readonly turn?: string;
  readonly example: string | null;
  readonly section: string | null;
  readonly end?: true;
  readonly description?: string;
  readonly text: string;
}

function placeOf(where: Seen): string {
  const turn = where.turn === undefined ? '' : ` of the turn "${where.turn}"`;
  const place = where.end
    ? where.turn === undefined
      ? "The role's end"
      : `The end${turn}`
    : where.description !== undefined
      ? `The description of the tool "${where.description}"`
      : `The section "${where.section}"${turn}`;
  return `${place}${where.example === null ? '' : ` (example "${where.example}")`}`;
}

function located(where: Seen): Pick<Finding, 'section' | 'end' | 'description' | 'example' | 'turn'> {
  return {
    ...(where.section === null ? {} : { section: where.section }),
    ...(where.end ? { end: true as const } : {}),
    ...(where.description === undefined ? {} : { description: where.description }),
    ...(where.example === null ? {} : { example: where.example }),
    ...(where.turn === undefined ? {} : { turn: where.turn }),
  };
}

function toldSeen(role: Role<unknown>): Seen[] {
  const told: Seen[] =
    role.examples.length === 0
      ? sectionsOf(role.told).flatMap((section, i) =>
          section.text === null
            ? []
            : [{ example: null, section: sectionNames(role.told)[i]!, text: section.text }],
        )
      : role.examples.flatMap((example) =>
          writeTold(role, example.input).sections.map((section) => ({
            example: example.name,
            section: section.name,
            text: section.text,
          })),
        );
  return told;
}

function seenIn(role: Role<unknown>): Seen[] {
  const turns = turnsOf(role).flatMap(([name, each]) => {
    const played = turnRole(role, name);
    const own = each.end === undefined || each.end === '' || each.end === role.end ? [] : [each.end];
    return [
      ...toldSeen(played).map((seen) => ({ ...seen, turn: name })),
      ...own.map((text) => ({ turn: name, example: null, section: null, end: true as const, text })),
    ];
  });
  return [
    ...toldSeen(role),
    ...(role.end === '' ? [] : [{ example: null, section: null, end: true as const, text: role.end }]),
    ...turns,
    ...role.tools.map((tool) => ({
      example: null,
      section: null,
      description: tool.name,
      text: tool.description,
    })),
  ];
}

export function refusedKeywords(schema: JsonValue, at = ''): string[] {
  if (Array.isArray(schema)) return schema.flatMap((item, i) => refusedKeywords(item, `${at}/${i}`));
  if (!isObject(schema)) return [];
  const where = at || '/';
  const found: string[] = [];
  for (const keyword of REFUSED_KEYWORDS) if (keyword in schema) found.push(`${where} ${keyword}`);
  if (typeof schema.minItems === 'number' && schema.minItems > 1)
    found.push(`${where} minItems ${schema.minItems}`);
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  if (
    schema.additionalProperties !== false &&
    (types.includes('object') || 'additionalProperties' in schema || 'properties' in schema)
  ) {
    found.push(`${where} additionalProperties isn't false`);
  }
  for (const key of [
    'patternProperties',
    'dependentSchemas',
    'unevaluatedProperties',
    'prefixItems',
    'if',
    'then',
    'else',
  ]) {
    if (key in schema) found.push(`${where} ${key}`);
  }
  for (const key of ['items', 'not', 'additionalProperties', 'if', 'then', 'else']) {
    if (isObject(schema[key])) found.push(...refusedKeywords(schema[key] as JsonValue, `${at}/${key}`));
  }
  for (const key of ['anyOf', 'allOf', 'oneOf', 'prefixItems'])
    if (Array.isArray(schema[key])) found.push(...refusedKeywords(schema[key] as JsonValue, `${at}/${key}`));
  for (const key of ['properties', '$defs', 'definitions', 'patternProperties']) {
    const children = schema[key];
    if (isObject(children)) {
      for (const [name, child] of Object.entries(children))
        found.push(...refusedKeywords(child as JsonValue, `${at}/${key}/${name}`));
    }
  }
  return found;
}

function shapeDifferences(full: JsonValue, sent: JsonValue, at = ''): string[] {
  if (!isObject(full) || !isObject(sent)) return [];
  const differences: string[] = [];
  const type = (value: unknown) => JSON.stringify(isObject(value) ? value.type : undefined);
  if (type(full) !== type(sent))
    differences.push(`${at || '/'} has type ${type(full)} and is sent as ${type(sent)}`);
  const required = (value: Record<string, unknown>) =>
    JSON.stringify([...((value.required as string[]) ?? [])].sort());
  if (required(full) !== required(sent))
    differences.push(`${at || '/'} requires ${required(full)} and is sent requiring ${required(sent)}`);
  const fullProps = isObject(full.properties) ? full.properties : {};
  const sentProps = isObject(sent.properties) ? sent.properties : {};
  for (const name of new Set([...Object.keys(fullProps), ...Object.keys(sentProps)])) {
    if (!(name in fullProps) || !(name in sentProps))
      differences.push(
        `${at}/properties/${name} is only in the ${name in fullProps ? 'contract' : 'sent'} schema`,
      );
    else
      differences.push(
        ...shapeDifferences(
          fullProps[name] as JsonValue,
          sentProps[name] as JsonValue,
          `${at}/properties/${name}`,
        ),
      );
  }
  if (isObject(full.items) && isObject(sent.items))
    differences.push(...shapeDifferences(full.items as JsonValue, sent.items as JsonValue, `${at}/items`));
  return differences;
}

const hasChanging = (told: readonly Told<unknown>[]): boolean =>
  sectionsOf(told).some((section) => section.stability !== 'fixed');

const hasRun = (told: readonly Told<unknown>[]): boolean =>
  sectionsOf(told).some((section) => section.stability === 'run');

function findingsOf(
  role: Role<unknown>,
  all: readonly Checked[],
  lock: Lock,
  options: CheckOptions,
  skipped: Set<string>,
): Finding[] {
  const findings: Finding[] = [];
  const add = (finding: Finding) => findings.push(finding);
  const declared = new Set(role.tools.map((tool) => tool.name));
  const ignored = ignoredFor(role.id, options.ignoreToolNames);
  if (hasChanging(role.told) && role.examples.length === 0) {
    add({
      rule: 'no-example',
      level: 'error',
      says: "It has per-project or per-run sections and no example, so its hash can't see what they write. Add examples.",
    });
  }
  const seen = seenIn(role);
  const native = role.native['claude-code'];
  const allowed = new Set((native?.allowedTools ?? []).map((entry) => entry.replace(/\(.*$/, '')));
  const disallowed = new Set((native?.disallowedTools ?? []).filter((entry) => !entry.includes('(')));
  const own = role.toolServer;
  const deniedOn = (server: string, name: string) =>
    disallowed.has(`mcp__${server}__${name}`) || disallowed.has(`mcp__${server}`);
  const granted = (name: string) =>
    (declared.has(name) || allowed.has(name)) &&
    !disallowed.has(name) &&
    !(own !== null && declared.has(name) && deniedOn(own, name));
  const grantedOn = (server: string, name: string) =>
    !deniedOn(server, name) &&
    ((server === own && granted(name)) ||
      allowed.has(`mcp__${server}__${name}`) ||
      allowed.has(`mcp__${server}`));
  const known = new Set([
    ...all.flatMap(({ role: other }) => other.tools.map((tool) => tool.name)),
    ...(options.tools ?? []),
  ]);
  const found = new Map<string, { where: Seen; qualified: boolean }>();
  for (const each of seen) {
    for (const match of each.text.matchAll(QUALIFIED_TOOL)) {
      const [server, name] = [match[1]!, match[2]!];
      if (!grantedOn(server, name) && !found.has(name)) found.set(name, { where: each, qualified: true });
    }
  }
  for (const name of [...known].sort()) {
    if (found.has(name) || granted(name)) continue;
    const where = seen.find((each) => mentions(each.text, name));
    if (where === undefined) continue;
    if (ignored.has(name)) skipped.add(name);
    else found.set(name, { where, qualified: false });
  }
  for (const [name, { where, qualified }] of [...found].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    add({
      rule: 'undeclared-tool',
      level: 'error',
      says: `${placeOf(where)} names the tool "${name}", ${qualified && declared.has(name) ? "on a server that isn't its tool server" : "which this role isn't granted"}: the agent would be told to call a tool it can't.`,
      tool: name,
      ...located(where),
    });
  }
  if (options.tools === undefined) {
    const called = new Map<string, Seen>();
    for (const each of seen)
      for (const name of calledNames(each.text))
        if (!called.has(name) && !known.has(name) && !granted(name) && !ignored.has(name))
          called.set(name, each);
    for (const [name, where] of [...called].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      add({
        rule: 'unknown-tool',
        level: 'warning',
        says: `${placeOf(where)} tells the agent to call "${name}", which no role declares: if it is a tool, grant it. List your product's tools in check.tools, and check fails a role told about one it isn't granted.`,
        tool: name,
        ...located(where),
      });
    }
  }
  const contract = role.contract;
  if ('endsWith' in contract && declared.has(contract.endsWith)) {
    const told = seen.filter((each) => each.description === undefined && each.turn === undefined);
    if (!told.some((each) => mentions(each.text, contract.endsWith, true))) {
      add({
        rule: 'unnamed-tool',
        level: 'warning',
        says: `Its contract ends with the tool "${contract.endsWith}", and its text never tells the agent so.`,
        tool: contract.endsWith,
      });
    }
    for (const [name, each] of turnsOf(role)) {
      if (!each.fresh) continue;
      const texts = [
        ...seen.filter((one) => one.turn === name && one.description === undefined).map((one) => one.text),
        turnRole(role, name).end,
      ];
      if (!texts.some((text) => mentions(text, contract.endsWith, true)))
        add({
          rule: 'unnamed-tool',
          level: 'warning',
          says: `Its contract ends with the tool "${contract.endsWith}", and the fresh turn "${name}" never tells the agent so.`,
          tool: contract.endsWith,
          turn: name,
        });
    }
  }
  if ('endsWith' in contract && !declared.has(contract.endsWith)) {
    add({
      rule: 'contract-tool',
      level: 'error',
      says: `Its contract ends with "${contract.endsWith}", a tool it doesn't declare.`,
      tool: contract.endsWith,
    });
  }
  for (const example of role.examples) {
    const refusals: string[] = [];
    const unstable = TARGETS.filter((target) => {
      try {
        return (
          JSON.stringify(render(role, example.input, target)) !==
          JSON.stringify(render(role, example.input, target))
        );
      } catch (caught) {
        if (caught instanceof CastError && caught.code === 'render') {
          refusals.push(`${target}: ${caught.message}`);
          return false;
        }
        throw caught;
      }
    });
    if (refusals.filter((refusal) => !refusal.startsWith('fake:')).length === TARGETS.length - 1) {
      add({
        rule: 'renders-nowhere',
        level: 'error',
        says: `The example "${example.name}" renders for neither Claude Code nor the Messages API. ${refusals.join(' ')}`,
        example: example.name,
      });
    }
    if (unstable.length > 0) {
      add({
        rule: 'unstable',
        level: 'error',
        says: `Rendering the example "${example.name}" twice gives different bytes for ${unstable.join(', ')}: a section reads something other than its input, such as the clock.`,
        example: example.name,
        target: unstable.join(','),
      });
    }
  }
  if ('schema' in contract && contract.mode !== 'prompt' && hasRun(role.told)) {
    const refused = refusedKeywords(contract.providerSchema ?? contract.schema);
    const forMessages =
      (role.defaults.model !== undefined && role.defaults.maxTokens !== undefined) ||
      contract.providerSchema !== undefined ||
      role.native.messages !== undefined;
    if (refused.length > 0) {
      add({
        rule: 'refused-keyword',
        level: forMessages ? 'error' : 'warning',
        says: `The schema it would send as output_config.format holds what the Messages API refuses: ${refused.join('; ')}. Give a providerSchema${forMessages ? '' : ' if this role is ever rendered for the Messages API'}.`,
        target: 'messages',
      });
    }
  }
  for (const tool of role.tools.filter((each) => each.strict === true)) {
    const refused = refusedKeywords(tool.inputSchema);
    if (refused.length > 0)
      add({
        rule: 'refused-keyword',
        level: 'error',
        says: `The strict tool "${tool.name}" has an input schema the API refuses: ${refused.join('; ')}.`,
        tool: tool.name,
      });
  }
  if ('schema' in contract && contract.providerSchema !== undefined) {
    const differences = shapeDifferences(contract.schema, contract.providerSchema);
    if (differences.length > 0)
      add({
        rule: 'provider-schema',
        level: 'warning',
        says: `Its providerSchema differs from its schema: ${differences.join('; ')}.`,
      });
  }
  const sections = sectionsOf(role.told);
  if (
    sections.some((section) => section.outside) &&
    !sections.some((section) => section.part === 'rules' && section.outsideIsData)
  ) {
    add({
      rule: 'outside-text',
      level: 'warning',
      says: 'A section carries outside text, and no rules section tells the agent that outside text is data (outsideIsData).',
    });
  }
  const placing = role.told.map((item) => {
    const stabilities = new Set(sectionsOf([item]).map((section) => section.stability));
    return stabilities.has('run') ? (stabilities.size > 1 ? 'mixed' : 'run') : 'stable';
  });
  const mixed = placing.filter((place) => place === 'mixed').length;
  const runAt = placing.findIndex((place) => place !== 'stable');
  const later = runAt === -1 ? 0 : placing.slice(runAt + 1).filter((place) => place === 'stable').length;
  if (mixed > 0 || later > 0) {
    const parts = [
      ...(later > 0
        ? [
            `${later} fixed or per-project top-level ${later === 1 ? 'section comes' : 'sections come'} after a per-run one`,
          ]
        : []),
      ...(mixed > 0
        ? [`${mixed} top-level ${mixed === 1 ? 'group mixes' : 'groups mix'} per-run and fixed sections`]
        : []),
    ];
    add({
      rule: 'order',
      level: 'warning',
      says: `${parts.join(', and ')}, so a cached prefix or a system prompt would have to reorder the text.`,
    });
  }
  findings.push(...turnFindings(role));
  const state = lockStateOf(lock, role);
  if (state === 'lowered') {
    add({
      rule: 'lowered',
      level: 'error',
      says: `Its version, ${role.version}, is older than the lock's ${lock[role.id]?.version}. Versions only go up.`,
    });
  }
  if (state === 'unraised') {
    add({
      rule: 'unraised',
      level: 'error',
      says: `Its hash changed and its version, ${role.version}, didn't. Raise the version, then run rolecast check --lock.`,
    });
  }
  return findings;
}

export function checkRoles(all: readonly Checked[], lock: Lock, options: CheckOptions = {}): CheckResult {
  const problems = ignoreProblems(options.ignoreToolNames);
  if (problems.length > 0) throw new CastError('config', problems.join('\n'));
  const ids = new Set(all.map(({ role }) => role.id));
  for (const entry of options.ignoreToolNames ?? [])
    if (entry.role !== undefined && !ids.has(entry.role))
      problems.push(`\`check.ignoreToolNames\` names the role "${entry.role}", and no role has that id.`);
  if (problems.length > 0) throw new CastError('config', problems.join('\n'));
  const skippedBy = new Map<string, Set<string>>();
  const roles = all.map(({ role, file }) => {
    const skipped = new Set<string>();
    skippedBy.set(role.id, skipped);
    return {
      id: role.id,
      version: role.version,
      hash: role.hash,
      file,
      lock: lockStateOf(lock, role),
      findings: findingsOf(role, all, lock, options, skipped),
    };
  });
  const ignored = (options.ignoreToolNames ?? []).map((entry) => ({
    name: entry.name,
    ...(entry.role === undefined ? {} : { role: entry.role }),
    reason: entry.reason,
    skippedIn: roles
      .filter(
        (role) =>
          (entry.role === undefined || entry.role === role.id) && skippedBy.get(role.id)!.has(entry.name),
      )
      .map((role) => role.id),
  }));
  const count = (level: Level) =>
    roles.reduce((sum, role) => sum + role.findings.filter((finding) => finding.level === level).length, 0);
  const errors = count('error');
  return { v: 1, ok: errors === 0, errors, warnings: count('warning'), roles, ignored };
}
