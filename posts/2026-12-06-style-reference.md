---
title: Style reference
description: A draft that shows every element the blog styles. Delete it or keep it as a draft.
tags: [meta]
draft: true
---

This post is a draft, so it appears with `npm run dev` and is left out of the published site. It
exists to show how each markdown element looks. Body text is set at 17px in a 40rem column, with
[links like this one](https://dire-states.github.io/), **bold**, *italic* and `inline code`.

## Headings

Second-level headings split a post into sections. Each heading is a link to itself, so a reader can
copy a link to a section.

### Third-level heading

Use these inside a section.

## Lists

- Sector snapshots are taken once a day.
- Each snapshot covers every miner on the network.
  - Nested items are indented.
- Old snapshots are kept.

1. Fetch the chain head.
2. Read each miner's sectors.
3. Write the snapshot.

## Quotes

> A sector is a unit of storage that a miner commits to the network for a fixed time.
> When it expires, the miner gets the pledge back.

## Code

Code blocks are highlighted when the site is built, and follow the light or dark colour scheme:

```js
// Epochs are 30 seconds apart, counted from genesis.
const date = (epoch) => new Date((genesisTimestamp + epoch * 30) * 1000)
```

```bash
npm run dev     # preview with drafts
npm run build   # write the site to dist/
```

A block without a language is shown as plain text:

```
f01234  1,204,551 sectors  expires 2027-03-14
```

## Tables

| Network  | Live sectors | Miners | Last expiration |
| -------- | -----------: | -----: | --------------- |
| mainnet  |  612,340,118 |  1,842 | 2030-06-01      |
| calibnet |    4,120,553 |    211 | 2028-01-17      |

The numbers above are made up for the example.

## Images

Images live next to the post and are referenced with a relative path:

![Four squares in three blues and one red](images/squares.svg)

## Footnotes

A footnote adds detail without interrupting the sentence.[^1]

[^1]: Footnotes are collected at the end of the post.

---

A horizontal rule separates an afterword from the post.
