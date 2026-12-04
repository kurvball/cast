import { execFileSync } from 'node:child_process';
import { render, type Launch } from '@kurvball/cast';
import { developer } from '../roles/developer.ts';

export function startSession(files: readonly string[], change: string, launch: Launch) {
  const areaBrief = execFileSync('pnpm', ['exec', 'ashlar', 'brief', ...files], { encoding: 'utf8' });
  return render(developer, { areaBrief, change }, 'claude-code', { 'claude-code': { launch } });
}
