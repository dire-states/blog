// HTML and Atom templates. Every function takes `site`: { title, description, base, origin, home }.
// `base` is the path the blog is served under (ends with a slash), `origin` the scheme and host.

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect x='1' y='1' width='6' height='6' fill='%232563eb'/%3E%3Crect x='9' y='1' width='6' height='6' fill='%2393c5fd'/%3E%3Crect x='1' y='9' width='6' height='6' fill='%2360a5fa'/%3E%3Crect x='9' y='9' width='6' height='6' fill='%23d03b3b'/%3E%3C/svg%3E"

const longDate = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

function layout(site, { title, description, path, type = 'website', image, body }) {
  const url = site.origin + site.base + path
  const fullTitle = title ? `${title} · ${site.title}` : site.title
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(fullTitle)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${esc(url)}">
  <meta property="og:type" content="${type}">
  <meta property="og:site_name" content="${esc(site.title)}">
  <meta property="og:url" content="${esc(url)}">
  <meta property="og:title" content="${esc(title || site.title)}">
  <meta property="og:description" content="${esc(description)}">
${
  image
    ? `  <meta property="og:image" content="${esc(image)}">\n  <meta name="twitter:card" content="summary_large_image">`
    : `  <meta name="twitter:card" content="summary">`
}
  <link rel="alternate" type="application/atom+xml" title="${esc(site.title)}" href="${site.base}feed.xml">
  <link rel="icon" href="${FAVICON}">
  <link rel="stylesheet" href="${site.base}style.css">
</head>
<body>
  <main>
    <header class="site">
      <span><a href="${site.home}">dire-states</a> <span class="sep">/</span> <a href="${site.base}">blog</a></span>
      <a href="${site.base}feed.xml">Feed</a>
    </header>
${body}
    <footer>
      <a href="https://github.com/dire-states">github.com/dire-states</a>
    </footer>
  </main>
</body>
</html>
`
}

const tagLinks = (site, tags) =>
  tags.map((t) => `<a href="${site.base}tags/${t.slug}/">${esc(t.name)}</a>`).join(', ')

function meta(site, post) {
  const parts = [`<time datetime="${post.date}">${longDate(post.date)}</time>`]
  if (post.tags.length) parts.push(tagLinks(site, post.tags))
  if (post.draft) parts.push('<span class="draft">Draft</span>')
  return `<p class="meta">${parts.join(' <span class="sep">·</span> ')}</p>`
}

function entries(site, posts) {
  if (!posts.length) return '    <p class="empty">No posts yet.</p>'
  return posts
    .map(
      (post) => `    <article class="entry">
      <h2><a href="${site.base}${post.slug}/">${esc(post.title)}</a></h2>
      ${meta(site, post)}
      ${post.description ? `<p>${esc(post.description)}</p>` : ''}
    </article>`,
    )
    .join('\n')
}

export function indexPage(site, posts) {
  return layout(site, {
    description: site.description,
    path: '',
    body: `    <h1 class="page-title">Blog</h1>
    <p class="tagline">${esc(site.description)}</p>
${entries(site, posts)}`,
  })
}

export function tagPage(site, tag, posts) {
  return layout(site, {
    title: `Posts tagged ${tag.name}`,
    description: `Posts tagged ${tag.name} on the ${site.title}.`,
    path: `tags/${tag.slug}/`,
    body: `    <h1 class="page-title">Posts tagged “${esc(tag.name)}”</h1>
    <p class="tagline"><a href="${site.base}">All posts</a></p>
${entries(site, posts)}`,
  })
}

// `newer` and `older` are the neighbouring posts by date, or undefined at either end.
export function postPage(site, post, { newer, older }) {
  const link = (p, label, cls) =>
    p
      ? `<a class="${cls}" href="${site.base}${p.slug}/"><span class="label">${label}</span>${esc(p.title)}</a>`
      : '<span></span>'
  return layout(site, {
    title: post.title,
    description: post.description,
    path: `${post.slug}/`,
    type: 'article',
    image: post.image,
    body: `    <article>
      <header class="post-head">
        <h1>${esc(post.title)}</h1>
        ${meta(site, post)}
      </header>
      <div class="prose">
${post.html}
      </div>
    </article>
${
  newer || older
    ? `    <nav class="pager">
      ${link(newer, 'Newer', 'newer')}
      ${link(older, 'Older', 'older')}
    </nav>`
    : ''
}`,
  })
}

export function notFoundPage(site) {
  return layout(site, {
    title: 'Page not found',
    description: 'Page not found.',
    path: '404.html',
    body: `    <h1 class="page-title">Page not found</h1>
    <p class="tagline"><a href="${site.base}">All posts</a></p>`,
  })
}

// Atom feed with full post content. Root-relative links in the content are made absolute, because
// feed readers do not resolve them against the blog.
export function feed(site, posts) {
  const root = site.origin + site.base
  const stamp = (iso) => `${iso}T00:00:00Z`
  const updated = posts.length ? stamp(posts[0].date) : new Date().toISOString()
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${esc(site.title)}</title>
  <subtitle>${esc(site.description)}</subtitle>
  <id>${esc(root)}</id>
  <link href="${esc(root)}"/>
  <link rel="self" href="${esc(root)}feed.xml"/>
  <updated>${updated}</updated>
  <author><name>dire-states</name></author>
${posts
  .map((post) => {
    const url = `${root}${post.slug}/`
    const html = post.html.replace(/(href|src)="\//g, `$1="${site.origin}/`)
    return `  <entry>
    <title>${esc(post.title)}</title>
    <id>${esc(url)}</id>
    <link href="${esc(url)}"/>
    <published>${stamp(post.date)}</published>
    <updated>${stamp(post.date)}</updated>
    <summary>${esc(post.description)}</summary>
${post.tags.map((t) => `    <category term="${esc(t.name)}"/>`).join('\n')}
    <content type="html">${esc(html)}</content>
  </entry>`
  })
  .join('\n')}
</feed>
`
}
