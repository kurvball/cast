import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../ashlar.baseline.json', import.meta.url));

if (existsSync(FILE)) {
  process.stderr.write(
    'ashlar.baseline.json exists. Cast passes every Ashlar rule with no baseline: fix the breaks and delete the file.\n',
  );
  process.exitCode = 1;
} else {
  process.stdout.write('No Ashlar baseline: every rule holds at zero.\n');
}
