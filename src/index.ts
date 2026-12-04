export { CastError } from './errors.ts';
export { canonical, hashOf, sha256, type JsonObject, type JsonValue } from './json.ts';
export {
  group,
  identity,
  isRole,
  knowledge,
  protocol,
  role,
  rules,
  task,
  tool,
  PARTS,
  STABILITIES,
  type ClaudeCodeNative,
  type Contract,
  type Defaults,
  type Example,
  type Group,
  type Native,
  type Part,
  type Role,
  type RoleSpec,
  type Section,
  type SectionOptions,
  type Stability,
  type Told,
  type Tool,
  type Write,
} from './role.ts';
export { defineConfig, type CastConfig } from './config.ts';
export { render, TARGETS, type RenderOptions, type Rendering, type Target } from './render.ts';
export type { MessagesOptions, MessagesRendering } from './targets/messages.ts';
export type { RoleRef, SectionRef } from './targets/common.ts';
export { validate, type Failure, type FailureCode, type Validation } from './validate.ts';
export { VERSION } from './version.ts';
