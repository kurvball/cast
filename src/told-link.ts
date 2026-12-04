import type { Rendering, Target } from './render.ts';
import type { RoleRef } from './targets/common.ts';

export interface ToldLink {
  readonly role: RoleRef;
  readonly rendering: string;
  readonly target: Target;
}

export function toldLink(rendering: Rendering): ToldLink {
  const { id, version, hash } = rendering.role;
  return { role: { id, version, hash }, rendering: rendering.hash, target: rendering.target };
}
