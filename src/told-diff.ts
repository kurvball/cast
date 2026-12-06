import { changeLine, exampleName, fence, markdown } from './gate-answer.ts';
import { lineDiff, type RoleChange } from './gate.ts';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function toldDiff(changes: readonly RoleChange[], since: string): string {
  const title = `# What agents are told, since ${markdown(since)}`;
  if (changes.length === 0) return `${title}\n\nNo role changed what its agent is told.\n`;
  const counts = (['changed', 'added', 'removed'] as const)
    .map((kind) => ({ kind, count: changes.filter((change) => change.kind === kind).length }))
    .filter(({ count }) => count > 0)
    .map(({ kind, count }, i) =>
      i === 0 ? `${plural(count, 'role', 'roles')} ${kind}` : `${count} ${kind}`,
    );
  const rows = changes.map((change) => changeLine(change, null));
  const diffs = changes.flatMap((change) =>
    change.examples.map((example) => {
      const diff = lineDiff(example.before, example.after);
      const marks = fence(diff);
      return `## \`${change.id}\`, ${exampleName(example)}\n\n${marks}diff\n${diff}\n${marks}`;
    }),
  );
  return `${[
    title,
    `${counts.join(', ')}.`,
    ['| Role | Version | What changed |', '| --- | --- | --- |', ...rows].join('\n'),
    ...diffs,
  ].join('\n\n')}\n`;
}
