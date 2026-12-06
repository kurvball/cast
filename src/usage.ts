export interface ValueSpec {
  readonly value: string;
  readonly since: string;
}

export interface OptionSpec {
  readonly flag: string;
  readonly value?: string;
  readonly says: string;
  readonly since: string;
  readonly values?: readonly ValueSpec[];
}

export interface CommandSpec {
  readonly name: string;
  readonly synopsis: string;
  readonly says: string;
  readonly exits: string;
  readonly since: string;
  readonly options: readonly OptionSpec[];
  readonly example: string;
}

const JSON_OPTION: OptionSpec = {
  flag: '--json',
  says: 'Prints one JSON object, described by its schema in schema/v1/, instead of what a person reads.',
  since: '0.2.0',
};

const INPUT_OPTIONS: readonly OptionSpec[] = [
  {
    flag: '--input',
    value: '<file>',
    says: 'Reads the role\'s input, and the render options per target, from a JSON file: {"v": 1, "input": …, "options": {…}}.',
    since: '0.2.0',
  },
  {
    flag: '--example',
    value: '<name>',
    says: "Takes the input of the role's example by that name.",
    since: '0.2.0',
  },
];

export const COMMANDS: readonly CommandSpec[] = [
  {
    name: 'list',
    synopsis: 'rolecast list [--json]',
    says: "Lists the project's roles, with each one's version, hash and lock state.",
    exits: '0, or 2 when the config or a role is wrong.',
    since: '0.2.0',
    options: [JSON_OPTION],
    example: 'rolecast list',
  },
  {
    name: 'render',
    synopsis:
      'rolecast render <role> --target <claude-code|messages|fake|agent-sdk|skill> [--turn <name>] [--input <file> | --example <name>] [--json]',
    says: 'Renders a role for one engine, and sends nothing. Without --json it prints the first message for claude-code, the prompt for agent-sdk, the request body for messages, and the SKILL.md for skill. With --turn it renders that later turn: a turn that continues the conversation prints only the message to send.',
    exits: '0, or 2 when the role, the input or the options are wrong.',
    since: '0.2.0',
    options: [
      {
        flag: '--target',
        value: '<claude-code|messages|fake|agent-sdk|skill>',
        says: 'The engine to render for.',
        since: '0.2.0',
        values: [
          { value: 'messages', since: '0.2.0' },
          { value: 'claude-code', since: '0.3.0' },
          { value: 'fake', since: '0.3.0' },
          { value: 'agent-sdk', since: '1.2.0' },
          { value: 'skill', since: '1.7.0' },
        ],
      },
      {
        flag: '--turn',
        value: '<name>',
        says: "Renders the role's later turn by that name, with the turn's own examples for --example.",
        since: 'unreleased',
      },
      ...INPUT_OPTIONS,
      JSON_OPTION,
    ],
    example: "rolecast render developer --target claude-code --example 'a first try'",
  },
  {
    name: 'check',
    synopsis:
      'rolecast check [--lock] [--json] | rolecast check --gate [--since <ref> [--announce-from changesets]]',
    says: 'Checks every role without calling a model. With --gate it prints the gate answer a pull request report reads, with --since it shows what each agent is told that changed since that commit, and with --announce-from changesets it fails a change no changeset announces.',
    exits: '0, 1 on an error in any role, or 2 when the command, the config or a role is wrong.',
    since: '0.3.0',
    options: [
      { flag: '--lock', says: 'Writes cast.lock.json when nothing fails.', since: '0.3.0' },
      { ...JSON_OPTION, since: '0.3.0' },
      {
        flag: '--gate',
        says: 'Prints one gate answer, the shape every Kurvball tool’s --gate prints: ok, a one-line summary, Markdown details and an annotation on each role file. It writes nothing, and takes no --lock or --json.',
        since: '1.3.0',
      },
      {
        flag: '--since',
        value: '<ref>',
        says: 'With --gate: checks out where the branch left that commit, inside the project, renders its roles, and shows each role whose words changed, with a diff of what its agent is told.',
        since: '1.3.0',
      },
      {
        flag: '--announce-from',
        value: 'changesets',
        says: 'With --gate and --since: fails each role added, changed or removed that no changeset the change adds announces with a cast: <role> line in an announce block. changesets is its one value.',
        since: '1.5.0',
      },
    ],
    example: 'rolecast check --lock',
  },
  {
    name: 'diff',
    synopsis: 'rolecast diff --since <ref>',
    says: 'Prints, as Markdown, what each agent is told that changed since a commit, in full: the roles added, changed and removed, and a diff of each example whose text changed. A release can attach it, with --since the last release’s tag. It writes nothing.',
    exits: '0, or 2 when the command, the config, a role or the commit is wrong.',
    since: 'unreleased',
    options: [
      {
        flag: '--since',
        value: '<ref>',
        says: 'The commit to compare with: Cast checks out where the branch left it, inside the project, and renders its roles.',
        since: 'unreleased',
      },
    ],
    example: 'rolecast diff --since v1.2.0 > told-diff.md',
  },
  {
    name: 'validate',
    synopsis: 'rolecast validate <role> <answer-file> [--json]',
    says: 'Checks an answer, or a final tool call {"tool", "input"}, against the role\'s contract.',
    exits: "0, 1 when the answer doesn't meet the contract, or 2 when the role or the file is wrong.",
    since: '0.2.0',
    options: [JSON_OPTION],
    example: 'rolecast validate idea-summary answers/bad.json',
  },
  {
    name: 'play',
    synopsis: 'rolecast play <role> --script <file> [--input <file> | --example <name>] [--json]',
    says: 'Plays a fake script against the role on the fake engine, and prints each step and the run record.',
    exits: '0, 1 when the run fails, or 2 when the role or the script is wrong.',
    since: '0.3.0',
    options: [
      {
        flag: '--script',
        value: '<file>',
        says: 'The fake script to play: {"v": 1, "steps": [...]}.',
        since: '0.3.0',
      },
      ...INPUT_OPTIONS.map((option) => ({ ...option, since: '0.3.0' })),
      { ...JSON_OPTION, since: '0.3.0' },
    ],
    example: 'rolecast play developer --script scripts/finishes.json',
  },
  {
    name: 'import',
    synopsis: 'rolecast import <id> <capture-file>... [--out <file>] [--from <module>] [--json]',
    says: 'Writes a new role from the exact text agents were told, one capture file each: the paragraphs every capture shares become fixed sections, the rest per-run sections, and each capture an example the role tells byte for byte.',
    exits:
      "0, 1 when the role written doesn't tell a capture byte for byte, or 2 when the id, a capture or the file is wrong.",
    since: '1.6.0',
    options: [
      {
        flag: '--out',
        value: '<file>',
        says: 'Where to write the role; by default roles/<id>.ts beside the config. Cast never writes over a file.',
        since: '1.6.0',
      },
      {
        flag: '--from',
        value: '<module>',
        says: 'The module the role imports Cast from; by default @kurvball/cast.',
        since: '1.6.0',
      },
      { ...JSON_OPTION, since: '1.6.0' },
    ],
    example: 'rolecast import release-notes captures/one-fix.txt captures/three-features.txt',
  },
  {
    name: 'mcp',
    synopsis: 'rolecast mcp',
    says: 'Serves the project to agents over MCP on stdio: the tools list, render, check, validate and play, each answering with the JSON its command prints with --json.',
    exits: '0 when the client closes it, or 2 when it is given an option.',
    since: '1.4.0',
    options: [],
    example: 'rolecast mcp',
  },
  {
    name: 'help',
    synopsis: 'rolecast help',
    says: 'Prints the usage. --help after any command does the same.',
    exits: '0.',
    since: '0.1.0',
    options: [],
    example: 'rolecast help',
  },
  {
    name: '--version',
    synopsis: 'rolecast --version',
    says: "Prints Cast's version.",
    exits: '0.',
    since: '0.1.0',
    options: [],
    example: 'rolecast --version',
  },
];

export const USAGE = [
  'Usage: rolecast <command> [options]',
  ...COMMANDS.flatMap((command) => [`  ${command.synopsis}`, `    ${command.says}`]),
  '',
  'Run it where cast.config.ts is, or below it. Exit codes: 0 done, 1 a check, validation or play failed, 2 the command, the config, a role or an input is wrong.',
].join('\n');
