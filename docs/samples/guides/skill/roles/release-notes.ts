import { identity, protocol, role, rules } from '@kurvball/cast';

export const releaseNotes = role({
  id: 'release-notes',
  version: 1,
  told: [
    identity('# Release notes'),
    protocol('Read the merged pull requests since the last tag, then group what users will notice.'),
    protocol('Group the changes under Added, Changed and Fixed, newest first, one line each.'),
    rules('Never invent a change: write only what the pull requests hold.'),
  ],
  end: '\n',
  native: {
    skill: {
      description:
        'Use when asked to write release notes, a changelog section or a release post for this app.',
    },
  },
});
