---
'@kurvball/cast': minor
---

The `agent-sdk` target takes the SDK's `thinking` (`'adaptive'`, or `{ type: 'adaptive' | 'enabled' | 'disabled', budgetTokens?, display? }`) and a `fallbackModel` in its options, and `launch.settings` as an object as well as a path. Each is rendered into `query()`'s options under the SDK's own name. The thinking and the fallback model join the rendering's hash only when given, so every rendering without them keeps its hash; the settings stay out of it, as the path did.

```announce
rehearse: contracts/render-agent-sdk-thinking.rehearse.yaml — new: the agent-sdk rendering with thinking, a fallback model and a settings object
```
