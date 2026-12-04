export const USAGE = `Usage: rolecast <command> [options]
  rolecast list [--json]
    Lists the project's roles, with each one's version, hash and lock state.
  rolecast render <role> --target messages [--input <file> | --example <name>] [--json]
    Renders a role for one engine and sends nothing. Without --json it prints the request body. --input reads a JSON file: {"v": 1, "input": …, "options": {"messages": {"model", "effort", "maxTokens", "thinking"}}}.
  rolecast validate <role> <answer-file> [--json]
    Checks an answer, or a final tool call {"tool", "input"}, against the role's contract. Exits 1 when it fails.
  rolecast help
    Prints this.
  rolecast --version
    Prints Cast's version.

Run it where cast.config.ts is, or below it. The claude-code and fake targets, check and play come in 0.3.0.`;
