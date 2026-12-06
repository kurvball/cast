import { render, renderTurn, toldLink } from '@kurvball/cast';
import { planner, type Correction, type Notes } from '../roles/planner.ts';

export function firstTurn(change: string) {
  const rendering = render(planner, { change }, 'agent-sdk', { 'agent-sdk': { systemPrompt: 'append' } });
  return { prompt: rendering.prompt, options: rendering.options, told: toldLink(rendering) };
}

export function correction(said: Correction, sessionId: string) {
  const rendering = renderTurn(planner, 'corrected', said, 'agent-sdk');
  return { prompt: rendering.prompt, options: { resume: sessionId }, told: toldLink(rendering) };
}

export function nextPhase(kept: Notes) {
  const rendering = renderTurn(planner, 'next-phase', kept, 'agent-sdk', {
    'agent-sdk': { systemPrompt: 'append' },
  });
  return { prompt: rendering.prompt, options: rendering.options, told: toldLink(rendering) };
}
