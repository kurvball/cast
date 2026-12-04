import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightLinksValidator from 'starlight-links-validator';

const site = process.env.DOCS_SITE || 'https://kurvball.github.io';
const base = (process.env.DOCS_BASE || '').replace(/\/+$/, '');

export default defineConfig({
  site,
  ...(base && { base }),
  integrations: [
    starlight({
      title: 'Cast',
      description:
        'One versioned definition of what each agent is told, rendered exactly for the engine that runs it.',
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/kurvball/cast' }],
      lastUpdated: false,
      favicon: '/favicon.svg',
      disable404Route: true,
      plugins: base ? [] : [starlightLinksValidator({ errorOnRelativeLinks: false })],
      sidebar: [
        { label: 'Overview', link: '/' },
        { label: 'Get started', link: '/get-started/' },
        { label: 'Concepts', items: [{ autogenerate: { directory: 'concepts' } }] },
        { label: 'Guides', items: [{ autogenerate: { directory: 'guides' } }] },
        { label: 'Reference', items: [{ autogenerate: { directory: 'reference' } }] },
        { label: 'Examples', items: [{ autogenerate: { directory: 'examples' } }] },
        { label: 'Agent skill', link: '/agent-skill/' },
        { label: 'Changelog', link: '/changelog/' },
      ],
    }),
  ],
});
