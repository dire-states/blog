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

## Chinese edition

The blog has a Simplified Chinese edition at `/blog/zh/`. A post's Chinese version is a file next
to it with `.zh.md` in place of `.md`:

```
posts/2026-12-09-who-runs-filecoins-miners.md      English, the original
posts/2026-12-09-who-runs-filecoins-miners.zh.md   Chinese, at /blog/zh/who-runs-filecoins-miners/
```

The Chinese file has its own `title`, `description` and text, and can be a draft by itself. Date,
slug, tags and image are those of the English file. A post without a Chinese file is still listed
on the Chinese index, marked "English", and links to the English page.

- A link to another post's `.md` file leads to that post in the language of the linking post.
- A chart or image with text in it can have a Chinese copy, by convention `NAME.zh.svg`, which the
  Chinese post references.
- The interface text of both editions and the Chinese names of tags are in `src/i18n.mjs`.
- The terms used are listed in `docs/zh-glossary.md`.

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
- the same post and charts in Chinese, as `…-wNN.zh.md` and `…-*.zh.svg`

The post is written as a draft unless `--publish` is given. `--no-fetch` rewrites the latest issue
from its stored snapshot, and `--date YYYY-MM-DD` rewrites an older one, without asking the node.
If the node is unreachable or out of sync, the command fails and writes nothing.

A week gets one issue: a second run in the same ISO week is refused unless `--force` is given,
which replaces the week's issue. Do not edit a generated post by hand; the next render overwrites
it.

Wording lives in one template per language, `reports/capacity/en.mjs` and `zh.mjs`; the figures
are computed once in `reports/capacity.mjs`. A change to one template usually needs the same change
in the other. Before anything is written, `reports/capacity/check.mjs` compares the two posts: the
same headings, the same tables and the same figures. If they differ, the command fails and writes
nothing. The check compares figures, not the meaning of the sentences around them.

`scripts/publish.sh` wraps the report for unattended use: it pulls, writes the issue with
`--publish`, commits and pushes. `deploy/README.md` describes how to run it weekly on the node host.

## Operator analysis

`node reports/operators.mjs` groups the miners of the latest capacity snapshot by owner address and
by the other links the chain records between them (shared keys, peer IDs, announced addresses), and
reads the GLIF lending contracts that own some of them. It writes `data/operators/YYYY-MM-DD.json`
and two charts, each in English and Chinese, to `posts/images/operators/`. The post that uses them,
`posts/2026-12-09-who-runs-filecoins-miners.md`, and its Chinese version are written by hand. Peer IDs and network addresses
are compared only and never written out.

## How it works

`build.mjs` scans `posts/`, renders each file with markdown-it, highlights code with Shiki, and
writes the index, one page per post, one page per tag and an Atom feed (`feed.xml`) to `dist/`,
and the same again under `dist/zh/` for the Chinese edition. The page templates are in
`src/templates.mjs`, the text of each language in `src/i18n.mjs` and the styles in `src/style.css`.

`.github/workflows/pages.yml` runs the build with `BASE_PATH=/blog/` and deploys `dist/`. In the
repository settings, Pages must have its source set to "GitHub Actions".
