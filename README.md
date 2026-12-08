# dire-states blog

The blog at [dire-states.github.io/blog](https://dire-states.github.io/blog/). Each post is a
markdown file in `posts/`. Pushing to `main` builds the site and publishes it to GitHub Pages.

## Write a post

Add a file named `posts/YYYY-MM-DD-slug.md`:

```md
---
title: How long do sectors live?
description: One line for the index, the feed and link previews.
tags: [filecoin, sectors]
---

The post, in markdown.
```

The post is published at `/blog/slug/`. Every front matter field is optional:

| Field         | Default                                  |
| ------------- | ---------------------------------------- |
| `title`       | the first `# Heading`, then the filename |
| `description` | the first paragraph                      |
| `date`        | the date in the filename                 |
| `slug`        | the filename without the date            |
| `tags`        | none                                     |
| `image`       | none; used as the link preview image     |
| `draft`       | `false`                                  |

A post with `draft: true` is shown in the local preview and left out of the published site.

Put images next to the posts, for example in `posts/images/`, and reference them with a path
relative to the markdown file: `![Alt text](images/chart.png)`. A link to another post's `.md` file
becomes a link to its page.

## Preview

```bash
npm install
npm run dev     # http://localhost:4000/, drafts included, rebuilds when a file changes
npm run build   # writes the published site to dist/
```

Set `PORT` to serve on another port.

## Weekly capacity report

`npm run report` writes one issue of the miner capacity report. It asks a Lotus mainnet node
(`LOTUS_API`, default `http://192.168.50.123:1234/rpc/v1`) what every miner has registered at the
current head, which takes about eight minutes, and writes these files:

- `data/capacity/YYYY-MM-DD.json`: the snapshot, with the figures for every miner
- `posts/images/capacity/YYYY-MM-DD-*.svg`: the charts
- `posts/YYYY-MM-DD-miner-capacity-YYYY-wNN.md`: the post, compared with the previous snapshot

The post is written as a draft unless `--publish` is given. `--no-fetch` rewrites the latest issue
from its stored snapshot, and `--date YYYY-MM-DD` rewrites an older one, without asking the node.
If the node is unreachable or out of sync, the command fails and writes nothing.

A week gets one issue: a second run in the same ISO week is refused unless `--force` is given,
which replaces the week's issue. Do not edit a generated post by hand; the next render overwrites
it. Wording lives in the template in `reports/capacity.mjs`.

`scripts/publish.sh` wraps the report for unattended use: it pulls, writes the issue with
`--publish`, commits and pushes. `deploy/README.md` describes how to run it weekly on the node host.

## Operator analysis

`node reports/operators.mjs` groups the miners of the latest capacity snapshot by owner address and
by the other links the chain records between them (shared keys, peer IDs, announced addresses), and
reads the GLIF lending contracts that own some of them. It writes `data/operators/YYYY-MM-DD.json`
and two charts to `posts/images/operators/`. The post that uses them,
`posts/2026-12-08-who-runs-filecoins-miners.md`, is written by hand. Peer IDs and network addresses
are compared only and never written out.

## How it works

`build.mjs` scans `posts/`, renders each file with markdown-it, highlights code with Shiki, and
writes the index, one page per post, one page per tag and an Atom feed (`feed.xml`) to `dist/`. The
page templates are in `src/templates.mjs` and the styles in `src/style.css`.

`.github/workflows/pages.yml` runs the build with `BASE_PATH=/blog/` and deploys `dist/`. In the
repository settings, Pages must have its source set to "GitHub Actions".
