import { CastError } from './errors.ts';
import type { Role } from './role.ts';
import { renderMessages, type MessagesOptions, type MessagesRendering } from './targets/messages.ts';

export const TARGETS = ['messages'] as const;
export type Target = (typeof TARGETS)[number];

export interface RenderOptions {
  messages?: MessagesOptions;
}

export type Rendering = MessagesRendering;

export function render<I>(
  role: Role<I>,
  input: I,
  target: 'messages',
  options?: RenderOptions,
): MessagesRendering;
export function render<I>(role: Role<I>, input: I, target: Target, options?: RenderOptions): Rendering;
export function render<I>(role: Role<I>, input: I, target: Target, options: RenderOptions = {}): Rendering {
  if (target === 'messages') return renderMessages(role, input, options.messages);
  throw new CastError(
    'usage',
    `Cast doesn't render for "${String(target)}". It renders for: ${TARGETS.join(', ')}.`,
  );
}
