import { CastError } from '../errors.ts';
import { hashOf, sha256, type JsonObject } from '../json.ts';
import { joined, writeTold, type Role } from '../role.ts';
import { roleRef, sectionRefs, type RoleRef, type SectionRef } from './common.ts';

interface Later {
  readonly v: 1;
  readonly role: RoleRef;
  readonly turn: string;
  readonly hash: string;
  readonly sections: readonly SectionRef[];
}

export interface ClaudeCodeTurnRendering extends Later {
  readonly target: 'claude-code';
  readonly message: string;
}

export interface MessagesTurnRendering extends Later {
  readonly target: 'messages';
  readonly message: JsonObject;
}

export interface AgentSdkTurnRendering extends Later {
  readonly target: 'agent-sdk';
  readonly prompt: string;
}

export interface FakeTurnRendering extends Later {
  readonly target: 'fake';
  readonly message: string;
}

export type TurnRendering =
  ClaudeCodeTurnRendering | MessagesTurnRendering | AgentSdkTurnRendering | FakeTurnRendering;

export type LaterTarget = TurnRendering['target'];

export function renderLater(
  played: Role<unknown>,
  turn: string,
  input: unknown,
  target: LaterTarget,
): TurnRendering {
  const writing = writeTold(played, input);
  const told = joined(
    writing.items.map((item) => item.text),
    played.join,
  );
  if (told === '')
    throw new CastError('render', `Role ${played.id}: the turn "${turn}" writes nothing for this input.`);
  const text = `${told}${played.end}`;
  const head = <T extends LaterTarget>(named: T) => ({
    v: 1 as const,
    target: named,
    role: roleRef(played),
    turn,
  });
  const sections = sectionRefs(writing.sections);
  if (target === 'messages') {
    const message: JsonObject = { content: [{ text, type: 'text' }], role: 'user' };
    return { ...head(target), hash: sha256(JSON.stringify(message)), sections, message };
  }
  if (target === 'agent-sdk')
    return { ...head(target), hash: hashOf({ prompt: text }), sections, prompt: text };
  return { ...head(target), hash: hashOf({ message: text }), sections, message: text };
}
