import { CastError } from '../errors.ts';
import { hashOf } from '../json.ts';
import { joined, writeTold, type Role } from '../role.ts';
import { roleRef, sectionRefs, type RoleRef, type SectionRef } from './common.ts';

export interface SkillRendering {
  readonly v: 1;
  readonly target: 'skill';
  readonly role: RoleRef;
  readonly hash: string;
  readonly sections: readonly SectionRef[];
  readonly name: string;
  readonly description: string;
  readonly skill: string;
}

const INDICATOR = /^[-?:,[\]{}#&*!|>'"%@`]/;
const NOT_TEXT =
  /^(?:true|false|yes|no|on|off|y|n|null|~|[-+]?(?:\.inf|\.nan)|[-+]?(?:0x[0-9a-f]+|0o[0-7]+|[0-9][0-9_]*(?:\.[0-9_]*)?(?:e[-+]?[0-9]+)?|\.[0-9]+(?:e[-+]?[0-9]+)?))$/i;
const UNSEEN = new Set([0x7f, 0x85, 0x2028, 0x2029, 0xfeff]);
const unsafe = (text: string): boolean =>
  [...text].some((mark) => mark.codePointAt(0)! < 0x20 || UNSEEN.has(mark.codePointAt(0)!));

export function yamlScalar(text: string): string {
  const plain =
    text !== '' &&
    text.trim() === text &&
    !INDICATOR.test(text) &&
    !NOT_TEXT.test(text) &&
    !unsafe(text) &&
    !text.includes(': ') &&
    !text.includes(' #') &&
    !text.endsWith(':');
  return plain ? text : JSON.stringify(text);
}

export const frontmatterOf = (name: string, description: string): string =>
  `---\nname: ${yamlScalar(name)}\ndescription: ${yamlScalar(description)}\n---\n`;

export function renderSkill<I>(role: Role<I>, input: I): SkillRendering {
  const native = role.native.skill;
  if (native === undefined)
    throw new CastError(
      'render',
      `Role ${role.id}: a skill rendering needs its description, in native.skill: {description: "Use when …"}.`,
    );
  const writing = writeTold(role, input);
  const name = native.name ?? role.id;
  const skill = `${frontmatterOf(name, native.description)}\n${joined(
    writing.items.map((item) => item.text),
    role.join,
  )}${role.end}`;
  return {
    v: 1,
    target: 'skill',
    role: roleRef(role as Role<unknown>),
    hash: hashOf({ skill }),
    sections: sectionRefs(writing.sections),
    name,
    description: native.description,
    skill,
  };
}
