import { identity, protocol, role, task } from '@kurvball/cast';

export interface ReleaseNotesInput {
  readonly text1: string | null;
  readonly text2: string | null;
}

export const releaseNotes = role({
  id: 'release-notes',
  version: 1,
  told: [
    identity('You write release notes.'),
    protocol('Group the changes under Added, Changed and Fixed.'),
    task.run((input: ReleaseNotesInput) => input.text1),
    protocol('# The changes'),
    task.run((input: ReleaseNotesInput) => input.text2),
    protocol('Keep each line short.'),
  ],
  end: '\n',
  examples: [
    {
      name: 'first-release',
      input: {
        text1: 'The reader is new to the app.',
        text2: '- A first release',
      },
    },
    {
      name: 'one-fix',
      input: {
        text1: null,
        text2: '- The export no longer drops rows',
      },
    },
    {
      name: 'two-features',
      input: {
        text1: null,
        text2: '- Faster board\n- Dark mode',
      },
    },
  ],
});
