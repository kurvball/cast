import type { JsonObject } from './json.ts';
import type { Role } from './role.ts';

export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
}

export const toolsOf = <I>(role: Role<I>): ToolDefinition[] =>
  role.tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
