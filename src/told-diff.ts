import { changeLine, code, exampleName, fence } from './gate-answer.ts';
import { lineDiff, type RoleChange, type Told } from './gate.ts';

interface Named {
  readonly turn?: string;
  readonly name: string;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const marked = (text: string, mark: '+' | '-') =>
  text
    .split('\n')
    .map((line) => `${mark} ${line}`)
    .join('\n');

function textsOf(told: Told | undefined): (Named & { text: string })[] {
  if (told === undefined) return [];
  return [
    ...[...told.examples].map(([name, text]) => ({ name, text })),
    ...[...(told.turns ?? new Map<string, ReadonlyMap<string, string>>())].flatMap(([turn, examples]) =>
      [...examples].map(([name, text]) => ({ turn, name, text })),
    ),
  ].filter((each) => each.text !== '');
}

function block(id: string, example: Named, diff: string, kind = ''): string {
  const marks = fence(diff);
  return `## \`${id}\`, ${exampleName(example)}${kind}\n\n${marks}diff\n${diff}\n${marks}`;
}

export function toldDiff(
  changes: readonly RoleChange[],
  since: string,
  told: { readonly head: readonly Told[]; readonly base: readonly Told[] },
): string {
  const title = `# What agents are told, since ${code(since)}`;
  if (changes.length === 0) return `${title}\n\nNo role changed what its agent is told.\n`;
  const counts = (['changed', 'added', 'removed'] as const)
    .map((kind) => ({ kind, count: changes.filter((change) => change.kind === kind).length }))
    .filter(({ count }) => count > 0)
    .map(({ kind, count }, i) =>
      i === 0 ? `${plural(count, 'role', 'roles')} ${kind}` : `${count} ${kind}`,
    );
  const rows = changes.map((change) => changeLine(change, null));
  const diffs = changes.flatMap((change) => {
    if (change.kind === 'added')
      return textsOf(told.head.find((each) => each.id === change.id)).map((each) =>
        block(change.id, each, marked(each.text, '+'), ', new'),
      );
    if (change.kind === 'removed')
      return textsOf(told.base.find((each) => each.id === change.id)).map((each) =>
        block(change.id, each, marked(each.text, '-'), ', gone'),
      );
    return change.examples.map((example) =>
      block(change.id, example, lineDiff(example.before, example.after)),
    );
  });
  return `${[
    title,
    `${counts.join(', ')}.`,
    ['| Role | Version | What changed |', '| --- | --- | --- |', ...rows].join('\n'),
    ...diffs,
  ].join('\n\n')}\n`;
}
