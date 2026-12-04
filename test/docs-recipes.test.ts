import { describe, expect, it } from 'vitest';
import { schemaValidator } from '../src/schema.ts';
import { record, runSchema } from '../docs/samples/recipes/run-record.ts';

describe('the recipes, run as written', () => {
  it('writes a run record its schema accepts', () => {
    const validator = schemaValidator('run');
    expect(validator(record), JSON.stringify(validator.errors)).toBe(true);
    expect(runSchema.$id).toBe('https://cast.kurvball.ca/schema/v1/run.schema.json');
  });
});
