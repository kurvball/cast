import type { Finding } from './check.ts';
import { CastError } from './errors.ts';
import { renderTurn, TARGETS, type Target } from './render.ts';
import { sectionsOf, type Role, type Told } from './role.ts';
import { turnRole, turnsOf, type Turns } from './turns.ts';

const LATER = TARGETS.filter((target): target is Exclude<Target, 'skill'> => target !== 'skill');

const changing = (told: readonly Told<unknown>[]): boolean =>
  sectionsOf(told).some((section) => section.stability !== 'fixed');

const dataSaid = (told: readonly Told<unknown>[]): boolean =>
  sectionsOf(told).some((section) => section.part === 'rules' && section.outsideIsData);

function rendered(
  role: Role<unknown, Turns>,
  name: string,
  input: unknown,
  target: Exclude<Target, 'skill'>,
): string {
  return JSON.stringify(renderTurn(role, name, input, target));
}

function exampleFindings(
  role: Role<unknown, Turns>,
  name: string,
  example: string,
  input: unknown,
): Finding[] {
  const refusals: string[] = [];
  const unstable = LATER.filter((target) => {
    try {
      return rendered(role, name, input, target) !== rendered(role, name, input, target);
    } catch (caught) {
      if (caught instanceof CastError && caught.code === 'render') {
        refusals.push(`${target}: ${caught.message}`);
        return false;
      }
      throw caught;
    }
  });
  const findings: Finding[] = [];
  if (refusals.filter((refusal) => !refusal.startsWith('fake:')).length === LATER.length - 1)
    findings.push({
      rule: 'renders-nowhere',
      level: 'error',
      says: `The example "${example}" of the turn "${name}" renders for neither Claude Code nor the Messages API. ${refusals.join(' ')}`,
      example,
      turn: name,
    });
  if (unstable.length > 0)
    findings.push({
      rule: 'unstable',
      level: 'error',
      says: `Rendering the example "${example}" of the turn "${name}" twice gives different bytes for ${unstable.join(', ')}: a section reads something other than its input, such as the clock.`,
      example,
      target: unstable.join(','),
      turn: name,
    });
  return findings;
}

function orderFinding(told: readonly Told<unknown>[], name: string): Finding[] {
  const placing = told.map((item) => {
    const stabilities = new Set(sectionsOf([item]).map((section) => section.stability));
    return stabilities.has('run') ? (stabilities.size > 1 ? 'mixed' : 'run') : 'stable';
  });
  const mixed = placing.filter((place) => place === 'mixed').length;
  const runAt = placing.findIndex((place) => place !== 'stable');
  const later = runAt === -1 ? 0 : placing.slice(runAt + 1).filter((place) => place === 'stable').length;
  if (mixed === 0 && later === 0) return [];
  const parts = [
    ...(later > 0
      ? [
          `${later} fixed or per-project top-level ${later === 1 ? 'section comes' : 'sections come'} after a per-run one`,
        ]
      : []),
    ...(mixed > 0
      ? [`${mixed} top-level ${mixed === 1 ? 'group mixes' : 'groups mix'} per-run and fixed sections`]
      : []),
  ];
  return [
    {
      rule: 'order',
      level: 'warning',
      says: `In the fresh turn "${name}", ${parts.join(', and ')}, so a cached prefix or a system prompt would have to reorder the text.`,
      turn: name,
    },
  ];
}

export function turnFindings(role: Role<unknown, Turns>): Finding[] {
  return turnsOf(role).flatMap(([name, each]) => {
    const played = turnRole(role, name);
    const findings: Finding[] = [];
    if (changing(each.told) && each.examples.length === 0)
      findings.push({
        rule: 'no-example',
        level: 'error',
        says: `Its turn "${name}" has per-project or per-run sections and no example, so the role's hash can't see what they write. Add examples to the turn.`,
        turn: name,
      });
    for (const example of each.examples)
      findings.push(...exampleFindings(role, name, example.name, example.input));
    if (each.fresh) findings.push(...orderFinding(played.told, name));
    const told = each.fresh ? each.told : [...role.told, ...each.told];
    if (sectionsOf(each.told).some((section) => section.outside) && !dataSaid(told))
      findings.push({
        rule: 'outside-text',
        level: 'warning',
        says: `A section of the turn "${name}" carries outside text, and no rules section ${each.fresh ? 'of that fresh turn' : 'of the role or the turn'} tells the agent that outside text is data (outsideIsData).`,
        turn: name,
      });
    return findings;
  });
}
