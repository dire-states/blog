// The capacity report in Simplified Chinese. Same exports as en.mjs, and the same figures in every
// sentence and table: check.mjs compares the two posts before an issue is written. The terms are
// those of docs/zh-glossary.md.

import { eib, int, percent, pib, signed, size, sum, table } from '../lib.mjs'
import { CHARTS, DATA_URL, capacity, epochDate, isoWeek, sizeName } from './common.mjs'

export const suffix = '.zh'
export const lang = 'zh-Hans'

const day = (date, options) => new Date(`${date}T00:00:00Z`).toLocaleDateString('zh-CN', { ...options, timeZone: 'UTC' })
const longDate = (date) => day(date, { year: 'numeric', month: 'long', day: 'numeric' })
const monthDay = (date) => day(date, { month: 'long', day: 'numeric' })
const shortDay = (date) => day(date, { weekday: 'short', day: 'numeric' })

// Bands of "share of a miner's sectors that holds data", in the order of the figures' bins.
const bands = ['无', '不超过 25%', '25–50%', '50–75%', '75–99%', '全部']

export const chart = {
  lang,
  concentration: {
    description: '按矿工排名累计的登记容量占比',
    title: '登记原始容量的累计占比',
    axis: '矿工（从大到小）',
    marker: (rank, share) => `${int(rank)} 个矿工持有 ${share}`,
  },
  fill: {
    bands,
    title: '矿工数量',
    axis: '矿工存有数据的扇区占比',
    description: '按存有数据的扇区占比划分的矿工数量',
  },
  expiry: {
    shortDay,
    title: '到期的原始容量（PiB）',
    axis: '到期日（UTC）',
    description: '本周每天到期的原始容量',
  },
}

function changeSection(f, prev) {
  const p = prev.f
  const days = Math.round((Date.parse(f.date) - Date.parse(prev.date)) / 86400000)
  // A change in bytes is written with size(), so that a small one does not read as 0.0 PiB.
  const row = (name, before, now, format) => [name, format(before), format(now), signed(now - before, format === pib ? size : format)]
  const delta = f.capacity - p.capacity
  const verb = delta > 0 ? '增加了' : delta < 0 ? '减少了' : '没有变化'
  const amount = delta === 0 ? '' : ` ${size(Math.abs(delta))}（${percent(Math.abs(delta) / p.capacity, 2)}）`

  const before = new Map(p.miners.map((m) => [m.id, m]))
  const now = new Set(f.miners.map((m) => m.id))
  const gone = p.miners.filter((m) => !now.has(m.id))
  const arrived = f.miners.filter((m) => !before.has(m.id))
  const list = (miners) => miners.map((m) => `${m.id}（${size(capacity(m))}）`).join('、')

  const lines = [
    `## 自 ${longDate(prev.date)} 以来的变化`,
    '',
    `自上一次统计以来的 ${int(days)} 天里，登记原始容量${verb}${amount}。`,
    '',
    table(
      ['', longDate(prev.date), longDate(f.date), '变化'],
      ['l', 'r', 'r', 'r'],
      [
        row('有存活扇区的矿工', p.count, f.count, int),
        row('Owner 地址', p.owners, f.owners, int),
        row('存活扇区', p.sectors, f.sectors, int),
        row('登记原始容量', p.capacity, f.capacity, pib),
        row('原值算力', p.rawPower, f.rawPower, pib),
        row('有效算力', p.qaPower, f.qaPower, pib),
        ...(f.fill && p.fill
          ? [
              row('存有数据的扇区', p.fill.dataSectors, f.fill.dataSectors, int),
              row('空闲原始容量', p.fill.openCapacity, f.fill.openCapacity, pib),
              row('没有空闲容量的矿工', p.fill.full, f.fill.full, int),
            ]
          : []),
      ],
    ),
    '',
  ]
  if (gone.length) {
    lines.push(`${int(gone.length)} 个矿工不再有存活扇区；括号内是各自在上一次统计时的容量：${list(gone)}。`, '')
  }
  if (arrived.length) {
    lines.push(`${int(arrived.length)} 个矿工新进入；它们列在上文“新矿工”一节。`, '')
  }
  if (!gone.length && !arrived.length) lines.push('有存活扇区的矿工与上一次统计时完全相同。', '')
  return lines.join('\n')
}

function fillSection(f, chartFile) {
  const d = f.fill
  const mixed = f.count - d.full - d.allEmpty
  const top = d.byOpen.slice(0, 10)
  const upgraded = d.emptyUpgraded
    ? `空扇区中有 ${int(d.emptyUpgraded)} 个（${percent(d.emptyUpgraded / d.emptySectors)}）带有 FIP-0118 的 10 倍质量标记，因此没有数据也能获得完整的有效算力。`
    : ''

  return `## 数据与空闲容量

扇区在链上有订单权重（\`DealWeight\` 或 \`VerifiedDealWeight\` 大于零）时，即视为存有数据。没有订单权重的扇区是空扇区：容量已登记并已证明，仍可用来存放数据。

${table(
  ['', '存活扇区', '原始容量', '占比'],
  ['l', 'r', 'r', 'r'],
  [
    ['存有数据', int(d.dataSectors), pib(d.dataCapacity), percent(d.dataCapacity / f.capacity)],
    ['空扇区（空闲容量）', int(d.emptySectors), pib(d.openCapacity), percent(d.openCapacity / f.capacity)],
  ],
)}

存有数据的扇区中，数据量合计 ${pib(d.dataBytes)}，占这些扇区容量的 ${percent(d.dataBytes / d.dataCapacity)}；这是订单权重除以其计入时长得到的。其中 ${int(d.snapped)} 个扇区（${percent(d.snapped / d.dataSectors)}）是先封装为空扇区、之后通过副本更新（Snap Deals）填入数据的。${upgraded}

### 有空闲容量和没有空闲容量的矿工

**${int(d.full)} 个矿工**没有空闲容量：每个存活扇区都存有数据。${int(d.allEmpty)} 个矿工完全没有数据，其余 ${int(mixed)} 个两种扇区都有。

![按存有数据的扇区占比划分的矿工数量：${d.bins.map((b, i) => `${bands[i]}，${int(b.miners)} 个`).join('；')}](${CHARTS}/${chartFile})

空闲容量集中在少数矿工手中：${int(d.half)} 个矿工拥有其中一半，${int(d.ninety)} 个拥有 90%。

${table(
  ['矿工', '空闲容量', '占其容量', '占全部空闲容量'],
  ['l', 'r', 'r', 'r'],
  top.map((m) => [m.id, size(d.open(m)), percent(m.empty / m.live), percent(d.open(m) / d.openCapacity)]),
)}
`
}

// Miners that have live sectors now and had none at the previous count.
function newMinersSection(f, prev) {
  const heading = '## 新矿工\n\n'
  if (!prev) {
    return `${heading}这是第一期，还没有可供比较的上一次统计。从下一期起，本节列出当期有存活扇区而前一周没有的矿工。\n`
  }

  const before = new Set(prev.snapshot.miners.map((m) => m.id))
  const entered = f.miners.filter((m) => !before.has(m.id))
  if (!entered.length) {
    return `${heading}自 ${longDate(prev.date)} 以来没有新矿工进入：所有有存活扇区的矿工在上一次统计时就已有存活扇区。\n`
  }

  // Without the previous snapshot's newest ID there is no telling a new miner ID from an old one.
  const newest = prev.snapshot.newestMiner
  const isFresh = (m) => Number(m.id.slice(1)) > newest
  const created = (m) => (isFresh(m) ? '上次统计之后' : '更早')
  const fresh = newest === undefined ? [] : entered.filter(isFresh)
  const origin =
    newest === undefined
      ? ''
      : `${fresh.length === entered.length ? (entered.length === 1 ? '它的矿工 ID 是' : '它们的矿工 ID 都是') : `其中 ${int(fresh.length)} 个矿工 ID 是`}在那之后创建的；更早创建的矿工 ID，是指上一次统计时没有存活扇区、此后开始或恢复封装的矿工。`

  return `${heading}**${int(entered.length)} 个矿工**现在有存活扇区，而在 ${longDate(prev.date)} 还没有，合计 ${int(sum(entered, (m) => m.live))} 个扇区、${size(sum(entered, capacity))} 原始容量。${origin}

${table(
  ['矿工', '扇区大小', '存活扇区', '原始容量', ...(f.fill ? ['存有数据'] : []), ...(newest === undefined ? [] : ['矿工 ID 创建时间'])],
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
  const expiryDate = (m) => monthDay(epochDate(Math.max(m.lastExpiration, snapshot.height)))

  const leaving = l.leaving.length
    ? `**${int(l.leaving.length)} 个矿工**没有任何扇区的有效期超过本周。如果不续期，它们将带着 ${int(l.leavingSectors)} 个扇区和 ${size(l.leavingCapacity)} 原始容量离开网络，其中 ${percent(l.leavingDataCapacity / l.leavingCapacity)} 存有数据。

${table(
  ['矿工', '存活扇区', '原始容量', '存有数据', '最后到期日'],
  ['l', 'r', 'r', 'r', 'r'],
  l.leaving.map((m) => [m.id, int(m.live), size(capacity(m)), percent(m.withData / m.live), expiryDate(m)]),
)}`
    : '本周没有矿工会失去全部扇区：每个矿工都至少有一个扇区的有效期超过本周。'

  return `## 本周离开的矿工

第 ${week} 周到 ${longDate(l.to)}（周日）UTC 结束时为止（高度 ${int(l.endEpoch)}）。这里统计的是快照时登记的到期时间早于该时刻的扇区。矿工仍可为它们续期，所以这是无人采取行动时将会离开的部分。

${leaving}

### 本周到期的容量

全部矿工合计有 ${int(l.sectors)} 个扇区在本周到期：${size(l.capacity)}，占登记原始容量的 ${percent(l.capacity / f.capacity)}。到期容量中 ${percent(l.dataCapacity / l.capacity)} 存有数据。${int(l.losing.length)} 个矿工至少有一个扇区到期。

![每天到期的原始容量：${l.expiring.map((d) => `${shortDay(d.date)}，${pib(d.capacity)}`).join('；')}](${CHARTS}/${chartFile})

${table(
  ['矿工', '到期容量', '占其容量', '到期后剩余'],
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
title: Filecoin 矿工容量周报：${year} 年第 ${week} 周
description: Filecoin 主网上 ${int(f.count)} 个矿工持有 ${int(f.sectors / 1e4)} 万个存活扇区和 ${eib(f.capacity)} 原始容量${f.fill ? `，其中 ${percent(f.fill.openCapacity / f.capacity, 0)} 为空` : ''}。
${publish ? '' : 'draft: true\n'}---

每周统计一次 Filecoin 主网上登记的存储容量，本期数据取自 ${longDate(f.date)}、高度 ${int(snapshot.height)}。

## 矿工与登记容量

**${int(f.count)} 个矿工**至少有一个存活扇区。${
    noPower
      ? `其中 ${int(f.withPower)} 个有算力；其余 ${int(noPower)} 个的存活扇区处于错误状态或尚未完成证明。`
      : '它们都有算力。'
  }这 ${int(f.count)} 个矿工 ID 分属 ${int(f.owners)} 个不同的 Owner 地址。主网共有 ${int(snapshot.minerActors)} 个矿工 actor，其余的都没有存活扇区。

${table(
  ['扇区大小', '矿工', '存活扇区', '登记原始容量'],
  ['l', 'r', 'r', 'r'],
  [
    ...f.sizes.map((s) => [sizeName(s.size), int(s.miners), int(s.sectors), pib(s.capacity)]),
    ['**合计**', `**${int(f.count)}**`, `**${int(f.sectors)}**`, `**${pib(f.capacity)}**`],
  ],
)}

登记原始容量是存活扇区数乘以扇区大小：${eib(f.capacity)}。全网原值算力为 ${eib(f.rawPower)}。两者之差来自不产生算力的扇区：错误扇区（${int(f.faulty)} 个，占存活扇区的 ${percent(f.faulty / f.sectors)}）或尚未完成证明的扇区。有效算力为 ${eib(f.qaPower)}，是原值算力的 ${(f.qaPower / f.rawPower).toFixed(1)} 倍。

## 集中度

最大的 ${int(f.half)} 个矿工持有登记容量的一半，最大的 ${int(f.ninety)} 个持有 90%。最大的矿工 ${top[0].id} 有 ${pib(capacity(top[0]))}；中位数矿工有 ${pib(f.median)}。${int(f.large)} 个矿工的容量达到或超过 10 PiB，${int(f.small)} 个不足 1 PiB。

![按矿工从大到小累计的登记原始容量占比：${int(f.half)} 个矿工持有 50%，${int(f.ninety)} 个持有 90%](${CHARTS}/${charts.concentration})

${table(
  ['矿工', '扇区大小', '存活扇区', '登记原始容量', '占比'],
  ['l', 'l', 'r', 'r', 'r'],
  top.map((m) => [m.id, sizeName(m.sectorSize), int(m.live), pib(capacity(m)), percent(capacity(m) / f.capacity)]),
)}

${f.fill ? fillSection(f, charts.data) : ''}
${f.leave ? leaveSection(f, snapshot, charts.expiring) : ''}
${newMinersSection(f, prev)}
${prev ? changeSection(f, prev) : ''}
---

数据来源：Lotus 节点，所有数据均在 tipset 高度 ${int(snapshot.height)}（${snapshot.time.replace('T', ' ').replace(/(:\d\d)?\.\d+Z$/, ' UTC')}）读取。这里的矿工指矿工 ID，即浏览器中所称的存储提供者账户；一个运营方可以运营多个矿工。存活扇区指尚未到期或终止的扇区，其中包括错误扇区。每个矿工的数据见[快照文件](${DATA_URL}/${f.date}.json)。
`
}
