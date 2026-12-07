// Weekly miner capacity report: snapshots what every mainnet miner has registered, and writes the
// issue's post and chart from the snapshot.
//
//   node reports/capacity.mjs                    snapshot the node's current head, write the issue
//   node reports/capacity.mjs --no-fetch         rewrite the latest issue from its stored snapshot
//   node reports/capacity.mjs --date 2026-12-07  rewrite that issue from its stored snapshot
//   node reports/capacity.mjs --publish          write the post without `draft: true`
//   node reports/capacity.mjs --force            replace the issue this week already has
//
// LOTUS_API is the node's JSON-RPC address. Nothing is written unless the node is in sync. A week
// gets one issue: a second snapshot in the same ISO week is refused without --force.

import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const DATA = path.join(ROOT, 'data', 'capacity')
const POSTS = path.join(ROOT, 'posts')
const CHARTS = 'images/capacity'

const API = process.env.LOTUS_API ?? 'http://192.168.50.123:1234/rpc/v1'
const DATA_URL = 'https://github.com/dire-states/blog/blob/main/data/capacity'
const GENESIS = 1598306400 // mainnet; epochs are 30 s apart
const QUALITY_FLAG = 0x2 // sector flag for 10x quality without data (FIP-0118)
const SECTOR_CHUNK = 50000 // sectors per StateMinerSectors call
const MAX_HEAD_AGE = 300 // seconds behind the clock before the node counts as out of sync

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)

const epochDate = (epoch) => new Date((GENESIS + epoch * 30) * 1000).toISOString().slice(0, 10)

// The ISO week (Monday to Sunday, UTC) that a date falls in: its days and its last epoch.
function weekOf(date) {
  const day = new Date(`${date}T00:00:00Z`)
  const monday = day.getTime() - ((day.getUTCDay() + 6) % 7) * 86400000
  return {
    days: Array.from({ length: 7 }, (_, i) => new Date(monday + i * 86400000).toISOString().slice(0, 10)),
    endEpoch: Math.floor((monday / 1000 + 7 * 86400 - GENESIS) / 30) - 1,
  }
}

// --- Snapshot ---------------------------------------------------------------------------------

let rpcId = 0
async function rpc(method, params) {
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
async function pool(items, limit, fn) {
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

// What a miner's live sectors hold, and which of them expire by the end of the week. A sector holds
// data when it has deal weight; the bytes of data are the weight (bytes times epochs) over the
// epochs it is counted for.
async function sectorFill(miner, tipset, height, endEpoch) {
  // Runs of live sector numbers, from the partitions. Lotus writes a bitfield as run lengths that
  // alternate unset and set, starting with unset.
  const runs = []
  const deadlines = await pool([...Array(48).keys()], 8, (d) => rpc('StateMinerPartitions', [miner.id, d, tipset]))
  // A deadline without partitions comes back as null.
  for (const partition of deadlines.flatMap((partitions) => partitions ?? [])) {
    let number = 0
    partition.LiveSectors.forEach((length, i) => {
      if (i % 2) runs.push([number, length])
      number += length
    })
  }
  runs.sort((x, y) => x[0] - y[0])

  // The sector table is read through a filter of live sectors, a chunk at a time: it also lists
  // terminated sectors, and a large miner's table does not fit one response.
  const chunks = []
  let filter = []
  let end = 0
  let room = SECTOR_CHUNK
  for (let [start, length] of runs) {
    while (length > 0) {
      const take = Math.min(length, room)
      // A run that continues the previous one extends it; an unset run of zero is not allowed.
      if (filter.length && start === end) filter[filter.length - 1] += take
      else filter.push(start - end, take)
      end = start + take
      start += take
      length -= take
      room -= take
      if (room === 0) {
        chunks.push(filter)
        filter = []
        end = 0
        room = SECTOR_CHUNK
      }
    }
  }
  if (filter.length) chunks.push(filter)

  const fill = {
    withData: 0,
    dataBytes: 0,
    snapped: 0,
    empty: 0,
    emptyUpgraded: 0,
    lastExpiration: 0,
    expiring: 0,
    expiringWithData: 0,
    expiringByDay: {},
  }
  const sectors = (await pool(chunks, 2, (chunk) => rpc('StateMinerSectors', [miner.id, chunk, tipset]))).flat()
  for (const s of sectors) {
    const weight = Number(s.DealWeight) + Number(s.VerifiedDealWeight)
    if (weight > 0) {
      fill.withData++
      fill.dataBytes += Math.min(miner.sectorSize, weight / Math.max(1, s.Expiration - s.PowerBaseEpoch))
      if (s.SectorKeyCID) fill.snapped++
    } else {
      fill.empty++
      if (s.Flags & QUALITY_FLAG) fill.emptyUpgraded++
    }
    fill.lastExpiration = Math.max(fill.lastExpiration, s.Expiration)
    if (s.Expiration <= endEpoch) {
      fill.expiring++
      if (weight > 0) fill.expiringWithData++
      // A sector past its expiration that the chain has not removed yet counts for the snapshot's day.
      const day = (fill.expiringByDay[epochDate(Math.max(s.Expiration, height))] ??= { sectors: 0, withData: 0 })
      day.sectors++
      if (weight > 0) day.withData++
    }
  }
  fill.dataBytes = Math.round(fill.dataBytes)
  return fill
}

async function fetchSnapshot() {
  const network = await rpc('StateNetworkName', [])
  if (network !== 'mainnet') throw new Error(`${API} is on ${network}, not mainnet`)

  const head = await rpc('ChainHead', [])
  const age = Date.now() / 1000 - head.Blocks[0].Timestamp
  if (age > MAX_HEAD_AGE) {
    throw new Error(`node is not in sync: head ${head.Height} is ${Math.round(age / 60)} minutes old`)
  }
  // Every query below is pinned to this tipset, so the figures belong to one height.
  const tipset = head.Cids

  const ids = await rpc('StateListMiners', [tipset])
  console.log(`height ${head.Height}: counting the sectors of ${ids.length} miner actors`)
  const counts = await pool(ids, 96, (id) => rpc('StateMinerSectorCount', [id, tipset]))
  const live = ids.map((id, i) => ({ id, ...counts[i] })).filter((m) => m.Live > 0)

  let networkPower
  const miners = await pool(live, 32, async (m) => {
    const [info, power] = await Promise.all([
      rpc('StateMinerInfo', [m.id, tipset]),
      rpc('StateMinerPower', [m.id, tipset]),
    ])
    networkPower = power.TotalPower
    return {
      id: m.id,
      owner: info.Owner,
      sectorSize: info.SectorSize,
      live: m.Live,
      active: m.Active,
      faulty: m.Faulty,
      rawPower: power.MinerPower.RawBytePower,
      qaPower: power.MinerPower.QualityAdjPower,
    }
  })
  miners.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))

  console.log(`reading the sectors of ${miners.length} miners`)
  // Few at a time: the sector table of a large miner is hundreds of megabytes of JSON.
  const date = epochDate(head.Height)
  const week = weekOf(date)
  await pool(miners, 3, async (m) => Object.assign(m, await sectorFill(m, tipset, head.Height, week.endEpoch)))

  // Capacity expiring on each remaining day of the week, over all miners.
  const expiring = week.days
    .filter((day) => day >= date)
    .map((day) => ({ date: day, sectors: 0, capacity: 0, dataCapacity: 0 }))
  for (const m of miners) {
    for (const day of expiring) {
      const count = m.expiringByDay[day.date]
      if (!count) continue
      day.sectors += count.sectors
      day.capacity += count.sectors * m.sectorSize
      day.dataCapacity += count.withData * m.sectorSize
    }
    delete m.expiringByDay
  }
  const unmatched = miners.filter((m) => m.withData + m.empty !== m.live)
  if (unmatched.length) {
    console.warn(`sector records do not add up to the live count for: ${unmatched.map((m) => m.id).join(', ')}`)
  }

  return {
    network,
    height: head.Height,
    time: new Date(head.Blocks[0].Timestamp * 1000).toISOString(),
    genesisTimestamp: GENESIS,
    minerActors: ids.length,
    // IDs are handed out in order, so a higher ID in a later snapshot is a miner created since.
    newestMiner: ids.reduce((max, id) => Math.max(max, Number(id.slice(1))), 0),
    // Bytes, as decimal strings: they do not fit a JSON number.
    power: { raw: networkPower.RawBytePower, qa: networkPower.QualityAdjPower },
    week: { from: week.days[0], to: week.days[6], endEpoch: week.endEpoch, expiring },
    miners,
  }
}

const snapshotDates = async () =>
  (await readdir(DATA).catch(() => []))
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .map((f) => f.slice(0, 10))
    .sort()

const loadSnapshot = async (date) => JSON.parse(await readFile(path.join(DATA, `${date}.json`), 'utf8'))

// --- Figures ----------------------------------------------------------------------------------

const PiB = 2 ** 50
const EiB = 2 ** 60

const int = (n) => Math.round(n).toLocaleString('en-US')
const pib = (bytes) => `${(bytes / PiB).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} PiB`
// For single miners, which can be far below a pebibyte.
const size = (bytes) => (bytes === 0 ? '0' : bytes < PiB / 10 ? `${(bytes / 2 ** 40).toFixed(1)} TiB` : pib(bytes))
const eib = (bytes) => `${(bytes / EiB).toFixed(2)} EiB`
// Only an exact 100% is shown as 100%; anything just short of it stays below (99.9%, not 100.0%).
const percent = (ratio, digits = 1) => {
  const below = 100 - 10 ** -digits
  return `${(ratio < 1 ? Math.min(ratio * 100, below) : ratio * 100).toFixed(digits)}%`
}
const plural = (n, word) => `${int(n)} ${word}${n === 1 ? '' : 's'}`
const signed = (n, format = int) => (n === 0 ? '0' : `${n > 0 ? '+' : '−'}${format(Math.abs(n))}`)

// Registered raw capacity: every live sector at the miner's sector size, faulty ones included.
const capacity = (m) => m.live * m.sectorSize
const sum = (list, f) => list.reduce((total, x) => total + f(x), 0)

// Sectors holding data against empty ones. Undefined for snapshots taken before this was recorded.
function fillFigures(miners) {
  if (miners.some((m) => m.withData === undefined)) return undefined
  const open = (m) => m.empty * m.sectorSize
  const byOpen = miners.filter((m) => m.empty > 0).sort((a, b) => open(b) - open(a) || a.id.localeCompare(b.id))
  const openCapacity = sum(miners, open)
  let running = 0
  const cumulative = byOpen.map((m) => (running += open(m)) / openCapacity)

  // Miners by the share of their sectors that holds data.
  const bins = [
    { label: 'None', test: (r) => r === 0 },
    { label: 'Up to 25%', test: (r) => r > 0 && r <= 0.25 },
    { label: '25–50%', test: (r) => r > 0.25 && r <= 0.5 },
    { label: '50–75%', test: (r) => r > 0.5 && r <= 0.75 },
    { label: '75–99%', test: (r) => r > 0.75 && r < 1 },
    { label: 'All', test: (r) => r === 1 },
  ].map((bin) => ({ label: bin.label, miners: miners.filter((m) => bin.test(m.withData / (m.withData + m.empty))).length }))

  return {
    open,
    byOpen,
    bins,
    dataSectors: sum(miners, (m) => m.withData),
    dataCapacity: sum(miners, (m) => m.withData * m.sectorSize),
    dataBytes: sum(miners, (m) => m.dataBytes),
    snapped: sum(miners, (m) => m.snapped),
    emptySectors: sum(miners, (m) => m.empty),
    emptyUpgraded: sum(miners, (m) => m.emptyUpgraded),
    openCapacity,
    full: miners.filter((m) => m.empty === 0).length,
    allEmpty: miners.filter((m) => m.withData === 0).length,
    half: cumulative.findIndex((c) => c >= 0.5) + 1,
    ninety: cumulative.findIndex((c) => c >= 0.9) + 1,
  }
}

// Sectors that expire by the end of the snapshot's week, and the miners left with none after it.
// Undefined for snapshots taken before this was recorded.
function leaveFigures(snapshot, miners) {
  if (!snapshot.week) return undefined
  const expiringCapacity = (m) => m.expiring * m.sectorSize
  const losing = miners.filter((m) => m.expiring > 0).sort((a, b) => expiringCapacity(b) - expiringCapacity(a) || a.id.localeCompare(b.id))
  const leaving = losing.filter((m) => m.lastExpiration <= snapshot.week.endEpoch)
  return {
    ...snapshot.week,
    expiringCapacity,
    losing,
    leaving,
    leavingSectors: sum(leaving, (m) => m.live),
    leavingCapacity: sum(leaving, capacity),
    leavingDataCapacity: sum(leaving, (m) => m.withData * m.sectorSize),
    sectors: sum(losing, (m) => m.expiring),
    capacity: sum(losing, expiringCapacity),
    dataCapacity: sum(losing, (m) => m.expiringWithData * m.sectorSize),
  }
}

function figures(snapshot) {
  const miners = [...snapshot.miners].sort((a, b) => capacity(b) - capacity(a) || a.id.localeCompare(b.id))
  const total = sum(miners, capacity)

  // Number of miners, largest first, that it takes to reach a share of the capacity.
  const cumulative = []
  let running = 0
  for (const m of miners) cumulative.push((running += capacity(m)) / total)
  const minersFor = (share) => cumulative.findIndex((c) => c >= share) + 1

  const sizes = [...new Set(miners.map((m) => m.sectorSize))]
    .sort((a, b) => a - b)
    .map((size) => {
      const group = miners.filter((m) => m.sectorSize === size)
      return { size, miners: group.length, sectors: sum(group, (m) => m.live), capacity: sum(group, capacity) }
    })

  return {
    fill: fillFigures(miners),
    leave: leaveFigures(snapshot, miners),
    miners,
    cumulative,
    sizes,
    count: miners.length,
    withPower: miners.filter((m) => m.rawPower !== '0').length,
    owners: new Set(miners.map((m) => m.owner)).size,
    sectors: sum(miners, (m) => m.live),
    faulty: sum(miners, (m) => m.faulty),
    capacity: total,
    rawPower: Number(snapshot.power.raw),
    qaPower: Number(snapshot.power.qa),
    half: minersFor(0.5),
    ninety: minersFor(0.9),
    median: capacity(miners[Math.floor(miners.length / 2)]),
    large: miners.filter((m) => capacity(m) >= 10 * PiB).length,
    small: miners.filter((m) => capacity(m) < PiB).length,
  }
}

// --- Chart ------------------------------------------------------------------------------------

// Cumulative share of capacity over miners ranked largest first. The colours are defined inside
// the SVG for both schemes, because an SVG shown as an image does not see the page's styles.
function concentrationChart(f) {
  const W = 720
  const H = 380
  const box = { left: 58, right: 20, top: 32, bottom: 54 }
  const plotW = W - box.left - box.right
  const plotH = H - box.top - box.bottom
  const x = (rank) => box.left + (rank / f.count) * plotW
  const y = (share) => box.top + (1 - share) * plotH
  const at = (n) => n.toFixed(1)

  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => f.count / s <= 6)
  const xTicks = []
  for (let t = 0; t <= f.count; t += step) xTicks.push(t)
  const yTicks = [0, 0.25, 0.5, 0.75, 1]

  const line = [`M${at(x(0))},${at(y(0))}`, ...f.cumulative.map((c, i) => `L${at(x(i + 1))},${at(y(c))}`)].join('')

  const marker = (rank, share, label) => {
    const px = x(rank)
    const py = y(f.cumulative[rank - 1])
    return `
  <path class="guide" d="M${at(px)},${at(y(0))}V${at(py)}H${at(box.left)}"/>
  <circle class="dot" cx="${at(px)}" cy="${at(py)}" r="5"/>
  <text class="label" x="${at(px + 10)}" y="${at(py + 22)}">${int(rank)} miners hold ${share}</text>`
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Cumulative share of registered capacity by miner rank">
  <style>
    text { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; font-size: 16px; fill: #6b7280; }
    .label { fill: #1c1f24; font-weight: 600; }
    .grid { stroke: #d9dce1; stroke-width: 1; }
    .guide { stroke: #6b7280; stroke-width: 1; stroke-dasharray: 3 3; fill: none; }
    .line { stroke: #2563eb; stroke-width: 2; fill: none; stroke-linejoin: round; }
    .dot { fill: #2563eb; stroke: #ffffff; stroke-width: 2; }
    @media (prefers-color-scheme: dark) {
      text { fill: #9aa1ab; }
      .label { fill: #e6e8eb; }
      .grid { stroke: #2e333a; }
      .guide { stroke: #9aa1ab; }
      .line { stroke: #60a5fa; }
      .dot { fill: #60a5fa; stroke: #14161a; }
    }
  </style>
  <text x="${box.left}" y="16">Cumulative share of registered raw capacity</text>
${yTicks
  .map(
    (t) => `  <line class="grid" x1="${box.left}" x2="${W - box.right}" y1="${at(y(t))}" y2="${at(y(t))}"/>
  <text x="${box.left - 8}" y="${at(y(t) + 5)}" text-anchor="end">${t * 100}%</text>`,
  )
  .join('\n')}
${xTicks.map((t) => `  <text x="${at(x(t))}" y="${H - box.bottom + 22}" text-anchor="middle">${t}</text>`).join('\n')}
  <text x="${at(box.left + plotW / 2)}" y="${H - 6}" text-anchor="middle">Miners, largest first</text>
  <path class="line" d="${line}"/>${marker(f.half, '50%')}${marker(f.ninety, '90%')}
</svg>
`
}

// A bar per bin: { label, value, text }, where text is the value as written above the bar.
function barChart(bins, { title, axis, description }) {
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

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${description}">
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

// Number of miners in each band of "share of sectors holding data".
const fillChart = (fill) =>
  barChart(
    fill.bins.map((b) => ({ label: b.label, value: b.miners, text: int(b.miners) })),
    {
      title: 'Number of miners',
      axis: "Share of the miner's sectors that holds data",
      description: 'Number of miners by share of their sectors holding data',
    },
  )

const shortDay = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })

// Raw capacity expiring on each remaining day of the week.
const expiryChart = (leave) =>
  barChart(
    leave.expiring.map((d) => ({ label: shortDay(d.date), value: d.capacity, text: (d.capacity / PiB).toFixed(1) })),
    {
      title: 'Raw capacity expiring, PiB',
      axis: 'Day of expiration (UTC)',
      description: 'Raw capacity expiring on each day of the week',
    },
  )

// --- Post -------------------------------------------------------------------------------------

function isoWeek(date) {
  const d = new Date(`${date}T00:00:00Z`)
  // The week belongs to the year of its Thursday.
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1)
  return { year: d.getUTCFullYear(), week: Math.ceil(((d - yearStart) / 86400000 + 1) / 7) }
}

const longDate = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

const table = (head, align, rows) =>
  [`| ${head.join(' | ')} |`, `| ${align.map((a) => (a === 'r' ? '---:' : '---')).join(' | ')} |`]
    .concat(rows.map((r) => `| ${r.join(' | ')} |`))
    .join('\n')

const sizeName = (bytes) => `${bytes / 2 ** 30} GiB`

function changeSection(f, prevDate, prevSnapshot) {
  const p = figures(prevSnapshot)
  const days = Math.round((Date.parse(f.date) - Date.parse(prevDate)) / 86400000)
  // A change in bytes is written with size(), so that a small one does not read as 0.0 PiB.
  const row = (name, before, now, format) => [name, format(before), format(now), signed(now - before, format === pib ? size : format)]
  const delta = f.capacity - p.capacity
  const verb = delta > 0 ? 'grew' : delta < 0 ? 'shrank' : 'did not change'
  const amount = delta === 0 ? '' : ` by ${size(Math.abs(delta))} (${percent(Math.abs(delta) / p.capacity, 2)})`

  const before = new Map(p.miners.map((m) => [m.id, m]))
  const now = new Set(f.miners.map((m) => m.id))
  const gone = p.miners.filter((m) => !now.has(m.id))
  const arrived = f.miners.filter((m) => !before.has(m.id))
  const list = (miners) => miners.map((m) => `${m.id} (${size(capacity(m))})`).join(', ')

  const lines = [
    `## Change since ${longDate(prevDate)}`,
    '',
    `Registered raw capacity ${verb}${amount} in the ${plural(days, 'day')} since the previous count.`,
    '',
    table(
      ['', longDate(prevDate), longDate(f.date), 'Change'],
      ['l', 'r', 'r', 'r'],
      [
        row('Miners with live sectors', p.count, f.count, int),
        row('Owner addresses', p.owners, f.owners, int),
        row('Live sectors', p.sectors, f.sectors, int),
        row('Registered raw capacity', p.capacity, f.capacity, pib),
        row('Raw byte power', p.rawPower, f.rawPower, pib),
        row('Quality-adjusted power', p.qaPower, f.qaPower, pib),
        ...(f.fill && p.fill
          ? [
              row('Sectors holding data', p.fill.dataSectors, f.fill.dataSectors, int),
              row('Open raw capacity', p.fill.openCapacity, f.fill.openCapacity, pib),
              row('Miners with no open capacity', p.fill.full, f.fill.full, int),
            ]
          : []),
      ],
    ),
    '',
  ]
  if (gone.length) {
    lines.push(`${plural(gone.length, 'miner')} no longer ${gone.length === 1 ? 'has' : 'have'} live sectors; the capacity is what each had at the previous count: ${list(gone)}.`, '')
  }
  if (arrived.length) {
    lines.push(`${plural(arrived.length, 'miner')} entered; they are listed under New miners above.`, '')
  }
  if (!gone.length && !arrived.length) lines.push('The set of miners with live sectors is the same as at the previous count.', '')
  return lines.join('\n')
}

function fillSection(f, chartFile) {
  const d = f.fill
  const mixed = f.count - d.full - d.allEmpty
  const top = d.byOpen.slice(0, 10)
  const upgraded = d.emptyUpgraded
    ? ` ${int(d.emptyUpgraded)} of the empty sectors (${percent(d.emptyUpgraded / d.emptySectors)}) carry the 10× quality flag of FIP-0118, so they earn full quality-adjusted power without data.`
    : ''

  return `## Data and open capacity

A sector holds data when it has deal weight on chain (\`DealWeight\` or \`VerifiedDealWeight\` above zero). A sector without deal weight is empty: capacity that is registered and proven, and still open to be filled.

${table(
  ['', 'Live sectors', 'Raw capacity', 'Share'],
  ['l', 'r', 'r', 'r'],
  [
    ['Holding data', int(d.dataSectors), pib(d.dataCapacity), percent(d.dataCapacity / f.capacity)],
    ['Empty (open capacity)', int(d.emptySectors), pib(d.openCapacity), percent(d.openCapacity / f.capacity)],
  ],
)}

The data in the sectors that hold any comes to ${pib(d.dataBytes)}, ${percent(d.dataBytes / d.dataCapacity)} of their capacity; this is deal weight divided by the time it is counted for. ${int(d.snapped)} of these sectors (${percent(d.snapped / d.dataSectors)}) were sealed empty and filled later by replica update.${upgraded}

### Miners with and without open capacity

**${plural(d.full, 'miner')}** ${d.full === 1 ? 'has' : 'have'} no open capacity: every live sector holds data. ${plural(d.allEmpty, 'miner')} ${d.allEmpty === 1 ? 'holds' : 'hold'} no data at all, and the other ${int(mixed)} have both kinds of sector.

![Number of miners by the share of their sectors that holds data: ${d.bins.map((b) => `${b.label.toLowerCase()}, ${int(b.miners)}`).join('; ')}](${CHARTS}/${chartFile})

The open capacity sits with few miners: ${int(d.half)} of them have half of it, and ${int(d.ninety)} have 90%.

${table(
  ['Miner', 'Open capacity', 'Of its capacity', 'Of all open capacity'],
  ['l', 'r', 'r', 'r'],
  top.map((m) => [m.id, size(d.open(m)), percent(m.empty / m.live), percent(d.open(m) / d.openCapacity)]),
)}
`
}

// Miners that have live sectors now and had none at the previous count.
function newMinersSection(f, prev) {
  const heading = '## New miners\n\n'
  if (!prev) {
    return `${heading}This is the first issue, so there is no earlier count to compare with. From the next issue on, this section lists the miners that have live sectors and had none the week before.\n`
  }

  const before = new Set(prev.snapshot.miners.map((m) => m.id))
  const entered = f.miners.filter((m) => !before.has(m.id))
  if (!entered.length) {
    return `${heading}No miner entered since ${longDate(prev.date)}: every miner with live sectors already had some at the previous count.\n`
  }

  // Without the previous snapshot's newest ID there is no telling a new miner ID from an old one.
  const newest = prev.snapshot.newestMiner
  const created = (m) => (Number(m.id.slice(1)) > newest ? 'Since the last count' : 'Earlier')
  const fresh = newest === undefined ? [] : entered.filter((m) => created(m) === 'Since the last count')
  const origin =
    newest === undefined
      ? ''
      : ` ${fresh.length === entered.length ? (entered.length === 1 ? 'Its miner ID was' : 'All of their miner IDs were') : `${int(fresh.length)} of the miner IDs ${fresh.length === 1 ? 'was' : 'were'}`} created since then; a miner ID created earlier is one that had no live sectors at the previous count and has started or resumed sealing.`

  return `${heading}**${plural(entered.length, 'miner')}** ${entered.length === 1 ? 'has' : 'have'} live sectors that had none on ${longDate(prev.date)}, with ${int(sum(entered, (m) => m.live))} sectors and ${size(sum(entered, capacity))} of raw capacity between them.${origin}

${table(
  ['Miner', 'Sector size', 'Live sectors', 'Raw capacity', ...(f.fill ? ['Holding data'] : []), ...(newest === undefined ? [] : ['Miner ID created'])],
  ['l', 'l', 'r', 'r', ...(f.fill ? ['r'] : []), ...(newest === undefined ? [] : ['l'])],
  entered.map((m) => [
    m.id,
    sizeName(m.sectorSize),
    int(m.live),
    size(capacity(m)),
    ...(f.fill ? [percent(m.withData / m.live)] : []),
    ...(newest === undefined ? [] : [created(m)]),
  ]),
)}
`
}

function leaveSection(f, snapshot, chartFile) {
  const l = f.leave
  const { week } = isoWeek(f.date)
  const expiryDate = (m) => longDate(epochDate(Math.max(m.lastExpiration, snapshot.height))).replace(/ \d{4}$/, '')

  const leaving = l.leaving.length
    ? `**${plural(l.leaving.length, 'miner')}** ${l.leaving.length === 1 ? 'has' : 'have'} no sector that lasts beyond the week. Unless they extend, they leave the network with ${int(l.leavingSectors)} sectors and ${size(l.leavingCapacity)} of raw capacity, ${percent(l.leavingDataCapacity / l.leavingCapacity)} of it holding data.

${table(
  ['Miner', 'Live sectors', 'Raw capacity', 'Holding data', 'Last expiration'],
  ['l', 'r', 'r', 'r', 'r'],
  l.leaving.map((m) => [m.id, int(m.live), size(capacity(m)), percent(m.withData / m.live), expiryDate(m)]),
)}`
    : 'No miner is due to lose all of its sectors this week: every miner has at least one sector that lasts beyond it.'

  return `## Leaving this week

Week ${week} runs to the end of Sunday ${longDate(l.to)}, UTC (epoch ${int(l.endEpoch)}). The figures here are the sectors whose expiration falls before then, as registered at the snapshot. A miner can still extend them, so this is what leaves if nobody acts.

${leaving}

### Capacity expiring this week

Across all miners, ${int(l.sectors)} sectors expire this week: ${size(l.capacity)}, or ${percent(l.capacity / f.capacity)} of the registered raw capacity. ${percent(l.dataCapacity / l.capacity)} of the expiring capacity holds data. ${plural(l.losing.length, 'miner')} ${l.losing.length === 1 ? 'has' : 'have'} at least one sector expiring.

![Raw capacity expiring per day: ${l.expiring.map((d) => `${shortDay(d.date)}, ${pib(d.capacity)}`).join('; ')}](${CHARTS}/${chartFile})

${table(
  ['Miner', 'Expiring', 'Of its capacity', 'Left after'],
  ['l', 'r', 'r', 'r'],
  l.losing.slice(0, 10).map((m) => [m.id, size(l.expiringCapacity(m)), percent(m.expiring / m.live), size(capacity(m) - l.expiringCapacity(m))]),
)}
`
}

function post(f, snapshot, chartFile, prev) {
  const { year, week } = isoWeek(f.date)
  const noPower = f.count - f.withPower
  const top = f.miners.slice(0, 10)

  return `---
title: Filecoin miner capacity, week ${week} ${year}
description: ${int(f.count)} miners hold ${(f.sectors / 1e6).toFixed(1)} million live sectors and ${eib(f.capacity)} of raw capacity on Filecoin mainnet${f.fill ? `; ${percent(f.fill.openCapacity / f.capacity, 0)} of it is empty` : ''}.
date: ${f.date}
tags: [capacity]
${flag('--publish') ? '' : 'draft: true\n'}---

A weekly count of the storage registered on Filecoin mainnet, taken at height ${int(snapshot.height)} on ${longDate(f.date)}.

## Miners and registered capacity

**${plural(f.count, 'miner')}** ${f.count === 1 ? 'has' : 'have'} at least one live sector.${
    noPower
      ? ` ${int(f.withPower)} of them have power; the other ${int(noPower)} ${noPower === 1 ? 'has' : 'have'} live sectors that are faulty or not yet proven.`
      : ' All of them have power.'
  } The ${int(f.count)} miner IDs belong to ${int(f.owners)} distinct owner addresses. Mainnet has ${int(snapshot.minerActors)} miner actors in total; the rest have no live sectors.

${table(
  ['Sector size', 'Miners', 'Live sectors', 'Registered raw capacity'],
  ['l', 'r', 'r', 'r'],
  [
    ...f.sizes.map((s) => [sizeName(s.size), int(s.miners), int(s.sectors), pib(s.capacity)]),
    ['**Total**', `**${int(f.count)}**`, `**${int(f.sectors)}**`, `**${pib(f.capacity)}**`],
  ],
)}

Registered raw capacity is the number of live sectors times the sector size: ${eib(f.capacity)}. Network raw byte power is ${eib(f.rawPower)}. The difference is sectors that earn no power because they are faulty (${int(f.faulty)}, or ${percent(f.faulty / f.sectors)} of live sectors) or not yet proven. Quality-adjusted power is ${eib(f.qaPower)}, ${(f.qaPower / f.rawPower).toFixed(1)} times raw.

## Concentration

The largest ${int(f.half)} miners hold half of the registered capacity, and the largest ${int(f.ninety)} hold 90%. The largest miner, ${top[0].id}, has ${pib(capacity(top[0]))}; the median miner has ${pib(f.median)}. ${plural(f.large, 'miner')} ${f.large === 1 ? 'has' : 'have'} 10 PiB or more, and ${int(f.small)} have less than 1 PiB.

![Cumulative share of registered raw capacity by miner, largest first: ${int(f.half)} miners hold 50% and ${int(f.ninety)} hold 90%](${CHARTS}/${chartFile})

${table(
  ['Miner', 'Sector size', 'Live sectors', 'Registered raw capacity', 'Share'],
  ['l', 'l', 'r', 'r', 'r'],
  top.map((m) => [m.id, sizeName(m.sectorSize), int(m.live), pib(capacity(m)), percent(capacity(m) / f.capacity)]),
)}

${f.fill ? fillSection(f, chartFile.replace('concentration', 'data')) : ''}
${f.leave ? leaveSection(f, snapshot, chartFile.replace('concentration', 'expiring')) : ''}
${newMinersSection(f, prev)}
${prev ? changeSection(f, prev.date, prev.snapshot) : ''}
---

Source: a Lotus node, all figures read at tipset height ${int(snapshot.height)} (${snapshot.time.replace('T', ' ').replace(/(:\d\d)?\.\d+Z$/, ' UTC')}). A miner is a miner ID; one operator can run several. The figures for every miner are in the [snapshot file](${DATA_URL}/${f.date}.json).
`
}

// --- Run --------------------------------------------------------------------------------------

let date = option('--date')
let snapshot
if (date || flag('--no-fetch')) {
  date ??= (await snapshotDates()).at(-1)
  if (!date) throw new Error('no stored snapshot to write an issue from')
  snapshot = await loadSnapshot(date)
} else {
  // Two issues in one week would be two posts at the same address.
  const sameWeek = (a, b) => isoWeek(a).year === isoWeek(b).year && isoWeek(a).week === isoWeek(b).week
  const today = new Date().toISOString().slice(0, 10)
  const existing = (await snapshotDates()).filter((d) => sameWeek(d, today))
  if (existing.length && !flag('--force')) {
    console.error(`week ${isoWeek(today).week} already has an issue, from ${existing[0]}; pass --force to replace it`)
    process.exit(1)
  }

  snapshot = await fetchSnapshot()
  date = snapshot.time.slice(0, 10)
  // With --force, an issue from another day of the week makes way for this one.
  for (const old of existing.filter((d) => d !== date)) {
    await rm(path.join(DATA, `${old}.json`))
    for (const [dir, prefix] of [[POSTS, `${old}-miner-capacity-`], [path.join(POSTS, CHARTS), `${old}-`]]) {
      for (const file of await readdir(dir)) {
        if (file.startsWith(prefix)) await rm(path.join(dir, file))
      }
    }
    console.log(`removed the issue of ${old}`)
  }
  await mkdir(DATA, { recursive: true })
  await writeFile(path.join(DATA, `${date}.json`), `${JSON.stringify(snapshot, null, 1)}\n`)
  console.log(`wrote data/capacity/${date}.json`)
}

const prevDate = (await snapshotDates()).filter((d) => d < date).at(-1)
const prev = prevDate ? { date: prevDate, snapshot: await loadSnapshot(prevDate) } : undefined

const f = { ...figures(snapshot), date }
const { year, week } = isoWeek(date)
const chartFile = `${date}-concentration.svg`
const postFile = `${date}-miner-capacity-${year}-w${String(week).padStart(2, '0')}.md`

await mkdir(path.join(POSTS, CHARTS), { recursive: true })
await writeFile(path.join(POSTS, CHARTS, chartFile), concentrationChart(f))
if (f.fill) await writeFile(path.join(POSTS, CHARTS, `${date}-data.svg`), fillChart(f.fill))
if (f.leave) await writeFile(path.join(POSTS, CHARTS, `${date}-expiring.svg`), expiryChart(f.leave))
await writeFile(path.join(POSTS, postFile), post(f, snapshot, chartFile, prev))
console.log(`wrote posts/${postFile}${prev ? `, compared with ${prevDate}` : ', first issue'}`)
