import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { stamp, stampAll } from './since.ts';

const root = mkdtempSync(join(tmpdir(), 'cast-since-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

describe('stamping "Added in" at a release', () => {
  it('replaces unreleased in the command definitions, the schemas and the docs, and nothing else', () => {
    expect(stamp("since: 'unreleased', other: 'unreleased'", '0.3.0')).toBe(
      "since: '0.3.0', other: 'unreleased'",
    );
    expect(stamp('"x-added-in": "unreleased"', '0.3.0')).toBe('"x-added-in": "0.3.0"');
    expect(stamp('<Since v="unreleased" /> and <Since v="0.2.0" />', '0.3.0')).toBe(
      '<Since v="0.3.0" /> and <Since v="0.2.0" />',
    );
  });

  it('stamps the files a release holds, and says which', () => {
    mkdirSync(join(root, 'src'), { recursive: true });
    mkdirSync(join(root, 'schema', 'v1'), { recursive: true });
    mkdirSync(join(root, 'docs', 'src', 'content', 'docs', 'reference'), { recursive: true });
    writeFileSync(join(root, 'src', 'usage.ts'), "since: 'unreleased'\n");
    writeFileSync(join(root, 'schema', 'v1', 'play.schema.json'), '{ "x-added-in": "unreleased" }\n');
    writeFileSync(join(root, 'schema', 'v1', 'list.schema.json'), '{ "x-added-in": "0.2.0" }\n');
    writeFileSync(
      join(root, 'docs', 'src', 'content', 'docs', 'reference', 'library.mdx'),
      '<Since v="unreleased" />\n',
    );
    expect(
      stampAll(root, '0.3.0')
        .map((file) => relative(root, file).split(sep).join('/'))
        .sort(),
    ).toEqual(['docs/src/content/docs/reference/library.mdx', 'schema/v1/play.schema.json', 'src/usage.ts']);
    expect(readFileSync(join(root, 'src', 'usage.ts'), 'utf8')).toBe("since: '0.3.0'\n");
    expect(stampAll(root, '0.3.1')).toEqual([]);
  });
});
