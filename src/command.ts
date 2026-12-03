import { USAGE } from './usage.ts';
import { VERSION } from './version.ts';

export interface Said {
  code: number;
  out: string;
  err: string;
}

export function command(args: string[]): Said {
  const [name] = args;
  if (name === undefined || name === 'help' || name === '--help' || name === '-h') {
    return { code: 0, out: `${USAGE}\n`, err: '' };
  }
  if (name === '--version' || name === '-v' || name === 'version') {
    return { code: 0, out: `${VERSION}\n`, err: '' };
  }
  return { code: 2, out: '', err: `rolecast doesn't know the command "${name}".\n\n${USAGE}\n` };
}
