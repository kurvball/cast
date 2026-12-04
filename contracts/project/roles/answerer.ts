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

const citeSource = tool({
  name: 'cite_source',
  description: 'Names where a fact comes from, before you rely on it.',
  inputSchema: {
    type: 'object',
    properties: { source: { type: 'string' } },
    required: ['source'],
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
  tools: [citeSource, giveAnswer],
  toolServer: 'desk',
  contract: { endsWith: 'give_answer' },
  defaults: { model: 'claude-opus-5-5', effort: 'medium', maxTokens: 1024 },
  native: {
    'claude-code': {
      settingSources: 'project,local',
      permissionMode: 'default',
      disallowedTools: ['WebFetch'],
    },
  },
  examples: [{ name: 'why', input: { question: 'Why is the sky blue?' } }],
});
