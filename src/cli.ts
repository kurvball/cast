#!/usr/bin/env node
import { command } from './command.ts';
import { serve } from './mcp.ts';

const args = process.argv.slice(2);
if (args[0] === 'mcp' && !args.includes('--help') && !args.includes('-h')) {
  if (args.length > 1) {
    process.stderr.write(
      '`rolecast mcp` takes no options: it serves the project in the folder it starts in.\n',
    );
    process.exit(2);
  }
  await serve();
  process.exit(0);
}

const answer = process.stdout.write.bind(process.stdout);
process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write;
const said = await command(args, { cwd: process.cwd() }).catch((error: unknown) => {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  return {
    code: 2,
    out: '',
    err: `rolecast failed on something it doesn't expect. Please report it with this:\n${message}\n`,
  };
});
answer(said.out);
process.stderr.write(said.err);
process.exitCode = said.code;
