import { identity, role, task } from '../../../src/index.ts';

export const greeter = role({
  id: 'greeter',
  version: 1,
  told: [
    identity('You greet one person by name.'),
    task.run((input: { name: string }) => `Greet ${input.name}.`),
  ],
  examples: [{ name: 'Ada', input: { name: 'Ada' } }],
});
