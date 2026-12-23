// The TextStack docs site (#1275). Content is the plain Markdown in ../../docs; this folder is tooling only.
import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
import { readFileSync } from 'node:fs'

// The ADR index (docs/architecture/adr/README.md) gives each ADR's status. Starlight's `autogenerate` does not find
// pages that load from ../../docs (#1704), so the two groups are built here: decisions in force, and history.
const adrs = { now: [], history: [] }
for (const [, file, status] of readFileSync(new URL('../../docs/architecture/adr/README.md', import.meta.url), 'utf8')
  .matchAll(/^\|[^|]*\|[^|]*\]\(([^)]+)\.md\)[^|]*\|\s*([^|]+)\|/gm))
  adrs[/^(Accepted|Done)/.test(status) ? 'now' : 'history'].push(`architecture/adr/${file}`)

export default defineConfig({
  // GitHub Pages serves a project under /<repo>/; a custom domain serves it at /.
  site: process.env.DOCS_SITE || 'https://docs.textstack.app',
  base: process.env.DOCS_BASE || '/',
  integrations: [
    {
      name: 'page-scripts',
      hooks: {
        'astro:config:setup': ({ injectScript }) =>
          injectScript(
            'page',
            ['mermaid', 'lesson'].map((f) => `import ${JSON.stringify(new URL(`./src/${f}.js`, import.meta.url).pathname)}`).join(';'),
          ),
      },
    },
    starlight({
      title: 'TextStack docs',
      logo: { light: './src/mark-light.svg', dark: './src/mark-dark.svg', alt: '' },
      // The app's own font files: Source Sans 3 here, the TextStack serif in theme.css.
      customCss: ['../../apps/web/src/styles/fonts.android.css', './src/theme.css'],
      expressiveCode: { styleOverrides: { borderRadius: '0.5rem' } },
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/mrviduus/textstack' }],
      editLink: { baseUrl: 'https://github.com/mrviduus/textstack/edit/main/tools/docs-site/' },
      sidebar: [
        {
          label: 'Help',
          items: ['help', 'help/add-a-book', 'help/find-a-book', 'help/read', 'help/read-offline', 'help/highlights', 'help/words', 'help/assistant', 'help/friends', 'help/account'],
        },
        { label: 'Stories', items: ['stories', 'stories/scenarios', 'glossary', 'writing'] },
        {
          label: 'Start',
          items: [
            {
              label: 'Run it locally',
              items: ['start/run-locally', 'start/run-1-get-the-code', 'start/run-2-start-it', 'start/run-3-open-a-book'],
            },
            {
              label: 'Ship a first pull request',
              items: ['start/first-pr', 'start/pr-1-pick-the-work', 'start/pr-2-change-and-check', 'start/pr-3-open-the-pull-request'],
            },
          ],
        },
        {
          label: 'How it works',
          items: [
            'architecture/story',
            'architecture',
            'architecture/flows',
            'architecture/database',
            'architecture/frontend',
            'architecture/auth',
            'architecture/security',
            {
              label: 'Decisions',
              collapsed: true,
              items: [
                'architecture/adr',
                ...adrs.now,
                { label: 'History', collapsed: true, items: adrs.history },
              ],
            },
          ],
        },
        {
          label: 'Reference',
          items: [
            'reference/environment-variables',
            'reference/mcp',
            'guides/testing',
            'architecture/data-model',
            'architecture/data-access',
          ],
        },
        { label: 'Self-host', items: ['self-host'] },
      ],
    }),
  ],
})
