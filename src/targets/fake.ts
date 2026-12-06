import { hashOf, type JsonObject } from '../json.ts';
import { joined, writeTold, type Contract, type Role } from '../role.ts';
import { roleRef, sectionRefs, type RoleRef, type SectionRef } from './common.ts';

export interface FakeTool {
  readonly name: string;
  readonly inputSchema: JsonObject;
}

export interface FakeRendering {
  readonly v: 1;
  readonly target: 'fake';
  readonly role: RoleRef;
  readonly turn?: string;
  readonly hash: string;
  readonly sections: readonly SectionRef[];
  readonly text: { readonly stable: string | null; readonly run: string | null };
  readonly tools: readonly FakeTool[];
  readonly contract: Contract;
  readonly model: string | null;
  readonly effort: string | null;
}

export interface FakeOptions {
  model?: string;
  effort?: string;
}

export function renderFake<I>(role: Role<I>, input: I, options: FakeOptions = {}): FakeRendering {
  const writing = writeTold(role, input);
  const any = role as Role<unknown>;
  const pick = (run: boolean) => {
    const items = writing.items.filter((item) => item.stabilities.has('run') === run && item.text !== null);
    return items.length === 0
      ? null
      : joined(
          items.map((item) => item.text),
          role.join,
        );
  };
  const text = { stable: pick(false), run: pick(true) };
  const tools = role.tools.map((declared) => ({ name: declared.name, inputSchema: declared.inputSchema }));
  const model = options.model ?? role.defaults.model ?? null;
  const effort = options.effort ?? role.defaults.effort ?? null;
  return {
    v: 1,
    target: 'fake',
    role: roleRef(any),
    hash: hashOf({ contract: role.contract, effort, model, text, tools }),
    sections: sectionRefs(writing.sections),
    text,
    tools,
    contract: role.contract,
    model,
    effort,
  };
}
