import { CastError } from './errors.ts';
import type { Role } from './role.ts';
import { turnRole, type Turn, type TurnInput, type Turns } from './turns.ts';
import { renderAgentSdk, type AgentSdkOptions, type AgentSdkRendering } from './targets/agent-sdk.ts';
import { renderClaudeCode, type ClaudeCodeOptions, type ClaudeCodeRendering } from './targets/claude-code.ts';
import { renderFake, type FakeOptions, type FakeRendering } from './targets/fake.ts';
import { renderMessages, type MessagesOptions, type MessagesRendering } from './targets/messages.ts';
import { renderSkill, type SkillRendering } from './targets/skill.ts';
import {
  renderLater,
  type AgentSdkTurnRendering,
  type ClaudeCodeTurnRendering,
  type FakeTurnRendering,
  type MessagesTurnRendering,
  type TurnRendering,
} from './targets/turn.ts';

export const TARGETS = ['claude-code', 'messages', 'fake', 'agent-sdk', 'skill'] as const;
export type Target = (typeof TARGETS)[number];

export interface RenderOptions {
  'claude-code'?: ClaudeCodeOptions;
  messages?: MessagesOptions;
  fake?: FakeOptions;
  'agent-sdk'?: AgentSdkOptions;
}

export type Rendering =
  ClaudeCodeRendering | MessagesRendering | FakeRendering | AgentSdkRendering | SkillRendering;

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
export function render<I>(
  role: Role<I>,
  input: I,
  target: 'agent-sdk',
  options?: RenderOptions,
): AgentSdkRendering;
export function render<I>(role: Role<I>, input: I, target: 'skill', options?: RenderOptions): SkillRendering;
export function render<I>(role: Role<I>, input: I, target: Target, options?: RenderOptions): Rendering;
export function render<I>(role: Role<I>, input: I, target: Target, options: RenderOptions = {}): Rendering {
  if (target === 'claude-code') return renderClaudeCode(role, input, options['claude-code']);
  if (target === 'messages') return renderMessages(role, input, options.messages);
  if (target === 'fake') return renderFake(role, input, options.fake);
  if (target === 'agent-sdk') return renderAgentSdk(role, input, options['agent-sdk']);
  if (target === 'skill') return renderSkill(role, input);
  throw new CastError(
    'usage',
    `Cast doesn't render for "${String(target)}". It renders for: ${TARGETS.join(', ')}.`,
  );
}

type ByFresh<X, First, Later> =
  X extends Turn<any, true> ? First : X extends Turn<any, false> ? Later : First | Later;

type IsUnion<K, All = K> = K extends unknown ? ([All] extends [K] ? false : true) : never;
type OneTurnInput<T extends Turns, K extends keyof T> = true extends IsUnion<K> ? never : TurnInput<T[K]>;

export function renderTurn<I, T extends Turns, K extends keyof T & string>(
  role: Role<I, T>,
  turn: K,
  input: OneTurnInput<T, K>,
  target: 'claude-code',
  options?: RenderOptions,
): ByFresh<T[K], ClaudeCodeRendering, ClaudeCodeTurnRendering>;
export function renderTurn<I, T extends Turns, K extends keyof T & string>(
  role: Role<I, T>,
  turn: K,
  input: OneTurnInput<T, K>,
  target: 'messages',
  options?: RenderOptions,
): ByFresh<T[K], MessagesRendering, MessagesTurnRendering>;
export function renderTurn<I, T extends Turns, K extends keyof T & string>(
  role: Role<I, T>,
  turn: K,
  input: OneTurnInput<T, K>,
  target: 'fake',
  options?: RenderOptions,
): ByFresh<T[K], FakeRendering, FakeTurnRendering>;
export function renderTurn<I, T extends Turns, K extends keyof T & string>(
  role: Role<I, T>,
  turn: K,
  input: OneTurnInput<T, K>,
  target: 'agent-sdk',
  options?: RenderOptions,
): ByFresh<T[K], AgentSdkRendering, AgentSdkTurnRendering>;
export function renderTurn<I, T extends Turns, K extends keyof T & string>(
  role: Role<I, T>,
  turn: K,
  input: OneTurnInput<T, K>,
  target: Exclude<Target, 'skill'>,
  options?: RenderOptions,
): Rendering | TurnRendering;
export function renderTurn<I, T extends Turns, K extends keyof T & string>(
  role: Role<I, T>,
  turn: K,
  input: OneTurnInput<T, K>,
  target: Target,
  options: RenderOptions = {},
): Rendering | TurnRendering {
  const played = turnRole(role as unknown as Role<unknown, Turns>, turn);
  if (target === 'skill')
    throw new CastError('render', `Role ${role.id}: a skill is one file, so it has no later turn to render.`);
  if (!(TARGETS as readonly string[]).includes(target))
    throw new CastError(
      'usage',
      `Cast doesn't render for "${String(target)}". It renders for: ${TARGETS.join(', ')}.`,
    );
  if (!role.turns[turn]!.fresh) {
    if (Object.keys(options ?? {}).length > 0)
      throw new CastError(
        'render',
        `Role ${role.id}: the turn "${turn}" continues the conversation, which has its options from its first turn, so it takes none.`,
      );
    return renderLater(played, turn, input, target);
  }
  const { v, target: rendered, role: ref, ...rest } = render(played, input as unknown, target, options);
  return { v, target: rendered, role: ref, turn, ...rest } as unknown as Rendering;
}
