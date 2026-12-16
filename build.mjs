// Builds the blog: scans posts/ for markdown files and writes a static site to dist/.
//
//   node build.mjs            build for publishing (drafts left out)
//   node build.mjs --drafts   include posts marked `draft: true`
//   node build.mjs --serve    also serve dist/ and rebuild when posts/ or src/ change
//
// BASE_PATH is the path the blog is served under (default /), SITE_URL the scheme and host.

import { watch } from 'node:fs'
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import matter from 'gray-matter'
import MarkdownIt from 'markdown-it'
import anchor from 'markdown-it-anchor'
import footnote from 'markdown-it-footnote'
import { bundledLanguages, createHighlighter } from 'shiki'
import { LANGS, TRANSLATIONS } from './src/i18n.mjs'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const POSTS = path.join(ROOT, 'posts')
const SRC = path.join(ROOT, 'src')
const DIST = path.join(ROOT, 'dist')

const BASE = `/${process.env.BASE_PATH ?? ''}/`.replace(/\/+/g, '/')
const ORIGIN = (process.env.SITE_URL ?? 'https://dire-states.github.io').replace(/\/+$/, '')
const DRAFTS = process.argv.includes('--drafts')
const SERVE = process.argv.includes('--serve')
const PORT = Number(process.env.PORT ?? 4000)

const slugify = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

const isoDate = (d) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10)

// Paths of all files under posts/, relative to it, with forward slashes.
async function listFiles() {
  const entries = await readdir(POSTS, { recursive: true, withFileTypes: true })
  return entries
    .filter((e) => e.isFile())
    .map((e) => path.relative(POSTS, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .sort()
}

// Front matter and filename give the post's metadata; the body is rendered later, once every
// post's slug is known, so that links between posts can be resolved. `NAME.zh.md` is the Chinese
// version of `NAME.md`, its original.
async function readPost(source) {
  const { data, content } = matter(await readFile(path.join(POSTS, source), 'utf8'))
  const lang = TRANSLATIONS.find((l) => source.endsWith(`.${l}.md`)) ?? 'en'
  const original = lang === 'en' ? source : `${source.slice(0, -`.${lang}.md`.length)}.md`
  const name = path.posix.basename(original, '.md')
  const [, fileDate, rest] = name.match(/^(\d{4}-\d{2}-\d{2})-?(.*)$/) ?? [null, null, name]

  const date = data.date ? isoDate(data.date) : fileDate
  if (!date || Number.isNaN(Date.parse(date))) {
    throw new Error(`posts/${source}: no date. Name the file YYYY-MM-DD-slug.md or set "date:" in the front matter.`)
  }

  // A leading "# Heading" is the title, and is not repeated in the body.
  const h1 = content.match(/^\s*#[ \t]+(.+?)[ \t]*#*[ \t]*(\r?\n|$)/)
  const body = h1 ? content.slice(h1[0].length) : content

  const tags = (Array.isArray(data.tags) ? data.tags : String(data.tags ?? '').split(','))
    .map((t) => String(t).trim())
    .filter(Boolean)
    .map((name) => ({ name, slug: slugify(name) }))

  return {
    source,
    original,
    lang,
    t: LANGS[lang],
    dir: path.posix.dirname(source),
    slug: slugify(data.slug ?? (rest || name)),
    title: String(data.title ?? h1?.[1] ?? (rest || name)),
    description: data.description ? String(data.description) : '',
    image: data.image ? String(data.image) : undefined,
    date,
    tags,
    draft: Boolean(data.draft),
    body,
  }
}

// `versions` maps the source path of an original to its published versions, as { lang: post }.
async function createMarkdown(posts, versions) {
  // Load only the highlighting grammars the posts use.
  const langs = new Set()
  for (const post of posts) {
    for (const [, lang] of post.body.matchAll(/^\s*(?:```+|~~~+)[ \t]*([\w+#-]+)/gm)) {
      if (lang in bundledLanguages) langs.add(lang)
    }
  }
  const themes = { light: 'github-light', dark: 'github-dark' }
  const highlighter = await createHighlighter({ themes: Object.values(themes), langs: [...langs] })

  const md = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: true,
    highlight: (code, lang) => highlighter.codeToHtml(code, { lang: langs.has(lang) ? lang : 'text', themes }),
  })
  md.use(anchor, { permalink: anchor.permalink.headerLink() })
  md.use(footnote)

  md.renderer.rules.table_open = () => '<div class="table-wrap"><table>\n'
  md.renderer.rules.table_close = () => '</table></div>\n'

  // Relative links and images are written relative to the markdown file. Point them at the
  // published location: another post's page, or the file copied from posts/. A link to a post
  // leads to its version in the language of the linking post, or to the original if it has none.
  const bySource = new Map(posts.map((p) => [p.source, p]))
  const rebase = (url, { dir, lang }) => {
    if (/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(url)) return url
    const [, file, suffix] = url.match(/^([^?#]*)(.*)$/)
    const target = path.posix.normalize(path.posix.join(dir, decodeURI(file)))
    const of = versions.get(bySource.get(target)?.original)
    const post = of?.[lang] ?? of?.en
    return (post ? post.url : BASE + encodeURI(target)) + suffix
  }
  md.core.ruler.push('rebase_urls', (state) => {
    for (const block of state.tokens) {
      for (const token of block.children ?? []) {
        const attr = token.type === 'image' ? 'src' : token.type === 'link_open' ? 'href' : null
        if (attr) token.attrSet(attr, rebase(token.attrGet(attr), state.env))
      }
    }
  })

  // Miner and other actor IDs (f01234) link to the actor in filthy. All posts are about mainnet.
  // Code, existing links and headings (which are links themselves) are left alone.
  md.core.ruler.push('actor_links', (state) => {
    state.tokens.forEach((block, i) => {
      if (block.type !== 'inline' || state.tokens[i - 1]?.type === 'heading_open') return
      const out = []
      let inLink = 0
      for (const token of block.children ?? []) {
        if (token.type === 'link_open') inLink++
        if (token.type === 'link_close') inLink--
        if (token.type !== 'text' || inLink > 0 || !ACTOR_ID.test(token.content)) {
          out.push(token)
          continue
        }
        let last = 0
        for (const m of token.content.matchAll(ACTOR_IDS)) {
          if (m.index > last) out.push(textToken(state, token.content.slice(last, m.index)))
          const open = new state.Token('link_open', 'a', 1)
          open.attrSet('href', `${FILTHY}${m[0]}`)
          open.attrSet('title', `${m[0]} in filthy`)
          out.push(open, textToken(state, m[0]), new state.Token('link_close', 'a', -1))
          last = m.index + m[0].length
        }
        if (last < token.content.length) out.push(textToken(state, token.content.slice(last)))
      }
      block.children = out
    })
  })

  return md
}

const FILTHY = 'https://dire-states.github.io/filthy/#ep=glif-main&actor='
const ACTOR_ID = /\bf0\d+\b/
const ACTOR_IDS = /\bf0\d+\b/g

function textToken(state, content) {
  const t = new state.Token('text', '', 0)
  t.content = content
  return t
}

// Text of the first paragraph, used when a post has no description.
function firstParagraph(tokens) {
  const i = tokens.findIndex((t) => t.type === 'paragraph_open' && t.level === 0)
  if (i < 0) return ''
  const text = tokens[i + 1].children
    .map((t) => (t.type === 'softbreak' ? ' ' : t.type === 'text' || t.type === 'code_inline' ? t.content : ''))
    .join('')
    .trim()
  return text.length > 200 ? `${text.slice(0, 200).replace(/\s+\S*$/, '')}…` : text
}

async function build() {
  const started = performance.now()
  // Re-imported on every build so that template edits show up while serving.
  const t = await import(`./src/templates.mjs?${Date.now()}`)

  const files = await listFiles()
  let posts = await Promise.all(files.filter((f) => f.endsWith('.md')).map(readPost))

  // A translation has its own title, description and text; the rest is the original's.
  const originals = new Map(posts.filter((p) => p.lang === 'en').map((p) => [p.source, p]))
  for (const post of posts.filter((p) => p.lang !== 'en')) {
    const original = originals.get(post.original)
    if (!original) throw new Error(`posts/${post.source}: there is no posts/${post.original} that it translates.`)
    const { date, slug, tags, image } = original
    Object.assign(post, { date, slug, tags, image, draft: post.draft || original.draft })
  }

  const skipped = posts.filter((p) => p.draft && !DRAFTS && p.lang === 'en').length
  if (!DRAFTS) posts = posts.filter((p) => !p.draft)
  posts.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug))

  const seen = new Map()
  const versions = new Map()
  for (const post of posts) {
    post.url = `${BASE}${post.t.path}${post.slug}/`
    if (seen.has(post.url)) {
      throw new Error(`posts/${post.source} and posts/${seen.get(post.url)} would both be published at ${post.url}`)
    }
    seen.set(post.url, post.source)
    versions.set(post.original, { ...versions.get(post.original), [post.lang]: post })
  }
  // The other languages a post exists in.
  for (const post of posts) {
    post.versions = Object.keys(versions.get(post.original)).filter((lang) => lang !== post.lang)
  }

  const md = await createMarkdown(posts, versions)
  for (const post of posts) {
    const env = { dir: post.dir, lang: post.lang }
    const tokens = md.parse(post.body, env)
    post.html = md.renderer.render(tokens, md.options, env)
    post.description ||= firstParagraph(tokens)
    if (post.image) post.image = new URL(post.image, ORIGIN + BASE + post.dir + '/').href
  }

  const out = async (file, content) => {
    await mkdir(path.dirname(path.join(DIST, file)), { recursive: true })
    await writeFile(path.join(DIST, file), content)
  }

  await rm(DIST, { recursive: true, force: true })
  // Images and other files next to the posts keep their path; generated pages are written after
  // them, so a page wins if the two ever collide.
  for (const file of files.filter((f) => !f.endsWith('.md'))) {
    await mkdir(path.dirname(path.join(DIST, file)), { recursive: true })
    await cp(path.join(POSTS, file), path.join(DIST, file))
  }
  await out('.nojekyll', '')
  await out('style.css', await readFile(path.join(SRC, 'style.css')))

  // One edition per language, each under its own path.
  const editions = Object.entries(LANGS).map(([lang, strings]) => ({
    title: strings.title,
    description: strings.description,
    base: BASE + strings.path,
    root: BASE,
    origin: ORIGIN,
    home: `${ORIGIN}/`,
    lang,
    t: strings,
  }))
  for (const site of editions) {
    site.others = editions.filter((e) => e !== site).map(({ lang, t: strings, base }) => ({ lang, t: strings, base }))
    const dir = site.t.path
    const own = posts.filter((p) => p.lang === site.lang)
    // The index and tag pages list every post; one without a version in this language is listed
    // as the original and links to it.
    const listed = posts.filter((p) => p.lang === 'en').map((p) => versions.get(p.original)[site.lang] ?? p)

    const tags = new Map()
    for (const post of listed) {
      for (const tag of post.tags) {
        if (!tags.has(tag.slug)) tags.set(tag.slug, { tag, posts: [] })
        tags.get(tag.slug).posts.push(post)
      }
    }

    await out(`${dir}index.html`, t.indexPage(site, listed))
    // The host serves only the 404 page at the blog's root.
    if (site.lang === 'en') await out('404.html', t.notFoundPage(site))
    await out(`${dir}feed.xml`, t.feed(site, own))
    for (const [i, post] of own.entries()) {
      await out(`${dir}${post.slug}/index.html`, t.postPage(site, post, { newer: own[i - 1], older: own[i + 1] }))
    }
    for (const [slug, { tag, posts: tagged }] of tags) {
      await out(`${dir}tags/${slug}/index.html`, t.tagPage(site, tag, tagged))
    }
  }

  const count = posts.filter((p) => p.lang === 'en').length
  const translated = posts.length - count
  const ms = Math.round(performance.now() - started)
  console.log(
    `built ${count} post${count === 1 ? '' : 's'}` +
      (translated ? ` and ${translated} translation${translated === 1 ? '' : 's'}` : '') +
      (skipped ? ` (${skipped} draft${skipped === 1 ? '' : 's'} skipped)` : '') +
      ` in ${ms} ms`,
  )
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
}

function serve() {
  createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const pathname = decodeURIComponent(url.pathname)
    const redirect = (to) => res.writeHead(302, { location: to }).end()
    if (!pathname.startsWith(BASE)) return redirect(BASE)

    let file = path.join(DIST, pathname.slice(BASE.length))
    if (file !== DIST && !file.startsWith(DIST + path.sep)) return res.writeHead(403).end()
    if (pathname.endsWith('/')) file = path.join(file, 'index.html')
    try {
      const body = await readFile(file)
      res.writeHead(200, {
        'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      })
      res.end(body)
    } catch (err) {
      if (err.code === 'EISDIR') return redirect(`${url.pathname}/${url.search}`)
      const body = await readFile(path.join(DIST, '404.html')).catch(() => 'Not found')
      res.writeHead(404, { 'content-type': TYPES['.html'] }).end(body)
    }
  }).listen(PORT, () => console.log(`serving http://localhost:${PORT}${BASE}`))

  // One rebuild per burst of file events; a failed build keeps the server running.
  let timer
  let running = Promise.resolve()
  const rebuild = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      running = running.then(() => build().catch((err) => console.error(err.message)))
    }, 100)
  }
  for (const dir of [POSTS, SRC]) watch(dir, { recursive: true }, rebuild)
}

await mkdir(POSTS, { recursive: true })
if (SERVE) {
  await build().catch((err) => console.error(err.message))
  serve()
} else {
  await build()
}
