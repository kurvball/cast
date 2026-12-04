import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightLinksValidator from 'starlight-links-validator';
import starlightLlmsTxt from 'starlight-llms-txt';

const site = process.env.DOCS_SITE || 'https://cast.kurvball.ca';
const base = (process.env.DOCS_BASE || '').replace(/\/+$/, '');

const llmsTxt = starlightLlmsTxt({
  projectName: 'Cast',
  description:
    'Cast gives every agent one versioned definition of what it is told, a role, and renders it exactly for whichever engine runs it: the Claude Code CLI, the Messages API, or a fake engine for tests. It runs nothing: no agent loop, no model call, no tool, no budget.',
  details:
    'The package is `@kurvball/cast` and its command is `rolecast`, never `cast`, a name other tools own. Run it through a package manager (`pnpm exec rolecast`). Every command that takes `--json` prints one JSON object whose shape the JSON contract page describes.',
  customSets: [
    {
      label: 'Start',
      paths: ['index', 'get-started', 'tutorial/**'],
      description: 'what Cast is, how to install it, and a tutorial',
    },
    {
      label: 'Learn',
      paths: ['concepts/**'],
      description: 'roles and parts, renderings and engines, hashes and versions, checks and run records',
    },
    {
      label: 'Do',
      paths: ['guides/**', 'recipes/**', 'examples/**'],
      description: 'guides, recipes and examples for one task each',
    },
    {
      label: 'Look up',
      paths: ['reference/**', 'upgrade/**', 'changelog'],
      description: 'the CLI, the config file, the JSON contract, the library, versions and the changelog',
    },
    { label: 'For agents', paths: ['agent-skill'], description: 'the skill Cast ships for coding agents' },
  ],
  exclude: ['404'],
});

export default defineConfig({
  site,
  ...(base && { base }),
  integrations: [
    starlight({
      title: 'Cast',
      description:
        'One versioned definition of what each agent is told, rendered exactly for the engine that runs it.',
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/kurvball/cast' }],
      editLink: { baseUrl: 'https://github.com/kurvball/cast/edit/main/docs/' },
      components: { SiteTitle: './src/components/SiteTitle.astro' },
      lastUpdated: false,
      favicon: '/favicon.svg',
      disable404Route: true,
      plugins: [
        llmsTxt,
        ...(base ? [] : [starlightLinksValidator({ errorOnRelativeLinks: false, exclude: ['/llms*.txt'] })]),
      ],
      sidebar: [
        {
          label: 'Start',
          items: [
            { label: 'Overview', link: '/' },
            { label: 'Get started', link: '/get-started/' },
            { label: 'Tutorial', items: [{ autogenerate: { directory: 'tutorial' } }] },
          ],
        },
        {
          label: 'Learn',
          items: [{ label: 'Concepts', items: [{ autogenerate: { directory: 'concepts' } }] }],
        },
        {
          label: 'Do',
          items: [
            { label: 'Guides', items: [{ autogenerate: { directory: 'guides' } }] },
            { label: 'Recipes', items: [{ autogenerate: { directory: 'recipes' } }] },
            { label: 'Examples', items: [{ autogenerate: { directory: 'examples' } }] },
          ],
        },
        {
          label: 'Look up',
          items: [
            {
              label: 'Reference',
              items: [
                { label: 'CLI', link: '/reference/cli/' },
                { label: 'Config file', link: '/reference/config/' },
                { label: 'JSON contract', link: '/reference/json/' },
                { label: 'Library API', link: '/reference/library/' },
                { label: 'MCP server', link: '/reference/mcp/' },
                { label: 'Versions and releases', link: '/reference/versioning/' },
              ],
            },
            { label: 'Upgrade', items: [{ autogenerate: { directory: 'upgrade' } }] },
            { label: 'Changelog', link: '/changelog/' },
          ],
        },
        { label: 'For agents', items: [{ label: 'Agent skill', link: '/agent-skill/' }] },
      ],
    }),
  ],
});
