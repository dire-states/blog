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

## How it works

`build.mjs` scans `posts/`, renders each file with markdown-it, highlights code with Shiki, and
writes the index, one page per post, one page per tag and an Atom feed (`feed.xml`) to `dist/`. The
page templates are in `src/templates.mjs` and the styles in `src/style.css`.

`.github/workflows/pages.yml` runs the build with `BASE_PATH=/blog/` and deploys `dist/`. In the
repository settings, Pages must have its source set to "GitHub Actions".
