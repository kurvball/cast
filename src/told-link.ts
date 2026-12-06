import type { Rendering, Target } from './render.ts';
import type { RoleRef } from './targets/common.ts';
import type { TurnRendering } from './targets/turn.ts';

export interface ToldLink {
  readonly role: RoleRef;
  readonly rendering: string;
  readonly target: Target;
  readonly turn?: string;
}

export function toldLink(rendering: Rendering | TurnRendering): ToldLink {
  const { id, version, hash } = rendering.role;
  const turn = 'turn' in rendering ? rendering.turn : undefined;
  return {
    role: { id, version, hash },
    rendering: rendering.hash,
    target: rendering.target,
    ...(turn === undefined ? {} : { turn }),
  };
}
