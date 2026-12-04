#!/usr/bin/env node
import { command } from './command.ts';

const said = await command(process.argv.slice(2), { cwd: process.cwd() });
process.stdout.write(said.out);
process.stderr.write(said.err);
process.exitCode = said.code;
