// The capacity report in English. Every language module exports the same names: `suffix` (of the
// files it writes), `chart` (the text in the charts) and `post`, which takes
// { f, snapshot, prev, charts, publish }: the issue's figures and snapshot, the previous issue as
// { date, snapshot, f } or undefined, the chart file names as { concentration, data, expiring },
// and whether the post is written without `draft: true`.

import { eib, int, longDate, percent, pib, plural, signed, size, sum, table } from '../lib.mjs'
import { CHARTS, DATA_URL, capacity, epochDate, isoWeek, sizeName } from './common.mjs'

export const suffix = ''

const shortDay = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })

// Bands of "share of a miner's sectors that holds data", in the order of the figures' bins.
const bands = ['None', 'Up to 25%', '25–50%', '50–75%', '75–99%', 'All']

export const chart = {
  concentration: {
    description: 'Cumulative share of registered capacity by miner rank',
    title: 'Cumulative share of registered raw capacity',
    axis: 'Miners, largest first',
    marker: (rank, share) => `${int(rank)} miners hold ${share}`,
  },
  fill: {
    bands,
    title: 'Number of miners',
    axis: "Share of the miner's sectors that holds data",
    description: 'Number of miners by share of their sectors holding data',
  },
  expiry: {
    shortDay,
    title: 'Raw capacity expiring, PiB',
    axis: 'Day of expiration (UTC)',
    description: 'Raw capacity expiring on each day of the week',
  },
}

function changeSection(f, prev) {
  const p = prev.f
  const days = Math.round((Date.parse(f.date) - Date.parse(prev.date)) / 86400000)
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
    `## Change since ${longDate(prev.date)}`,
    '',
    `Registered raw capacity ${verb}${amount} in the ${plural(days, 'day')} since the previous count.`,
    '',
    table(
      ['', longDate(prev.date), longDate(f.date), 'Change'],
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

![Number of miners by the share of their sectors that holds data: ${d.bins.map((b, i) => `${bands[i].toLowerCase()}, ${int(b.miners)}`).join('; ')}](${CHARTS}/${chartFile})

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

export function post({ f, snapshot, prev, charts, publish }) {
  const { year, week } = isoWeek(f.date)
  const noPower = f.count - f.withPower
  const top = f.miners.slice(0, 10)

  return `---
title: Filecoin miner capacity, week ${week} ${year}
description: ${int(f.count)} miners hold ${(f.sectors / 1e6).toFixed(1)} million live sectors and ${eib(f.capacity)} of raw capacity on Filecoin mainnet${f.fill ? `; ${percent(f.fill.openCapacity / f.capacity, 0)} of it is empty` : ''}.
date: ${f.date}
tags: [capacity]
${publish ? '' : 'draft: true\n'}---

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

![Cumulative share of registered raw capacity by miner, largest first: ${int(f.half)} miners hold 50% and ${int(f.ninety)} hold 90%](${CHARTS}/${charts.concentration})

${table(
  ['Miner', 'Sector size', 'Live sectors', 'Registered raw capacity', 'Share'],
  ['l', 'l', 'r', 'r', 'r'],
  top.map((m) => [m.id, sizeName(m.sectorSize), int(m.live), pib(capacity(m)), percent(capacity(m) / f.capacity)]),
)}

${f.fill ? fillSection(f, charts.data) : ''}
${f.leave ? leaveSection(f, snapshot, charts.expiring) : ''}
${newMinersSection(f, prev)}
${prev ? changeSection(f, prev) : ''}
---

Source: a Lotus node, all figures read at tipset height ${int(snapshot.height)} (${snapshot.time.replace('T', ' ').replace(/(:\d\d)?\.\d+Z$/, ' UTC')}). A miner is a miner ID; one operator can run several. The figures for every miner are in the [snapshot file](${DATA_URL}/${f.date}.json).
`
}
