import { CastError } from '../errors.ts';
import { sha256 } from '../json.ts';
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

const INDICATOR = /^[-?:,[\]{}#&*!|>'"%@`=<.+0-9]/;
const NOT_TEXT = /^(?:true|false|yes|no|on|off|y|n|null|~)$/i;
const ESCAPED = new Set([0x2028, 0x2029, 0xfeff, 0xfffe, 0xffff]);

const escaped = (point: number): boolean =>
  point < 0x20 ||
  (point >= 0x7f && point <= 0x9f) ||
  (point >= 0xd800 && point <= 0xdfff) ||
  ESCAPED.has(point);

export function yamlScalar(text: string): string {
  const points = [...text].map((mark) => mark.codePointAt(0)!);
  const plain =
    text !== '' &&
    text.trim() === text &&
    !INDICATOR.test(text) &&
    !NOT_TEXT.test(text) &&
    !points.some(escaped) &&
    !text.includes(': ') &&
    !text.includes(' #') &&
    !text.endsWith(':');
  if (plain) return text;
  return [...JSON.stringify(text)]
    .map((mark) => {
      const point = mark.codePointAt(0)!;
      return point >= 0x20 && escaped(point) ? `\\u${point.toString(16).padStart(4, '0')}` : mark;
    })
    .join('');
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
    hash: sha256(skill),
    sections: sectionRefs(writing.sections),
    name,
    description: native.description,
    skill,
  };
}
