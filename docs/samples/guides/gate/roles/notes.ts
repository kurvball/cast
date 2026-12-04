import { identity, protocol, role, task, tool } from '@kurvball/cast';

const saveNotes = tool({
  name: 'save_notes',
  description: 'Saves the notes.',
  inputSchema: { type: 'object' },
});

export const notes = role({
  id: 'notes',
  version: 1,
  told: [
    identity('You write the release notes for one version of a web app.'),
    protocol('Group the changes under Added, Changed and Fixed.'),
    protocol('Call `save_notes` once, with the notes.'),
    task.run((input: { changes: string[] }) => input.changes.map((change) => `- ${change}`).join('\n')),
  ],
  tools: [saveNotes],
  contract: { endsWith: 'save_notes' },
  examples: [
    { name: 'two changes', input: { changes: ['Export the board as a spreadsheet', 'Faster loading'] } },
  ],
});
