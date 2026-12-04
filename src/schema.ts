import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';

export const SCHEMA_DIR = fileURLToPath(new URL('../schema/v1/', import.meta.url));

let compiled: Map<string, ValidateFunction> | null = null;

export function schemaNames(): string[] {
  return readdirSync(SCHEMA_DIR)
    .filter((file) => file.endsWith('.schema.json'))
    .map((file) => file.replace(/\.schema\.json$/, ''))
    .sort();
}

export function schemaValidator(name: string): ValidateFunction {
  if (!compiled) {
    const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });
    for (const each of schemaNames()) {
      ajv.addSchema(JSON.parse(readFileSync(`${SCHEMA_DIR}${each}.schema.json`, 'utf8')) as object);
    }
    compiled = new Map(
      schemaNames().map((each) => [
        each,
        ajv.getSchema(`https://kurvball.github.io/cast/schema/v1/${each}.schema.json`)!,
      ]),
    );
  }
  const validator = compiled.get(name);
  if (!validator) throw new Error(`No schema named ${name} in schema/v1/.`);
  return validator;
}
