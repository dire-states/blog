// HTML and Atom templates. Every function takes `site`, one edition of the blog:
// { title, description, base, root, origin, home, lang, t, others }.
// `root` is the path the blog is served under and `base` the path of this edition (both end with a
// slash; they are the same for English), `origin` the scheme and host, `t` the edition's strings
// from i18n.mjs and `others` the other editions as [{ lang, t, base }].

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect x='1' y='1' width='6' height='6' fill='%232563eb'/%3E%3Crect x='9' y='1' width='6' height='6' fill='%2393c5fd'/%3E%3Crect x='1' y='9' width='6' height='6' fill='%2360a5fa'/%3E%3Crect x='9' y='9' width='6' height='6' fill='%23d03b3b'/%3E%3C/svg%3E"

const longDate = (site, iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(site.t.dateLocale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

// `alternates` says where the same page is in the other editions, as { lang: path }. An edition
// without an entry does not have the page; the language switch then leads to its index.
function layout(site, { title, description, path, type = 'website', image, alternates = {}, body }) {
  const url = site.origin + site.base + path
  const fullTitle = title ? `${title} · ${site.title}` : site.title
  const translated = site.others.filter((o) => o.lang in alternates)
  const hreflang = translated.length
    ? [{ t: site.t, href: url }, ...translated.map((o) => ({ t: o.t, href: site.origin + o.base + alternates[o.lang] }))]
        .map(({ t, href }) => `  <link rel="alternate" hreflang="${t.htmlLang}" href="${esc(href)}">\n`)
        .join('')
    : ''
  const switches = site.others
    .map((o) => `<a lang="${o.t.htmlLang}" href="${o.base}${alternates[o.lang] ?? ''}">${esc(o.t.name)}</a>`)
    .join('')
  return `<!doctype html>
<html lang="${site.t.htmlLang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(fullTitle)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${esc(url)}">
${hreflang}  <meta property="og:type" content="${type}">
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
  <link rel="stylesheet" href="${site.root}style.css">
</head>
<body>
  <main>
    <header class="site">
      <span><a href="${site.home}">dire-states</a> <span class="sep">/</span> <a href="${site.base}">${esc(site.t.blog)}</a></span>
      <nav>${switches}<a href="${site.base}feed.xml">${esc(site.t.feed)}</a></nav>
    </header>
${body}
    <footer>
      ${site.t.corrections ? `<p>${site.t.corrections}</p>\n      ` : ''}<a href="https://github.com/dire-states">github.com/dire-states</a>
    </footer>
  </main>
</body>
</html>
`
}

const tagName = (site, tag) => site.t.tags[tag.slug] ?? tag.name

const tagLinks = (site, tags) =>
  tags.map((t) => `<a href="${site.base}tags/${t.slug}/">${esc(tagName(site, t))}</a>`).join(', ')

// A post of another edition, listed here because this edition has no version of it.
const foreign = (site, post) => post.lang !== site.lang

function meta(site, post) {
  const parts = [`<time datetime="${post.date}">${longDate(site, post.date)}</time>`]
  if (post.tags.length) parts.push(tagLinks(site, post.tags))
  if (foreign(site, post)) parts.push(`<span class="draft">${esc(post.t.name)}</span>`)
  if (post.draft) parts.push(`<span class="draft">${esc(site.t.draft)}</span>`)
  return `<p class="meta">${parts.join(' <span class="sep">·</span> ')}</p>`
}

function entries(site, posts) {
  if (!posts.length) return `    <p class="empty">${esc(site.t.empty)}</p>`
  return posts
    .map((post) => {
      const lang = foreign(site, post) ? ` lang="${post.t.htmlLang}"` : ''
      return `    <article class="entry">
      <h2${lang}><a href="${post.url}">${esc(post.title)}</a></h2>
      ${meta(site, post)}
      ${post.description ? `<p${lang}>${esc(post.description)}</p>` : ''}
    </article>`
    })
    .join('\n')
}

// The same path in every other edition, for pages that all editions have.
const everywhere = (site, path) => Object.fromEntries(site.others.map((o) => [o.lang, path]))

export function indexPage(site, posts) {
  return layout(site, {
    description: site.description,
    path: '',
    alternates: everywhere(site, ''),
    body: `    <h1 class="page-title">${esc(site.t.heading)}</h1>
    <p class="tagline">${esc(site.description)}</p>
${entries(site, posts)}`,
  })
}

export function tagPage(site, tag, posts) {
  const name = tagName(site, tag)
  return layout(site, {
    title: site.t.taggedTitle(name),
    description: site.t.taggedDescription(name, site.title),
    path: `tags/${tag.slug}/`,
    alternates: everywhere(site, `tags/${tag.slug}/`),
    body: `    <h1 class="page-title">${esc(site.t.tagged(name))}</h1>
    <p class="tagline"><a href="${site.base}">${esc(site.t.allPosts)}</a></p>
${entries(site, posts)}`,
  })
}

// `newer` and `older` are the neighbouring posts by date, or undefined at either end.
export function postPage(site, post, { newer, older }) {
  const link = (p, label, cls) =>
    p
      ? `<a class="${cls}" href="${p.url}"><span class="label">${esc(label)}</span>${esc(p.title)}</a>`
      : '<span></span>'
  return layout(site, {
    title: post.title,
    description: post.description,
    path: `${post.slug}/`,
    type: 'article',
    image: post.image,
    alternates: Object.fromEntries(post.versions.map((lang) => [lang, `${post.slug}/`])),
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
      ${link(newer, site.t.newer, 'newer')}
      ${link(older, site.t.older, 'older')}
    </nav>`
    : ''
}`,
  })
}

export function notFoundPage(site) {
  return layout(site, {
    title: site.t.notFound,
    description: `${site.t.notFound}.`,
    path: '404.html',
    body: `    <h1 class="page-title">${esc(site.t.notFound)}</h1>
    <p class="tagline"><a href="${site.base}">${esc(site.t.allPosts)}</a></p>`,
  })
}

// Atom feed with full post content. Root-relative links in the content are made absolute, because
// feed readers do not resolve them against the blog.
export function feed(site, posts) {
  const root = site.origin + site.base
  const stamp = (iso) => `${iso}T00:00:00Z`
  const updated = posts.length ? stamp(posts[0].date) : new Date().toISOString()
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${site.t.htmlLang}">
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
${post.tags.map((t) => `    <category term="${esc(tagName(site, t))}"/>`).join('\n')}
    <content type="html">${esc(html)}</content>
  </entry>`
  })
  .join('\n')}
</feed>
`
}
