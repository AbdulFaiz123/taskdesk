# Connector logos

Brand logos for the Connectors page (`web/connectorCatalog.ts`, `logoOf`). Each logo is the trademark of its owner
and is shown only to name that service.

- svgl (MIT, github.com/pheralb/svgl): google, ms365 (Microsoft), slack, notion, atlassian, todoist, figma,
  canva, github, linear, gitlab, sentry, vercel, cloudflare, supabase, posthog.
- Simple Icons 16.39.0 (CC0, simpleicons.org), filled with the brand colour: airtable, hubspot, intercom; calcom (its "Cal" on the black app tile) and stripe (its S on the purple tile).
- context7.png: the service's own site icon.
- monday.svg, zapier.svg: drawn after the monday.com and Zapier marks.

A new service: add `<id>.svg` here (or set `logo` on its catalog entry); `connectorCatalog.test.ts` checks that
every entry has its file.
