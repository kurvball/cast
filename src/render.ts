import { CastError } from './errors.ts';
import type { Role } from './role.ts';
import { renderClaudeCode, type ClaudeCodeOptions, type ClaudeCodeRendering } from './targets/claude-code.ts';
import { renderFake, type FakeOptions, type FakeRendering } from './targets/fake.ts';
import { renderMessages, type MessagesOptions, type MessagesRendering } from './targets/messages.ts';

export const TARGETS = ['claude-code', 'messages', 'fake'] as const;
export type Target = (typeof TARGETS)[number];

export interface RenderOptions {
  'claude-code'?: ClaudeCodeOptions;
  messages?: MessagesOptions;
  fake?: FakeOptions;
}

export type Rendering = ClaudeCodeRendering | MessagesRendering | FakeRendering;

export function render<I>(
  role: Role<I>,
  input: I,
  target: 'claude-code',
  options?: RenderOptions,
): ClaudeCodeRendering;
export function render<I>(
  role: Role<I>,
  input: I,
  target: 'messages',
  options?: RenderOptions,
): MessagesRendering;
export function render<I>(role: Role<I>, input: I, target: 'fake', options?: RenderOptions): FakeRendering;
export function render<I>(role: Role<I>, input: I, target: Target, options?: RenderOptions): Rendering;
export function render<I>(role: Role<I>, input: I, target: Target, options: RenderOptions = {}): Rendering {
  if (target === 'claude-code') return renderClaudeCode(role, input, options['claude-code']);
  if (target === 'messages') return renderMessages(role, input, options.messages);
  if (target === 'fake') return renderFake(role, input, options.fake);
  throw new CastError(
    'usage',
    `Cast doesn't render for "${String(target)}". It renders for: ${TARGETS.join(', ')}.`,
  );
}
