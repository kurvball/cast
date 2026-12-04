import type { JsonObject } from '../json.ts';
import type { Part, Role, Stability, Written } from '../role.ts';

export interface RoleRef {
  readonly id: string;
  readonly version: number;
  readonly hash: string;
}

export interface SectionRef {
  readonly name: string;
  readonly part: Part;
  readonly stability: Stability;
  readonly hash: string;
}

export const roleRef = (role: Role<unknown>): RoleRef => ({
  id: role.id,
  version: role.version,
  hash: role.hash,
});

export const sectionRefs = (sections: readonly Written[]): SectionRef[] =>
  sections.map(({ name, part, stability, hash }) => ({ name, part, stability, hash }));

export const thinkingOf = (thinking: 'adaptive' | JsonObject | undefined): JsonObject | undefined =>
  thinking === undefined ? undefined : thinking === 'adaptive' ? { type: 'adaptive' } : thinking;
