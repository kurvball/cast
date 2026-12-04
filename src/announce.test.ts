import { describe, expect, it } from 'vitest';
import { announcedIn } from './announce.ts';

const FILE = '.changeset/kind-words.md';

describe('a changeset’s announce block', () => {
  it('reads each cast line, with the summary as the why unless the line gives its own', () => {
    const text = [
      '---',
      "'@acme/app': minor",
      '---',
      '',
      'The notes are grouped by kind.',
      'They read better.',
      '',
      'More words, past the summary.',
      '',
      '```announce',
      'cast: notes',
      '',
      '# a comment',
      'rehearse: contracts/*.rehearse.yaml',
      'cast: answerer — it answers in French now',
      'cast: greeter —',
      '```',
      '',
      '~~~announce',
      'cast: fresh',
      '~~~',
    ].join('\n');
    expect(announcedIn(text, FILE)).toEqual({
      announced: [
        { role: 'notes', why: 'The notes are grouped by kind. They read better.', file: FILE, line: 11 },
        { role: 'answerer', why: 'it answers in French now', file: FILE, line: 15 },
        { role: 'greeter', why: 'The notes are grouped by kind. They read better.', file: FILE, line: 16 },
        { role: 'fresh', why: 'The notes are grouped by kind. They read better.', file: FILE, line: 20 },
      ],
      unreadable: [],
    });
  });

  it('reports each line it can’t read with its file and line, and reads on', () => {
    const text = [
      '---',
      '---',
      '',
      '```announce',
      'just words',
      'cast:',
      'cast: Not An Id',
      'cast: notes',
      'other-tool: anything at all',
      '```',
    ].join('\n');
    const read = announcedIn(text, FILE);
    expect(read.unreadable.map((entry) => [entry.line, entry.says])).toEqual([
      [5, expect.stringContaining("can't read “just words”")],
      [6, 'The line names no role after cast:.'],
      [7, expect.stringContaining("“Not An Id” isn't a role's id")],
      [8, expect.stringContaining('announces notes with no why')],
    ]);
    expect(read.announced).toEqual([]);
  });

  it('skips code that isn’t an announce block, however long its fence, and a file with no block', () => {
    const text = [
      '```inline``` code in the summary is no fence.',
      '',
      '````md',
      '```announce',
      'cast: inside-an-example',
      '```',
      '````',
      '',
      '```ts',
      'cast: not-this-either',
      '```',
    ].join('\n');
    expect(announcedIn(text, FILE)).toEqual({ announced: [], unreadable: [] });
    expect(
      announcedIn(`${text}\n\n\`\`\`announce title="for tools"\ncast: notes\n\`\`\`\n`, FILE).announced,
    ).toEqual([
      {
        role: 'notes',
        why: '```inline``` code in the summary is no fence.',
        file: FILE,
        line: 14,
      },
    ]);
    expect(announcedIn('A summary.\n\n```announce\ncast: notes\n', FILE)).toEqual({
      announced: [{ role: 'notes', why: 'A summary.', file: FILE, line: 4 }],
      unreadable: [
        {
          file: FILE,
          line: 3,
          text: '```announce',
          says: 'The announce block that opens here never closes: end it with the same fence.',
        },
      ],
    });
    expect(announcedIn('---\n---\n\nJust a summary.\n', FILE)).toEqual({ announced: [], unreadable: [] });
  });
});
