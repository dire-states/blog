// The blog's languages. English is the original and is served at the blog's root; every other
// language is an edition under its own path, made of the posts that have a `NAME.<lang>.md` file.

export const LANGS = {
  en: {
    path: '',
    htmlLang: 'en',
    dateLocale: 'en-GB',
    name: 'English',
    title: 'dire-states blog',
    description: 'Notes from dire-states: tools and open data for the Filecoin network.',
    blog: 'blog',
    heading: 'Blog',
    feed: 'Feed',
    allPosts: 'All posts',
    newer: 'Newer',
    older: 'Older',
    draft: 'Draft',
    empty: 'No posts yet.',
    tagged: (tag) => `Posts tagged “${tag}”`,
    taggedTitle: (tag) => `Posts tagged ${tag}`,
    taggedDescription: (tag, title) => `Posts tagged ${tag} on the ${title}.`,
    notFound: 'Page not found',
    tags: {},
  },
  zh: {
    path: 'zh/',
    htmlLang: 'zh-Hans',
    dateLocale: 'zh-CN',
    name: '中文',
    title: 'dire-states 博客',
    description: 'dire-states 的笔记：Filecoin 网络的工具与开放数据。',
    blog: '博客',
    heading: '博客',
    feed: '订阅',
    allPosts: '全部文章',
    newer: '较新',
    older: '较早',
    draft: '草稿',
    empty: '暂无文章。',
    tagged: (tag) => `标签“${tag}”下的文章`,
    taggedTitle: (tag) => `标签“${tag}”下的文章`,
    taggedDescription: (tag, title) => `${title}中标签为“${tag}”的文章。`,
    notFound: '页面不存在',
    // Shown in the footer: nobody reviews the translations before they are published.
    corrections: '中文版为译文，如有错误，欢迎在 <a href="https://github.com/dire-states/blog/issues">GitHub</a> 指正。',
    // Display names of tags, by tag slug. A tag without an entry is shown as written.
    tags: { operators: '运营方', capacity: '容量' },
  },
}

// Languages a post can be translated into: `posts/NAME.zh.md` is the Chinese version of `NAME.md`.
export const TRANSLATIONS = Object.keys(LANGS).filter((lang) => lang !== 'en')
