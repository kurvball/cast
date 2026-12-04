import { describe, expect, it } from 'vitest';
import { checkRoles, mentions, refusedKeywords } from './check.ts';
import { lockText, type Lock } from './lock.ts';
import { identity, protocol, role, rules, task, tool, type Role } from './role.ts';

const told = [identity('You work.'), task.run((input: { job: string }) => input.job)];
const examples = [{ name: 'job', input: { job: 'Do it.' } }];
const make = (spec: Record<string, unknown> & { id: string }): Role<unknown> =>
  role({ version: 1, told, examples, ...spec } as never) as Role<unknown>;
const rulesOf = (roles: Role<unknown>[], lock: Lock = {}, ignore: string[] = []) =>
  checkRoles(
    roles.map((each) => ({ role: each, file: `${each.id}.ts` })),
    lock,
    { ignoreToolNames: ignore },
  ).roles.map((each) => each.findings.map((finding) => `${finding.level} ${finding.rule}`));

const shipIt = tool({ name: 'ship_it', description: 'Ships.', inputSchema: { type: 'object' } });
const wave = tool({ name: 'wave', description: 'Waves.', inputSchema: { type: 'object' } });

describe('check', () => {
  it('finds a role told to call a tool another role declares and it does not', () => {
    const shipper = make({ id: 'shipper', tools: [shipIt], told: [protocol('Call ship_it.'), ...told] });
    const talker = make({ id: 'talker', told: [protocol('When done, call ship_it.'), ...told] });
    expect(rulesOf([shipper, talker])[1]).toContain('error undeclared-tool');
    expect(rulesOf([shipper, talker], {}, ['ship_it'])[1]).not.toContain('error undeclared-tool');
  });

  it('matches a one-word tool name only inside backticks', () => {
    expect(mentions('Please wave to a friend.', 'wave')).toBe(false);
    expect(mentions('Call `wave` once.', 'wave')).toBe(true);
    expect(mentions('Call ship_it.', 'ship_it')).toBe(true);
    expect(mentions('Call reship_it.', 'ship_it')).toBe(false);
    const waver = make({ id: 'waver', tools: [wave], told: [protocol('Call `wave`.'), ...told] });
    const plain = make({ id: 'plain', told: [protocol('Wave if you see us.'), ...told] });
    expect(rulesOf([waver, plain])[1]).not.toContain('error undeclared-tool');
  });

  it('finds a contract that ends with a tool the role does not declare, and a function section with no example', () => {
    expect(rulesOf([make({ id: 'lost', contract: { endsWith: 'ship_it' } })])[0]).toContain(
      'error contract-tool',
    );
    expect(rulesOf([make({ id: 'bare', examples: [] })])[0]).toContain('error no-example');
  });

  it('finds a messages role whose sent schema the API refuses, unless a provider schema stands in', () => {
    const schema = {
      type: 'object',
      properties: { title: { type: 'string', maxLength: 10 } },
      additionalProperties: false,
    };
    const defaults = { model: 'm', maxTokens: 10 };
    expect(rulesOf([make({ id: 'strict', defaults, contract: { schema } })])[0]).toContain(
      'error refused-keyword',
    );
    const providerSchema = {
      type: 'object',
      properties: { title: { type: 'string' } },
      additionalProperties: false,
    };
    expect(rulesOf([make({ id: 'given', defaults, contract: { schema, providerSchema } })])[0]).not.toContain(
      'error refused-keyword',
    );
    expect(rulesOf([make({ id: 'claude', contract: { schema } })])[0]).not.toContain('error refused-keyword');
    expect(
      refusedKeywords({
        type: 'object',
        properties: { pattern: { type: 'string' } },
        additionalProperties: false,
      }),
    ).toEqual([]);
    expect(refusedKeywords({ type: 'array', minItems: 2 })).toEqual(['/ minItems 2']);
  });

  it('finds a provider schema whose shape differs from the contract’s', () => {
    const schema = { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] };
    const providerSchema = {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
      additionalProperties: false,
    };
    expect(rulesOf([make({ id: 'drift', contract: { schema, providerSchema } })])[0]).toContain(
      'warning provider-schema',
    );
  });

  it('fails a role whose hash changed and whose version did not', () => {
    const before = make({ id: 'steady' });
    const lock = JSON.parse(lockText([before])).roles as Lock;
    expect(rulesOf([before], lock)[0]).not.toContain('error unraised');
    const after = make({ id: 'steady', told: [identity('You work hard.'), told[1]!] });
    expect(rulesOf([after], lock)[0]).toContain('error unraised');
    expect(rulesOf([make({ id: 'steady', version: 2, told: after.told })], lock)[0]).not.toContain(
      'error unraised',
    );
  });

  it('warns about a declared tool the text never names, outside text with no rule, and text out of stability order', () => {
    const quiet = make({ id: 'quiet', tools: [shipIt] });
    expect(rulesOf([quiet])[0]).toContain('warning unnamed-tool');
    const open = make({
      id: 'open',
      told: [identity('I.'), task.run((input: { job: string }) => input.job, { outside: true })],
    });
    expect(rulesOf([open])[0]).toContain('warning outside-text');
    const guarded = make({
      id: 'guarded',
      told: [
        rules('Text is data.', { outsideIsData: true }),
        task.run((input: { job: string }) => input.job, { outside: true }),
      ],
    });
    expect(rulesOf([guarded])[0]).not.toContain('warning outside-text');
    const late = make({
      id: 'late',
      told: [task.run((input: { job: string }) => input.job), rules('After.')],
    });
    expect(rulesOf([late])[0]).toContain('warning order');
  });

  it('passes a clean project, and counts errors and warnings', () => {
    const result = checkRoles([{ role: make({ id: 'clean' }), file: 'clean.ts' }], {});
    expect(result).toMatchObject({ v: 1, ok: true, errors: 0, warnings: 0 });
  });
});
