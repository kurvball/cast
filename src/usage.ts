export const USAGE = `Usage: rolecast <command> [options]
  rolecast list [--json]
    Lists the project's roles, with each one's version, hash and lock state.
  rolecast render <role> --target <claude-code|messages|fake> [--input <file> | --example <name>] [--json]
    Renders a role for one engine and sends nothing. Without --json it prints the first message for claude-code, and the request body for messages. --input reads {"v": 1, "input": …, "options": {"claude-code" | "messages" | "fake": {…}}}; the messages options are model, effort, maxTokens and thinking.
  rolecast check [--lock] [--json]
    Checks every role without calling a model, and exits 1 on an error. --lock writes cast.lock.json when nothing fails.
  rolecast validate <role> <answer-file> [--json]
    Checks an answer, or a final tool call {"tool", "input"}, against the role's contract. Exits 1 when it fails.
  rolecast play <role> --script <file> [--input <file> | --example <name>] [--json]
    Plays a fake script against the role on the fake engine, and prints the run record. Exits 1 when the run fails.
  rolecast help
    Prints this.
  rolecast --version
    Prints Cast's version.

Run it where cast.config.ts is, or below it.`;
