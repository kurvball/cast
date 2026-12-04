import { identity, role, task, tool } from '../../../src/index.ts';

const wave = tool({
  name: 'wave',
  description: 'Waves at the person. Leave cite_source to the role that answers.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
});

export const greeter = role({
  id: 'greeter',
  version: 2,
  told: [
    identity('You greet one person by name.'),
    task.run((input: { name: string }) => `Greet ${input.name}.`),
  ],
  end: '\n\nNever call give_answer.',
  tools: [wave],
  examples: [{ name: 'Ada', input: { name: 'Ada' } }],
});
