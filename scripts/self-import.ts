import { registerHooks } from 'node:module';

const INDEX = new URL('../src/index.ts', import.meta.url).href;

registerHooks({
  resolve: (specifier, context, next) =>
    specifier === '@kurvball/cast' ? { url: INDEX, shortCircuit: true } : next(specifier, context),
});
