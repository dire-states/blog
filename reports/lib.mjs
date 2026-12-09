// Shared by the reports: the node's JSON-RPC, number formatting, markdown tables and the bar chart.

export const API = process.env.LOTUS_API ?? 'http://192.168.50.123:1234/rpc/v1'

let rpcId = 0
export async function rpc(method, params) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: `Filecoin.${method}`, params }),
      })
      const json = await res.json()
      if (json.error) throw new Error(`${method}: ${json.error.message}`)
      return json.result
    } catch (err) {
      if (attempt >= 3) throw err
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)))
    }
  }
}

// Runs fn over items with at most `limit` calls in flight; results keep the order of items.
export async function pool(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: limit }, worker))
  return out
}

export const PiB = 2 ** 50
export const EiB = 2 ** 60

export const int = (n) => Math.round(n).toLocaleString('en-US')
export const pib = (bytes) => `${(bytes / PiB).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} PiB`
// For single miners, which can be far below a pebibyte.
export const size = (bytes) => (bytes === 0 ? '0' : bytes < PiB / 10 ? `${(bytes / 2 ** 40).toFixed(1)} TiB` : pib(bytes))
export const eib = (bytes) => `${(bytes / EiB).toFixed(2)} EiB`
// Only an exact 100% is shown as 100%; anything just short of it stays below (99.9%, not 100.0%).
export const percent = (ratio, digits = 1) => {
  const below = 100 - 10 ** -digits
  return `${(ratio < 1 ? Math.min(ratio * 100, below) : ratio * 100).toFixed(digits)}%`
}
export const plural = (n, word) => `${int(n)} ${word}${n === 1 ? '' : 's'}`
export const signed = (n, format = int) => (n === 0 ? '0' : `${n > 0 ? '+' : '−'}${format(Math.abs(n))}`)

export const sum = (list, f) => list.reduce((total, x) => total + f(x), 0)

export const longDate = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

export const table = (head, align, rows) =>
  [`| ${head.join(' | ')} |`, `| ${align.map((a) => (a === 'r' ? '---:' : '---')).join(' | ')} |`]
    .concat(rows.map((r) => `| ${r.join(' | ')} |`))
    .join('\n')

// A bar per bin: { label, value, text }, where text is the value as written above the bar. `lang`
// is the language of the chart's text when it is not English.
export function barChart(bins, { title, axis, description, lang }) {
  const W = 720
  const H = 340
  const box = { left: 20, right: 20, top: 56, bottom: 62 }
  const plotH = H - box.top - box.bottom
  const slot = (W - box.left - box.right) / bins.length
  const barW = Math.min(64, slot - 24)
  const max = Math.max(...bins.map((b) => b.value)) || 1
  const base = H - box.bottom

  const bars = bins
    .map((bin, i) => {
      const cx = box.left + slot * (i + 0.5)
      const h = Math.max(bin.value ? 2 : 0, (bin.value / max) * plotH)
      const r = Math.min(4, h)
      const left = cx - barW / 2
      // Rounded at the data end only; the baseline end stays square.
      const bar = `M${left},${base}V${(base - h + r).toFixed(1)}q0,${-r} ${r},${-r}H${left + barW - r}q${r},0 ${r},${r}V${base}Z`
      return `  <path class="bar" d="${bar}"/>
  <text class="label" x="${cx}" y="${(base - h - 8).toFixed(1)}" text-anchor="middle">${bin.text}</text>
  <text x="${cx}" y="${base + 24}" text-anchor="middle">${bin.label}</text>`
    })
    .join('\n')

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${description}"${lang ? ` lang="${lang}"` : ''}>
  <style>
    text { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; font-size: 16px; fill: #6b7280; }
    .label { fill: #1c1f24; font-weight: 600; }
    .axis { stroke: #d9dce1; stroke-width: 1; }
    .bar { fill: #2563eb; }
    @media (prefers-color-scheme: dark) {
      text { fill: #9aa1ab; }
      .label { fill: #e6e8eb; }
      .axis { stroke: #2e333a; }
      .bar { fill: #60a5fa; }
    }
  </style>
  <text x="${box.left}" y="16">${title}</text>
${bars}
  <line class="axis" x1="${box.left}" x2="${W - box.right}" y1="${base}" y2="${base}"/>
  <text x="${W / 2}" y="${H - 8}" text-anchor="middle">${axis}</text>
</svg>
`
}

