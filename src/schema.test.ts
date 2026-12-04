import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCHEMA_DIR, schemaNames, schemaValidator } from './schema.ts';

describe('the v1 schemas', () => {
  it('each compiles, carries its own $id, and has a sample that validates', () => {
    const samples = readdirSync(`${SCHEMA_DIR}samples`);
    for (const name of schemaNames()) {
      const schema = JSON.parse(readFileSync(`${SCHEMA_DIR}${name}.schema.json`, 'utf8')) as { $id: string };
      expect(schema.$id).toBe(`https://kurvball.github.io/cast/schema/v1/${name}.schema.json`);
      const validator = schemaValidator(name);
      if (name === 'common') continue;
      const sample = samples.find((file) => file === `${name}.json`);
      expect(sample, `schema/v1/samples/${name}.json`).toBeDefined();
      const value = JSON.parse(readFileSync(`${SCHEMA_DIR}samples/${sample}`, 'utf8')) as unknown;
      expect(validator(value), `${name}: ${JSON.stringify(validator.errors)}`).toBe(true);
    }
  });
});
