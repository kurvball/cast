#!/usr/bin/env node
import { command } from './command.ts';

const said = await command(process.argv.slice(2), { cwd: process.cwd() }).catch((error: unknown) => {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  return {
    code: 2,
    out: '',
    err: `rolecast failed on something it doesn't expect. Please report it with this:\n${message}\n`,
  };
});
process.stdout.write(said.out);
process.stderr.write(said.err);
process.exitCode = said.code;
