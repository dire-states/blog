// Weekly miner capacity report: snapshots what every mainnet miner has registered, and writes the
// issue's posts and charts from the snapshot, one post per language in reports/capacity/.
//
//   node reports/capacity.mjs                    snapshot the node's current head, write the issue
//   node reports/capacity.mjs --no-fetch         rewrite the latest issue from its stored snapshot
//   node reports/capacity.mjs --date 2026-12-07  rewrite that issue from its stored snapshot
//   node reports/capacity.mjs --publish          write the post without `draft: true`
//   node reports/capacity.mjs --force            replace the issue this week already has
//
// LOTUS_API is the node's JSON-RPC address. Nothing is written unless the node is in sync, and
// unless the posts of all languages carry the same figures. A week gets one issue: a second
// snapshot in the same ISO week is refused without --force.

import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { API, PiB, barChart, int, pool, rpc, sum } from './lib.mjs'
import { compare } from './capacity/check.mjs'
import { CHARTS, GENESIS, capacity, epochDate, isoWeek } from './capacity/common.mjs'
import * as en from './capacity/en.mjs'
import * as zh from './capacity/zh.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const DATA = path.join(ROOT, 'data', 'capacity')
const POSTS = path.join(ROOT, 'posts')

// English first: it is the original that the other languages are checked against.
const LANGUAGES = [en, zh]

const QUALITY_FLAG = 0x2 // sector flag for 10x quality without data (FIP-0118)
const SECTOR_CHUNK = 50000 // sectors per StateMinerSectors call
const MAX_HEAD_AGE = 300 // seconds behind the clock before the node counts as out of sync

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)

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

// --- Charts -----------------------------------------------------------------------------------

// Each chart takes its text from a language module's `chart`; `lang` marks the text's language
// in the SVG, where the browser needs it to pick fonts.
const langAttr = (text) => (text.lang ? ` lang="${text.lang}"` : '')

// Cumulative share of capacity over miners ranked largest first. The colours are defined inside
// the SVG for both schemes, because an SVG shown as an image does not see the page's styles.
function concentrationChart(f, text) {
  const { description, title, axis, marker: markerLabel } = text.concentration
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
  <text class="label" x="${at(px + 10)}" y="${at(py + 22)}">${markerLabel(rank, share)}</text>`
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${description}"${langAttr(text)}>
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
  <text x="${box.left}" y="16">${title}</text>
${yTicks
  .map(
    (t) => `  <line class="grid" x1="${box.left}" x2="${W - box.right}" y1="${at(y(t))}" y2="${at(y(t))}"/>
  <text x="${box.left - 8}" y="${at(y(t) + 5)}" text-anchor="end">${t * 100}%</text>`,
  )
  .join('\n')}
${xTicks.map((t) => `  <text x="${at(x(t))}" y="${H - box.bottom + 22}" text-anchor="middle">${t}</text>`).join('\n')}
  <text x="${at(box.left + plotW / 2)}" y="${H - 6}" text-anchor="middle">${axis}</text>
  <path class="line" d="${line}"/>${marker(f.half, '50%')}${marker(f.ninety, '90%')}
</svg>
`
}

// Number of miners in each band of "share of sectors holding data".
const fillChart = (fill, text) =>
  barChart(
    fill.bins.map((b, i) => ({ label: text.fill.bands[i], value: b.miners, text: int(b.miners) })),
    { ...text.fill, lang: text.lang },
  )

// Raw capacity expiring on each remaining day of the week.
const expiryChart = (leave, text) =>
  barChart(
    leave.expiring.map((d) => ({ label: text.expiry.shortDay(d.date), value: d.capacity, text: (d.capacity / PiB).toFixed(1) })),
    { ...text.expiry, lang: text.lang },
  )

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
}

const prevDate = (await snapshotDates()).filter((d) => d < date).at(-1)
const prevSnapshot = prevDate ? await loadSnapshot(prevDate) : undefined
const prev = prevDate ? { date: prevDate, snapshot: prevSnapshot, f: figures(prevSnapshot) } : undefined

const f = { ...figures(snapshot), date }
const { year, week } = isoWeek(date)

// Everything is rendered and checked before anything is written, the snapshot included: a run
// that fails leaves no half-written issue behind.
const files = new Map()
const posts = LANGUAGES.map((language) => {
  const chartFile = (name) => `${date}-${name}${language.suffix}.svg`
  const charts = { concentration: chartFile('concentration'), data: chartFile('data'), expiring: chartFile('expiring') }
  files.set(`${CHARTS}/${charts.concentration}`, concentrationChart(f, language.chart))
  if (f.fill) files.set(`${CHARTS}/${charts.data}`, fillChart(f.fill, language.chart))
  if (f.leave) files.set(`${CHARTS}/${charts.expiring}`, expiryChart(f.leave, language.chart))
  const postFile = `${date}-miner-capacity-${year}-w${String(week).padStart(2, '0')}${language.suffix}.md`
  const text = language.post({ f, snapshot, prev, charts, publish: flag('--publish') })
  files.set(postFile, text)
  return { postFile, text }
})
for (const { postFile, text } of posts.slice(1)) {
  const problems = compare(posts[0].text, text)
  if (problems.length) {
    console.error(`posts/${postFile} does not carry the same figures as posts/${posts[0].postFile}; nothing was written:`)
    for (const problem of problems) console.error(`  ${problem}`)
    process.exit(1)
  }
}

if (!option('--date') && !flag('--no-fetch')) {
  await mkdir(DATA, { recursive: true })
  await writeFile(path.join(DATA, `${date}.json`), `${JSON.stringify(snapshot, null, 1)}\n`)
  console.log(`wrote data/capacity/${date}.json`)
}
await mkdir(path.join(POSTS, CHARTS), { recursive: true })
for (const [file, content] of files) await writeFile(path.join(POSTS, file), content)
console.log(`wrote ${posts.map((p) => `posts/${p.postFile}`).join(' and ')}${prev ? `, compared with ${prevDate}` : ', first issue'}`)
