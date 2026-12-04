import { identity, protocol, role, rules, task, tool } from '../../../src/index.ts';

const giveAnswer = tool({
  name: 'give_answer',
  description: 'Ends the run with the answer, and whether you are sure of it.',
  inputSchema: {
    type: 'object',
    properties: { answer: { type: 'string' }, sure: { type: 'boolean' } },
    required: ['answer', 'sure'],
    additionalProperties: false,
  },
});

export const answerer = role({
  id: 'answerer',
  version: 1,
  told: [
    identity('You answer one question.'),
    rules('Call look_up for a fact you lack, and call ask_around when no fact helps.'),
    protocol('End by calling `give_answer`, once.'),
    task.run((input: { question: string }) => input.question, { outside: true }),
  ],
  tools: [giveAnswer],
  toolServer: 'desk',
  contract: { endsWith: 'give_answer' },
  defaults: { model: 'claude-opus-5-5', effort: 'medium', maxTokens: 1024 },
  examples: [{ name: 'why', input: { question: 'Why is the sky blue?' } }],
});
