import { CastError } from './errors.ts';
import { isObject } from './json.ts';
import type { Example, Role, Told } from './role.ts';

export interface TurnSpec<J> {
  told: readonly Told<J>[];
  join?: string;
  end?: string;
  fresh?: boolean;
  examples?: readonly Example<J>[];
}

export interface Turn<J = never, F extends boolean = boolean> {
  readonly kind: 'turn';
  readonly told: readonly Told<J>[];
  readonly join?: string;
  readonly end?: string;
  readonly fresh: F;
  readonly examples: readonly Example<J>[];
}

export type Turns = { readonly [name: string]: Turn<any, boolean> };

export type TurnInput<T> = T extends Turn<infer J, boolean> ? J : never;

const TURN_KEYS = ['told', 'join', 'end', 'fresh', 'examples'];

export function turn<J>(spec: TurnSpec<J> & { fresh: true }): Turn<J, true>;
export function turn<J>(spec: TurnSpec<J> & { fresh?: false }): Turn<J, false>;
export function turn<J>(spec: TurnSpec<J>): Turn<J, boolean>;
export function turn<J>(spec: TurnSpec<J>): Turn<J, boolean> {
  if (!isObject(spec))
    throw new CastError('role', 'turn({told, join?, end?, fresh?, examples?}) takes what the turn tells.');
  const extra = Object.keys(spec).find((key) => !TURN_KEYS.includes(key));
  if (extra !== undefined)
    throw new CastError('role', `A turn has no \`${extra}\`: ${TURN_KEYS.join(', ')}.`);
  if (!Array.isArray(spec.told) || spec.told.length === 0)
    throw new CastError('role', 'A turn tells the agent something: give its `told` at least one section.');
  return Object.freeze({
    kind: 'turn',
    told: Array.isArray(spec.told) ? Object.freeze([...spec.told]) : spec.told,
    ...(spec.join === undefined ? {} : { join: spec.join }),
    ...(spec.end === undefined ? {} : { end: spec.end }),
    fresh: spec.fresh ?? false,
    examples: Array.isArray(spec.examples)
      ? Object.freeze([...spec.examples])
      : (spec.examples ?? Object.freeze([])),
  }) as Turn<J, boolean>;
}

export const turnsOf = (played: Role<unknown, Turns>): [string, Turn<unknown>][] =>
  Object.entries(played.turns ?? {}) as [string, Turn<unknown>][];

export function turnRole<I>(played: Role<I, Turns>, name: string): Role<unknown> {
  const turns: Turns = played.turns ?? {};
  const chosen = Object.hasOwn(turns, name) ? turns[name] : undefined;
  if (chosen === undefined) {
    const names = Object.keys(turns);
    throw new CastError(
      'usage',
      `Role ${played.id} has no turn "${name}"${names.length === 0 ? ': it has no later turn.' : `. Its turns: ${names.join(', ')}.`}`,
    );
  }
  return Object.freeze({
    ...(played as Role<unknown>),
    told: chosen.told,
    join: chosen.join ?? played.join,
    end: chosen.end ?? (chosen.fresh ? played.end : ''),
    examples: chosen.examples,
    turns: {},
  }) as Role<unknown>;
}
