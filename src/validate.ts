import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import { CastError } from './errors.ts';
import { isObject, type JsonObject } from './json.ts';
import type { Role } from './role.ts';
import { roleRef, type RoleRef } from './targets/common.ts';

export type FailureCode = 'no_answer' | 'not_json' | 'schema' | 'wrong_tool' | 'unknown_tool' | (string & {});

export interface Failure {
  readonly code: FailureCode;
  readonly says: string;
  readonly pointer?: string;
}

export interface Validation {
  readonly v: 1;
  readonly ok: boolean;
  readonly role: RoleRef;
  readonly failures: readonly Failure[];
}

const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });
const compiled = new WeakMap<object, ValidateFunction>();

function validatorOf(schema: JsonObject, owner: string): ValidateFunction {
  let validator = compiled.get(schema);
  if (!validator) {
    try {
      validator = ajv.compile(schema);
    } catch (error) {
      throw new CastError('schema', `${owner}'s schema doesn't compile: ${(error as Error).message}`);
    }
    compiled.set(schema, validator);
  }
  return validator;
}

const said = (error: ErrorObject): string =>
  `${error.instancePath || 'the answer'} ${error.message ?? 'is not allowed'}`;

export function schemaFailures(schema: JsonObject, value: unknown, owner = 'A'): Failure[] {
  const validator = validatorOf(schema, owner);
  if (validator(value)) return [];
  return (validator.errors ?? []).map((error) => ({
    code: 'schema',
    says: said(error),
    pointer: error.instancePath,
  }));
}

function parsed(answer: unknown): { value: unknown } | Failure {
  if (answer === undefined || answer === null || (typeof answer === 'string' && answer.trim() === '')) {
    return { code: 'no_answer', says: 'There is no answer to validate.' };
  }
  if (typeof answer !== 'string') return { value: answer };
  try {
    return { value: JSON.parse(answer) as unknown };
  } catch {
    return { code: 'not_json', says: 'The answer is not JSON.' };
  }
}

function failuresOf(role: Role<unknown>, answer: unknown): Failure[] {
  const contract = role.contract;
  const got = parsed(answer);
  if ('code' in got) return 'none' in contract && got.code === 'not_json' ? [] : [got];
  if ('none' in contract) return [];
  if ('schema' in contract) return schemaFailures(contract.schema, got.value, `Role ${role.id}'s contract`);
  const call = got.value;
  if (!isObject(call) || typeof call.tool !== 'string' || !('input' in call)) {
    return [
      {
        code: 'wrong_tool',
        says: `The answer is not a final tool call: give {"tool": "${contract.endsWith}", "input": {…}}.`,
      },
    ];
  }
  if (call.tool !== contract.endsWith) {
    return [
      {
        code: 'wrong_tool',
        says: `The agent ended with "${call.tool}", and the contract ends with "${contract.endsWith}".`,
      },
    ];
  }
  const declared = role.tools.find((candidate) => candidate.name === contract.endsWith);
  if (!declared)
    return [
      {
        code: 'unknown_tool',
        says: `The role doesn't declare "${contract.endsWith}", the tool its contract ends with.`,
      },
    ];
  return schemaFailures(declared.inputSchema, call.input, `Role ${role.id}'s tool ${declared.name}`);
}

export function validate<I>(role: Role<I>, answer: unknown): Validation {
  const failures = failuresOf(role as Role<unknown>, answer);
  return { v: 1, ok: failures.length === 0, role: roleRef(role as Role<unknown>), failures };
}
