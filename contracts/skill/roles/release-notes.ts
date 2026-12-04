import { identity, protocol, role, rules } from '../../../src/index.ts';

export const releaseNotes = role({
  id: 'release-notes',
  version: 1,
  told: [
    identity('# Release notes'),
    protocol('Group the changes under Added, Changed and Fixed, newest first.'),
    rules('Never invent a change: write only what the list holds.'),
  ],
  end: '\n',
  native: {
    skill: {
      name: 'notes',
      description:
        'Use when asked to write release notes: "what changed", a changelog section, or a release post.',
    },
  },
});
