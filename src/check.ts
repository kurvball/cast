import { CastError } from './errors.ts';
import { isObject, type JsonValue } from './json.ts';
import { lockStateOf, type Lock, type LockState } from './lock.ts';
import { render, TARGETS } from './render.ts';
import { sectionsOf, writeTold, type Role, type Told } from './role.ts';

export type Level = 'error' | 'warning';

export interface Finding {
  readonly rule: string;
  readonly level: Level;
  readonly says: string;
}

export interface RoleCheck {
  readonly id: string;
  readonly version: number;
  readonly hash: string;
  readonly file: string;
  readonly lock: LockState;
  readonly findings: readonly Finding[];
}

export interface CheckResult {
  readonly v: 1;
  readonly ok: boolean;
  readonly errors: number;
  readonly warnings: number;
  readonly roles: readonly RoleCheck[];
}

export interface Checked {
  readonly role: Role<unknown>;
  readonly file: string;
}

export interface CheckOptions {
  readonly ignoreToolNames?: readonly string[];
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

export function mentions(text: string, name: string): boolean {
  const pattern = /[_-]/.test(name)
    ? new RegExp(`(?<![A-Za-z0-9_-])${escape(name)}(?![A-Za-z0-9_-])`)
    : new RegExp(`\`${escape(name)}\``);
  return pattern.test(text);
}

function textsOf(role: Role<unknown>): string[] {
  if (role.examples.length === 0) {
    return sectionsOf(role.told)
      .map((section) => section.text)
      .filter((text): text is string => text !== null);
  }
  return role.examples.flatMap((example) =>
    writeTold(role, example.input).sections.map((section) => section.text),
  );
}

export function refusedKeywords(schema: JsonValue, at = ''): string[] {
  if (Array.isArray(schema)) return schema.flatMap((item, i) => refusedKeywords(item, `${at}/${i}`));
  if (!isObject(schema)) return [];
  const found: string[] = [];
  for (const keyword of REFUSED_KEYWORDS) if (keyword in schema) found.push(`${at || '/'} ${keyword}`);
  if (typeof schema.minItems === 'number' && schema.minItems > 1)
    found.push(`${at || '/'} minItems ${schema.minItems}`);
  if (
    schema.additionalProperties !== false &&
    (schema.type === 'object' || 'additionalProperties' in schema)
  ) {
    found.push(`${at || '/'} additionalProperties isn't false`);
  }
  for (const key of ['items', 'not'])
    if (key in schema) found.push(...refusedKeywords(schema[key] as JsonValue, `${at}/${key}`));
  for (const key of ['anyOf', 'allOf', 'oneOf'])
    if (Array.isArray(schema[key])) found.push(...refusedKeywords(schema[key] as JsonValue, `${at}/${key}`));
  for (const key of ['properties', '$defs', 'definitions']) {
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

function rendersMessages(role: Role<unknown>): boolean {
  return (
    role.defaults.model !== undefined &&
    role.defaults.maxTokens !== undefined &&
    sectionsOf(role.told).some((section) => section.stability === 'run')
  );
}

function findingsOf(
  role: Role<unknown>,
  all: readonly Checked[],
  lock: Lock,
  options: CheckOptions,
): Finding[] {
  const findings: Finding[] = [];
  const error = (rule: string, says: string) => findings.push({ rule, level: 'error', says });
  const warning = (rule: string, says: string) => findings.push({ rule, level: 'warning', says });
  const declared = new Set(role.tools.map((tool) => tool.name));
  const ignored = new Set(options.ignoreToolNames ?? []);
  if (hasChanging(role.told) && role.examples.length === 0) {
    error(
      'no-example',
      "It has per-project or per-run sections and no example, so its hash can't see what they write. Add examples.",
    );
  }
  const texts = textsOf(role);
  const elsewhere = new Set(
    all
      .flatMap(({ role: other }) => other.tools.map((tool) => tool.name))
      .filter((name) => !declared.has(name) && !ignored.has(name)),
  );
  for (const name of [...elsewhere].sort()) {
    if (texts.some((text) => mentions(text, name))) {
      error(
        'undeclared-tool',
        `Its text names the tool "${name}", which another role declares and this one doesn't: the agent would be told to call a tool it can't.`,
      );
    }
  }
  for (const name of [...declared].sort()) {
    if (!ignored.has(name) && !texts.some((text) => mentions(text, name))) {
      warning('unnamed-tool', `It declares the tool "${name}", and its text never names it.`);
    }
  }
  const contract = role.contract;
  if ('endsWith' in contract && !declared.has(contract.endsWith)) {
    error('contract-tool', `Its contract ends with "${contract.endsWith}", a tool it doesn't declare.`);
  }
  for (const example of role.examples) {
    for (const target of TARGETS) {
      let first: string;
      try {
        first = JSON.stringify(render(role, example.input, target));
      } catch (caught) {
        if (caught instanceof CastError && caught.code === 'render') continue;
        throw caught;
      }
      if (JSON.stringify(render(role, example.input, target)) !== first) {
        error(
          'unstable',
          `Rendering the example "${example.name}" for ${target} twice gives different bytes.`,
        );
      }
    }
  }
  if (rendersMessages(role)) {
    if ('schema' in contract && contract.mode !== 'prompt') {
      const sent = contract.providerSchema ?? contract.schema;
      const refused = refusedKeywords(sent);
      if (refused.length > 0) {
        error(
          'refused-keyword',
          `The schema it sends to the Messages API holds what the API refuses: ${refused.join('; ')}. Give a providerSchema.`,
        );
      }
    }
    for (const tool of role.tools.filter((each) => each.strict === true)) {
      const refused = refusedKeywords(tool.inputSchema);
      if (refused.length > 0)
        error(
          'refused-keyword',
          `The strict tool "${tool.name}" has an input schema the API refuses: ${refused.join('; ')}.`,
        );
    }
  }
  if ('schema' in contract && contract.providerSchema !== undefined) {
    const differences = shapeDifferences(contract.schema, contract.providerSchema);
    if (differences.length > 0)
      warning('provider-schema', `Its providerSchema differs from its schema: ${differences.join('; ')}.`);
  }
  const sections = sectionsOf(role.told);
  if (
    sections.some((section) => section.outside) &&
    !sections.some((section) => section.part === 'rules' && section.outsideIsData)
  ) {
    warning(
      'outside-text',
      'A section carries outside text, and no rules section tells the agent that outside text is data (outsideIsData).',
    );
  }
  const runAt = role.told.findIndex((item) =>
    sectionsOf([item]).some((section) => section.stability === 'run'),
  );
  if (runAt !== -1) {
    const later = role.told
      .slice(runAt + 1)
      .filter((item) => sectionsOf([item]).every((section) => section.stability !== 'run'));
    if (later.length > 0) {
      warning(
        'order',
        `${later.length} fixed or per-project top-level ${later.length === 1 ? 'section comes' : 'sections come'} after a per-run one, so a cached prefix or a system prompt would have to reorder the text.`,
      );
    }
  }
  if (lockStateOf(lock, role) === 'lowered') {
    error(
      'lowered',
      `Its version, ${role.version}, is older than the lock's ${lock[role.id]?.version}. Versions only go up.`,
    );
  }
  if (lockStateOf(lock, role) === 'unraised') {
    error(
      'unraised',
      `Its hash changed and its version, ${role.version}, didn't. Raise the version, then run rolecast check --lock.`,
    );
  }
  return findings;
}

export function checkRoles(all: readonly Checked[], lock: Lock, options: CheckOptions = {}): CheckResult {
  const roles = all.map(({ role, file }) => ({
    id: role.id,
    version: role.version,
    hash: role.hash,
    file,
    lock: lockStateOf(lock, role),
    findings: findingsOf(role, all, lock, options),
  }));
  const count = (level: Level) =>
    roles.reduce((sum, role) => sum + role.findings.filter((finding) => finding.level === level).length, 0);
  const errors = count('error');
  return { v: 1, ok: errors === 0, errors, warnings: count('warning'), roles };
}
