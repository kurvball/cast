import { describe, expect, it } from 'vitest';
import { checkRoles, mentions, refusedKeywords, type IgnoredToolName } from './check.ts';
import { lockText, type Lock } from './lock.ts';
import { group, identity, knowledge, protocol, role, rules, task, tool, type Role } from './role.ts';

const told = [identity('You work.'), task.run((input: { job: string }) => input.job)];
const examples = [{ name: 'job', input: { job: 'Do it.' } }];
const make = (spec: Record<string, unknown> & { id: string }): Role<unknown> =>
  role({ version: 1, told, examples, ...spec } as never) as Role<unknown>;
const rulesOf = (roles: Role<unknown>[], lock: Lock = {}, ignore: IgnoredToolName[] = []) =>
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
    expect(rulesOf([make({ id: 'later', contract: { schema } })])[0]).toContain('warning refused-keyword');
    expect(
      rulesOf([
        make({ id: 'native', contract: { schema }, native: { messages: { inference_geo: 'us' } } }),
      ])[0],
    ).toContain('error refused-keyword');
    expect(rulesOf([make({ id: 'prompted', contract: { schema, mode: 'prompt' } })])[0]).not.toContain(
      'error refused-keyword',
    );
    expect(refusedKeywords({ type: ['object', 'null'], properties: {} })).toEqual([
      "/ additionalProperties isn't false",
    ]);
    expect(
      refusedKeywords({
        type: 'array',
        items: { type: 'object', additionalProperties: false },
        prefixItems: [],
      }),
    ).toEqual(['/ prefixItems']);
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
    const quiet = make({ id: 'quiet', tools: [shipIt], contract: { endsWith: 'ship_it' } });
    expect(rulesOf([quiet])[0]).toContain('warning unnamed-tool');
    expect(rulesOf([make({ id: 'listed', tools: [shipIt] })])[0]).not.toContain('warning unnamed-tool');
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

  it('finds a tool the config knows, or a qualified one, that the role names and lacks, and says where', () => {
    const named = make({
      id: 'named',
      told: [protocol('Call deploy_it when done.', { name: 'steps' }), ...told],
    });
    const result = checkRoles([{ role: named, file: 'named.ts' }], {}, { tools: ['deploy_it'] });
    expect(result.roles[0]!.findings[0]).toMatchObject({
      rule: 'undeclared-tool',
      tool: 'deploy_it',
      section: 'steps',
      example: 'job',
    });
    const qualified = make({ id: 'qualified', told: [protocol('Call mcp__shop__refund now.'), ...told] });
    expect(rulesOf([qualified])[0]).toContain('error undeclared-tool');
    const own = make({
      id: 'own',
      toolServer: 'shop',
      tools: [shipIt],
      told: [protocol('Call mcp__shop__ship_it.'), ...told],
    });
    expect(rulesOf([own])[0]).not.toContain('error undeclared-tool');
    expect(rulesOf([own])[0]).not.toContain('warning unnamed-tool');
  });

  it('counts a one-word tool as named when the word appears anywhere, so prose does not raise a warning', () => {
    const plainWave = make({
      id: 'plain-wave',
      tools: [wave],
      told: [protocol('Wave once you are done.'), ...told],
    });
    expect(rulesOf([plainWave])[0]).not.toContain('warning unnamed-tool');
  });

  it('matches a name with a hyphen, and not one followed by more of a name', () => {
    expect(mentions('Call ship-it now.', 'ship-it')).toBe(true);
    expect(mentions('Call ship-it-later now.', 'ship-it')).toBe(false);
    expect(mentions('Call ship_it_later.', 'ship_it')).toBe(false);
  });

  it('ignores a name the config lists with its reason, and reports every entry and where it skipped a mention', () => {
    const shipper = make({ id: 'shipper', tools: [shipIt], told: [protocol('Call ship_it.'), ...told] });
    const talker = make({ id: 'talker', told: [protocol('Answer ship_it or hold_it.'), ...told] });
    const ignore = [
      { name: 'ship_it', role: 'talker', reason: 'a verdict the talker gives, not a tool it calls' },
      { name: 'hold_it', reason: 'no role has this tool' },
    ];
    const result = checkRoles(
      [shipper, talker].map((each) => ({ role: each, file: `${each.id}.ts` })),
      {},
      { ignoreToolNames: ignore },
    );
    expect(result.roles[1]!.findings).toEqual([]);
    expect(result.ignored).toEqual([
      {
        name: 'ship_it',
        role: 'talker',
        reason: 'a verdict the talker gives, not a tool it calls',
        skippedIn: ['talker'],
      },
      { name: 'hold_it', reason: 'no role has this tool', skippedIn: [] },
    ]);
    expect(checkRoles([{ role: talker, file: 't.ts' }], {}).ignored).toEqual([]);
  });

  it('refuses an ignored name with no reason, or for a role that does not exist', () => {
    const talker = make({ id: 'talker', told: [protocol('Answer ship_it.'), ...told] });
    const checked = [{ role: talker, file: 't.ts' }];
    expect(() =>
      checkRoles(checked, {}, { ignoreToolNames: [{ name: 'ship_it' } as unknown as IgnoredToolName] }),
    ).toThrow(/needs a `reason`/);
    expect(() => checkRoles(checked, {}, { ignoreToolNames: [{ name: 'ship_it', reason: ' ' }] })).toThrow(
      /needs a `reason`/,
    );
    expect(() =>
      checkRoles(checked, {}, { ignoreToolNames: [{ name: 'ship_it', role: 'nobody', reason: 'r' }] }),
    ).toThrow(/no role has that id/);
    expect(() => checkRoles(checked, {}, { ignoreToolNames: ['ship_it'] as never })).toThrow(
      /a list of \{ name, role\?, reason \}/,
    );
  });

  it('still warns when a role never names its own contract tool, whatever the ignore list says', () => {
    const silent = make({
      id: 'silent',
      tools: [shipIt],
      contract: { endsWith: 'ship_it' },
      told: [protocol('Work, then stop.'), ...told],
    });
    expect(rulesOf([silent], {}, [{ name: 'ship_it', reason: 'trying to hide the warning' }])[0]).toContain(
      'warning unnamed-tool',
    );
  });

  it('fails when a block about waiting messages names tools the role is not granted, as a harness once did', () => {
    const lead = make({
      id: 'lead',
      tools: [
        tool({
          name: 'reply_to_member',
          description: 'Replies to a member.',
          inputSchema: { type: 'object' },
        }),
        tool({ name: 'halt_task', description: 'Halts a task.', inputSchema: { type: 'object' } }),
      ],
      told: [protocol('Lead.'), ...told],
    });
    const planner = make({
      id: 'planner',
      tools: [tool({ name: 'draft_plan', description: 'Drafts a plan.', inputSchema: { type: 'object' } })],
      contract: { endsWith: 'draft_plan' },
      told: [
        identity('You plan the work, and end with draft_plan.'),
        task.run((input: { waiting: string[] }) =>
          input.waiting.length === 0
            ? null
            : [
                '## Messages waiting for you',
                ...input.waiting.map((said) => `- ${said}`),
                'Answer with reply_to_member, or halt the task with halt_task.',
              ].join('\n'),
        ),
      ],
      examples: [
        { name: 'nothing waits', input: { waiting: [] } },
        { name: 'a message waits', input: { waiting: ['The developer asks to stop.'] } },
      ],
    });
    const result = checkRoles(
      [lead, planner].map((each) => ({ role: each, file: `${each.id}.ts` })),
      {},
    );
    const found = result.roles[1]!.findings.filter((finding) => finding.rule === 'undeclared-tool');
    expect(found.map((finding) => [finding.level, finding.tool, finding.example])).toEqual([
      ['error', 'halt_task', 'a message waits'],
      ['error', 'reply_to_member', 'a message waits'],
    ]);
    expect(result.ok).toBe(false);
  });

  it('fails when outside text in the input names a tool the role is not granted, such as a learning', () => {
    const planner = make({
      id: 'planner',
      tools: [],
      told: [
        identity('You plan the work.'),
        knowledge.project((input: { learnings: string[] }) => input.learnings.join('\n'), { outside: true }),
      ],
      examples: [
        { name: 'a learning', input: { learnings: ['When a check is missing, call suggest_rule.'] } },
      ],
    });
    const result = checkRoles([{ role: planner, file: 'p.ts' }], {}, { tools: ['suggest_rule'] });
    expect(result.roles[0]!.findings).toContainEqual(
      expect.objectContaining({
        rule: 'undeclared-tool',
        level: 'error',
        tool: 'suggest_rule',
        example: 'a learning',
      }),
    );
    expect(result.ok).toBe(false);
  });

  it('finds a qualified tool on a server whose name has an underscore, and never lets a word ignore hide one', () => {
    const shipper = make({ id: 'shipper', tools: [shipIt], told: [protocol('Call ship_it.'), ...told] });
    const caller = make({ id: 'caller', told: [protocol('Call mcp__my_server__ship_it.'), ...told] });
    const zapper = make({ id: 'zapper', told: [protocol('Call mcp__other_srv__zap_now.'), ...told] });
    expect(rulesOf([shipper, caller, zapper])[1]).toContain('error undeclared-tool');
    expect(rulesOf([shipper, caller, zapper])[2]).toContain('error undeclared-tool');
    const ignored = [{ name: 'ship_it', reason: 'a verdict word elsewhere' }];
    expect(rulesOf([shipper, caller], {}, ignored)[1]).toContain('error undeclared-tool');
  });

  it("reads the role's end and its tools' descriptions, not only its sections", () => {
    const shipper = make({ id: 'shipper', tools: [shipIt], told: [protocol('Call ship_it.'), ...told] });
    const ended = make({ id: 'ended', end: '\nWhen done, call ship_it.' });
    const described = make({
      id: 'described',
      tools: [
        tool({
          name: 'note_it',
          description: 'Notes it. Then call ship_it.',
          inputSchema: { type: 'object' },
        }),
      ],
    });
    const result = checkRoles(
      [shipper, ended, described].map((each) => ({ role: each, file: `${each.id}.ts` })),
      {},
    );
    const [end] = result.roles[1]!.findings.filter((finding) => finding.rule === 'undeclared-tool');
    expect(end).toMatchObject({ tool: 'ship_it', end: true });
    expect(end!.section).toBeUndefined();
    expect(end!.says).toMatch(/^The role's end names the tool "ship_it"/);
    const [inDescription] = result.roles[2]!.findings.filter((finding) => finding.rule === 'undeclared-tool');
    expect(inDescription).toMatchObject({ tool: 'ship_it', description: 'note_it' });
    expect(inDescription!.section).toBeUndefined();
    const named = make({ id: 'named', told: [protocol('Call ship_it.', { name: 'end' }), ...told] });
    const [inSection] = checkRoles(
      [shipper, named].map((each) => ({ role: each, file: `${each.id}.ts` })),
      {},
    ).roles[1]!.findings;
    expect(inSection).toMatchObject({ section: 'end', example: 'job' });
    expect(inSection!.says).toMatch(/^The section "end"/);
  });

  it('never takes a contract tool as named because another tool describes it', () => {
    const silent = make({
      id: 'silent',
      tools: [
        shipIt,
        tool({ name: 'note_it', description: 'Notes it, before ship_it.', inputSchema: { type: 'object' } }),
      ],
      contract: { endsWith: 'ship_it' },
      told: [protocol('Work, then stop.'), ...told],
    });
    expect(rulesOf([silent])[0]).toContain('warning unnamed-tool');
  });

  it('finds a one-word tool in backticks, with or without arguments, or named as a tool, and never in plain prose', () => {
    for (const text of ['Call `wave()`.', 'Then `wave({ hand: "left" })`.', 'Use the wave tool.'])
      expect(mentions(text, 'wave'), text).toBe(true);
    for (const text of [
      'Wave if you see us.',
      'A wave of changes.',
      'wavelength',
      'Call wave when done.',
      'They call wave after wave.',
    ])
      expect(mentions(text, 'wave'), text).toBe(false);
    const sayer = make({
      id: 'sayer',
      tools: [tool({ name: 'say', description: 'Says.', inputSchema: {} })],
    });
    const prose = make({
      id: 'prose',
      told: [protocol('Call say what you mean. They call say after say.'), ...told],
    });
    expect(rulesOf([sayer, prose])[1]).toEqual([]);
  });

  it('warns, without check.tools, when the text calls a snake_case name no role declares, and fails nothing', () => {
    const alone = make({
      id: 'alone',
      told: [protocol('When a rule is missing, call suggest_rule.'), ...told],
    });
    const result = checkRoles([{ role: alone, file: 'a.ts' }], {});
    expect(result.ok).toBe(true);
    expect(result.roles[0]!.findings).toContainEqual(
      expect.objectContaining({
        rule: 'unknown-tool',
        level: 'warning',
        tool: 'suggest_rule',
        example: 'job',
      }),
    );
    expect(
      checkRoles([{ role: alone, file: 'a.ts' }], {}, { tools: ['draft_plan'] }).roles[0]!.findings,
    ).toEqual([]);
    expect(
      checkRoles([{ role: alone, file: 'a.ts' }], {}, { tools: ['suggest_rule'] }).roles[0]!.findings,
    ).toContainEqual(expect.objectContaining({ rule: 'undeclared-tool', level: 'error' }));
  });

  it('takes ordinary prose and code for what it is: no finding for hyphenated words, built-ins or functions', () => {
    for (const sentence of [
      'Use a read-only tool to look first.',
      'The built-in tool is enough.',
      'Prefer a command-line tool over a script.',
      'Call the on-call engineer if the deploy fails.',
      'Never call third-party services.',
      'Calling long-running commands blocks the turn.',
      'Call the sign-in endpoint with the token.',
      'Invoke the fall-back when the cache misses.',
      'Call follow-up questions out early.',
      'Call `Read` on the file before you edit it.',
      'Call `Bash(git status)` first.',
      'Call `main()` only from the entry file.',
      'Never call `eval()` or `exec()`.',
      'Call `parse_args()` from the entry file.',
    ]) {
      const plain = make({ id: 'plain', told: [protocol(sentence), ...told] });
      expect(rulesOf([plain])[0], sentence).toEqual([]);
    }
  });

  it("fails a declared tool its own server's disallowedTools takes away, by name or whole server", () => {
    const native = (claudeCode: Record<string, unknown>) => ({ 'claude-code': claudeCode });
    for (const taken of ['mcp__s__ship_it', 'mcp__s']) {
      const takenRole = make({
        id: 'taken',
        toolServer: 's',
        tools: [shipIt],
        native: native({ disallowedTools: [taken] }),
        told: [protocol('Call ship_it.'), ...told],
      });
      expect(rulesOf([takenRole])[0], taken).toContain('error undeclared-tool');
    }
    const partly = make({
      id: 'partly',
      native: native({ allowedTools: ['Bash'], disallowedTools: ['Bash(rm:*)'] }),
      told: [protocol('Run the tests with `Bash`.'), ...told],
    });
    expect(checkRoles([{ role: partly, file: 'p.ts' }], {}, { tools: ['Bash'] }).roles[0]!.findings).toEqual(
      [],
    );
  });

  it('counts a tool granted through allowedTools, and fails one taken away by disallowedTools', () => {
    const native = (claudeCode: Record<string, unknown>) => ({ 'claude-code': claudeCode });
    const allowed = make({
      id: 'allowed',
      native: native({ allowedTools: ['mcp__other__zap', 'WebSearch'] }),
      told: [protocol('Call mcp__other__zap, or `WebSearch`.'), ...told],
    });
    expect(rulesOf([allowed])[0]).not.toContain('error undeclared-tool');
    const server = make({
      id: 'server',
      native: native({ allowedTools: ['mcp__other'] }),
      told: [protocol('Call mcp__other__zap.'), ...told],
    });
    expect(rulesOf([server])[0]).not.toContain('error undeclared-tool');
    const taken = make({
      id: 'taken',
      toolServer: 'shop',
      tools: [shipIt],
      native: native({ disallowedTools: ['mcp__shop__ship_it'] }),
      told: [protocol('Call mcp__shop__ship_it.'), ...told],
    });
    expect(rulesOf([taken])[0]).toContain('error undeclared-tool');
  });

  it('refuses a broken ignore list before it reads any role, with a CastError', () => {
    const talker = make({ id: 'talker', told: [protocol('Answer ship_it.'), ...told] });
    const checked = [{ role: talker, file: 't.ts' }];
    const refused = (ignore: unknown) => () =>
      checkRoles(checked, {}, { ignoreToolNames: ignore as IgnoredToolName[] });
    expect(refused([null])).toThrow(/Entry 1 isn't an object/);
    expect(refused([{ name: ' ship_it', reason: 'r' }])).toThrow(/isn't one word/);
    expect(
      refused([
        { name: 'ship_it', role: 'talker', reason: 'r' },
        { name: 'ship_it', role: 'talker', reason: 'again' },
      ]),
    ).toThrow(/entry 2 repeats entry 1/);
  });

  it('finds a role whose rendering changes between two renders', () => {
    let count = 0;
    const ticking = make({ id: 'ticking', told: [identity('I.'), task.run(() => `Tick ${(count += 1)}`)] });
    const found = checkRoles([{ role: ticking, file: 't.ts' }], {}).roles[0]!.findings.filter(
      (finding) => finding.rule === 'unstable',
    );
    expect(found).toHaveLength(1);
    expect(found[0]!.example).toBe('job');
  });

  it('warns about a top-level group that mixes per-run and fixed sections', () => {
    const mixed = make({
      id: 'mixed',
      told: [group('\n', [identity('I.'), task.run((input: { job: string }) => input.job)])],
    });
    expect(rulesOf([mixed])[0]).toContain('warning order');
  });

  it('ignores a name for one role only, or for every role when the entry names none', () => {
    const shipper = make({ id: 'shipper', tools: [shipIt], told: [protocol('Call ship_it.'), ...told] });
    const talker = make({ id: 'talker', told: [protocol('Answer ship_it or not.'), ...told] });
    const other = make({ id: 'other', told: [protocol('Answer ship_it too.'), ...told] });
    const result = rulesOf([shipper, talker, other], {}, [
      { name: 'ship_it', role: 'talker', reason: 'a verdict, not a tool' },
    ]);
    expect(result[1]).toEqual([]);
    expect(result[2]).toContain('error undeclared-tool');
    expect(
      rulesOf([shipper, talker, other], {}, [{ name: 'ship_it', reason: 'a verdict, not a tool' }])[2],
    ).toEqual([]);
  });

  it('finds an example that renders for no engine, and not one that renders for the Agent SDK alone', () => {
    const lost = make({
      id: 'lost',
      told: [identity('Only fixed.')],
      defaults: { effort: 'extreme' },
      examples: [{ name: 'e', input: {} }],
    });
    expect(rulesOf([lost])[0]).toContain('error renders-nowhere');
    const sdkOnly = make({
      id: 'sdk-only',
      told: [identity('Only fixed.')],
      defaults: { effort: 'high' },
      examples: [{ name: 'e', input: {} }],
    });
    expect(rulesOf([sdkOnly])[0]).not.toContain('error renders-nowhere');
  });

  it('passes a clean project, and counts errors and warnings', () => {
    const result = checkRoles([{ role: make({ id: 'clean' }), file: 'clean.ts' }], {});
    expect(result).toMatchObject({ v: 1, ok: true, errors: 0, warnings: 0 });
  });
});
