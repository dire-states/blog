// Compares two language versions of one issue. The sentences differ, the figures must not: both
// posts need the same headings in the same order, tables of the same shape with the same figures
// in every cell, and the same figures overall. Returns the differences found, as text.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

// Dates are written differently per language; turn them into one form before comparing.
const dates = (text) =>
  text
    .replace(new RegExp(`(\\d{1,2}) (${MONTHS.join('|')})(?: (\\d{4}))?`, 'g'), (_, d, m, y) => `<${y ?? ''}-${MONTHS.indexOf(m) + 1}-${Number(d)}>`)
    .replace(/(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/g, (_, y, m, d) => `<${y ?? ''}-${Number(m)}-${Number(d)}>`)

// Numbers with their sign and unit, and dates.
const figures = (text) => dates(text).match(/<\d*-\d+-\d+>|[+−]?\d+(?:,\d{3})*(?:\.\d+)?(?: ?(?:[PTEG]iB|%))?/g) ?? []

const body = (post) => post.replace(/^---\n[\s\S]*?\n---\n/, '')
const frontMatter = (post, key) => post.match(/^---\n([\s\S]*?)\n---\n/)[1].split('\n').filter((line) => line.startsWith(`${key}:`)).join()

function tables(text) {
  const out = []
  let current
  for (const line of text.split('\n')) {
    if (!line.startsWith('|')) current = undefined
    else if (/^\|[ :|-]+\|$/.test(line)) continue
    else {
      if (!current) out.push((current = []))
      current.push(line.slice(1, -1).split('|').map((cell) => cell.trim()))
    }
  }
  return out
}

export function compare(a, b) {
  const problems = []
  const same = (what, x, y) => {
    if (JSON.stringify(x) !== JSON.stringify(y)) problems.push(`${what}: ${JSON.stringify(x)} against ${JSON.stringify(y)}`)
  }

  same('draft flag', frontMatter(a, 'draft'), frontMatter(b, 'draft'))
  const [textA, textB] = [body(a), body(b)]
  const headings = (text) => text.split('\n').filter((line) => /^#+ /.test(line)).map((line) => line.match(/^#+/)[0])
  same('headings', headings(textA), headings(textB))

  const [tablesA, tablesB] = [tables(textA), tables(textB)]
  same('number of tables', tablesA.length, tablesB.length)
  for (const [i, tableA] of tablesA.entries()) {
    const tableB = tablesB[i] ?? []
    same(`table ${i + 1}, number of rows`, tableA.length, tableB.length)
    for (const [r, rowA] of tableA.entries()) {
      const rowB = tableB[r] ?? []
      same(`table ${i + 1}, row ${r + 1}`, rowA.map(figures), rowB.map(figures))
    }
  }

  // Every figure anywhere in the text, however the sentences order them.
  const counts = (text) => {
    const tally = new Map()
    for (const figure of figures(text)) tally.set(figure, (tally.get(figure) ?? 0) + 1)
    return tally
  }
  const [countA, countB] = [counts(textA), counts(textB)]
  for (const figure of new Set([...countA.keys(), ...countB.keys()])) {
    if (countA.get(figure) !== countB.get(figure)) {
      problems.push(`figure ${figure}: ${countA.get(figure) ?? 0} times against ${countB.get(figure) ?? 0}`)
    }
  }
  return problems
}
