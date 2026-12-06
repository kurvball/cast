import { render, toldLink, type AgentSdkMcpServer } from '@kurvball/cast';
import { developer, type DeveloperInput } from '../roles/developer.ts';

export function startOptions(
  input: DeveloperInput,
  cwd: string,
  claude: string,
  workshop: AgentSdkMcpServer,
) {
  const rendering = render(developer, input, 'agent-sdk', {
    'agent-sdk': {
      systemPrompt: 'append',
      fallbackModel: 'claude-sonnet-5-5',
      thinking: { type: 'adaptive', display: 'summarized' },
      launch: {
        settings: { permissions: { deny: ['WebFetch'] } },
        toolServer: workshop,
        additionalDirectories: [cwd],
      },
    },
  });
  return {
    prompt: rendering.prompt,
    options: { ...rendering.options, cwd, pathToClaudeCodeExecutable: claude },
    told: toldLink(rendering),
  };
}
