// Who runs the miners: groups the miners of a capacity snapshot by owner address and then by the
// other links the chain records between them, and reads the GLIF lending contracts that own some.
//
//   node reports/operators.mjs                    analyse the latest capacity snapshot
//   node reports/operators.mjs --date 2026-12-07  analyse that capacity snapshot
//
// Writes data/operators/<date>.json and two charts, each in English and Chinese. The links are read at the node's current head,
// the capacity figures come from the snapshot. Peer IDs and network addresses are only compared:
// none is written anywhere.

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PiB, barChart, int, percent, pib, pool, rpc, sum } from './lib.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CAPACITY = path.join(ROOT, 'data', 'capacity')
const DATA = path.join(ROOT, 'data', 'operators')
const CHARTS = path.join(ROOT, 'posts', 'images', 'operators')

// GLIF Pools on mainnet, from github.com/glifio/go-pools, deploy/deploy.go.
const GLIF = {
  agentFactory: '0x526Ab27Af261d28c2aC1fD24f63CcB3bd44D50e0',
  minerRegistry: '0xF246acF2b24316fE108ff906f6e90833a14e9263',
  infinityPool: '0xe764Acf02D8B7c21d2B6A8f0a96C78541e0DC3fd',
}
// First four bytes of the keccak-256 of each function signature.
const SELECTOR = {
  id: '0xaf640d0f', // id()
  agentCount: '0xb7dc1284', // agentCount()
  minersCount: '0xe3441365', // minersCount(uint256)
  getMiner: '0x3d874d9f', // getMiner(uint256,uint256)
  getAgentBorrowed: '0x5fc2faf7', // getAgentBorrowed(uint256)
  totalAssets: '0x01e1d114', // totalAssets()
  totalBorrowed: '0x4c19386c', // totalBorrowed()
}

const args = process.argv.slice(2)
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)

const capacity = (m) => m.live * m.sectorSize
const word = (n) => BigInt(n).toString(16).padStart(64, '0')
const fil = (atto) => Number(BigInt(atto) / 10n ** 12n) / 1e6
// The address a contract call uses for an actor known by its ID.
const ethAddress = (id) => `0xff${'0'.repeat(22)}${BigInt(id.slice(1)).toString(16).padStart(16, '0')}`

// --- Read -------------------------------------------------------------------------------------

const dates = (await readdir(CAPACITY)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 10))
const date = option('--date') ?? dates.sort().at(-1)
const snapshot = JSON.parse(await readFile(path.join(CAPACITY, `${date}.json`), 'utf8'))
const miners = snapshot.miners.map((m) => ({ id: m.id, owner: m.owner, capacity: capacity(m) }))
const total = sum(miners, (m) => m.capacity)

const head = await rpc('ChainHead', [])
const tipset = head.Cids
const block = `0x${head.Height.toString(16)}`
const call = (to, data) => rpc('EthCall', [{ to, data }, block])
console.log(`capacity snapshot ${date} (height ${snapshot.height}), links read at height ${head.Height}`)

// Keys, peer ID and announced addresses of each miner. Kept in memory for comparing only.
const links = new Map()
await pool(miners, 4, async (m) => {
  const info = await rpc('StateMinerInfo', [m.id, tipset])
  links.set(m.id, {
    keys: [info.Worker, ...(info.ControlAddresses ?? [])],
    peer: info.PeerId,
    net: publicAddresses(info.Multiaddrs ?? []),
    beneficiary: info.Beneficiary,
  })
})

// Addresses a miner announces, from binary multiaddrs: IPv4, IPv6 and DNS names. Private and
// loopback addresses say nothing about who else uses them and are left out.
function publicAddresses(multiaddrs) {
  const out = new Set()
  for (const encoded of multiaddrs) {
    const bytes = Buffer.from(encoded, 'base64')
    if (bytes[0] === 4) {
      const [a, b] = bytes.subarray(1, 5)
      const local =
        a === 0 || a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32) ||
        (a === 169 && b === 254) || (a === 100 && b >= 64 && b < 128)
      if (!local) out.add(`ip4:${[...bytes.subarray(1, 5)].join('.')}`)
    } else if (bytes[0] === 41) {
      out.add(`ip6:${bytes.subarray(1, 17).toString('hex')}`)
    } else if ([53, 54, 55, 56].includes(bytes[0])) {
      out.add(`dns:${bytes.subarray(2, 2 + bytes[1]).toString().toLowerCase()}`)
    }
  }
  return [...out]
}

// What kind of actor each owner is, told from the fields of its state.
const owners = new Map()
for (const m of miners) {
  const owner = owners.get(m.owner) ?? { address: m.owner, miners: 0, capacity: 0 }
  owner.miners++
  owner.capacity += m.capacity
  owners.set(m.owner, owner)
}
await pool([...owners.values()], 4, async (owner) => {
  const { State } = await rpc('StateReadState', [owner.address, tipset])
  if (State?.Signers) {
    owner.type = 'multisig'
    owner.signers = State.Signers.length
    owner.signerList = State.Signers
    owner.threshold = State.NumApprovalsThreshold
  } else if (State?.Bytecode) {
    owner.type = 'contract'
    // A GLIF Agent answers id() with its agent number; other contracts revert or return nothing.
    const id = await call(ethAddress(owner.address), SELECTOR.id).catch((err) => {
      if (/execution|revert/.test(err.message)) return '0x'
      throw err
    })
    if (id.length === 66) owner.agentCandidate = Number(BigInt(id))
  } else {
    owner.type = 'wallet'
  }
})

// GLIF: every agent's registered miners and what it has borrowed from the pool.
const agentCount = Number(BigInt(await call(GLIF.agentFactory, SELECTOR.agentCount)))
const agents = await pool(Array.from({ length: agentCount }, (_, i) => i + 1), 5, async (id) => {
  const count = Number(BigInt(await call(GLIF.minerRegistry, SELECTOR.minersCount + word(id))))
  const registered = []
  for (let i = 0; i < count; i++) {
    registered.push(`f0${BigInt(await call(GLIF.minerRegistry, SELECTOR.getMiner + word(id) + word(i)))}`)
  }
  const borrowed = fil(await call(GLIF.infinityPool, SELECTOR.getAgentBorrowed + word(id)))
  return { id, registered, borrowed }
})
const glifPool = {
  agents: agentCount,
  totalAssets: fil(await call(GLIF.infinityPool, SELECTOR.totalAssets)),
  totalBorrowed: fil(await call(GLIF.infinityPool, SELECTOR.totalBorrowed)),
}

// An owner is an agent when it answers as one and the registry lists one of its miners under that
// number. The agent's miners are the ones it owns: the registry also keeps miners that have since
// moved to another owner.
const byMiner = new Map(miners.map((m) => [m.id, m]))
for (const agent of agents) {
  const live = agent.registered.map((id) => byMiner.get(id)).filter(Boolean)
  const address = live.map((m) => m.owner).find((owner) => owners.get(owner).agentCandidate === agent.id)
  const owned = address ? miners.filter((m) => m.owner === address) : []
  if (address) {
    agent.address = address
    owners.get(address).agent = agent.id
    for (const m of owned) m.agent = agent.id
    const unlisted = owned.filter((m) => !agent.registered.includes(m.id))
    if (unlisted.length) console.warn(`agent ${agent.id} owns miners the registry does not list: ${unlisted.map((m) => m.id).join(', ')}`)
  }
  agent.registeredMiners = agent.registered.length
  agent.liveMiners = owned.length
  agent.capacity = sum(owned, (m) => m.capacity)
  // Registered here, alive, and owned by some other address.
  agent.movedAway = live.filter((m) => m.owner !== address).length
  delete agent.registered
}
for (const owner of owners.values()) {
  if (owner.agentCandidate && owner.agent === undefined) {
    console.warn(`${owner.address} answers id() with ${owner.agentCandidate} but the GLIF registry lists none of its miners`)
  }
  delete owner.agentCandidate
}

// --- Group ------------------------------------------------------------------------------------

// Each level adds one kind of link to the levels before it. Two miners sharing any value of a
// link end up in one group, and groups chain: A with B and B with C puts all three together.
const LEVELS = [
  { key: 'miner', label: 'Miner ID', short: 'Miner ID', values: (m) => [`m:${m.id}`] },
  { key: 'owner', label: 'Owner address', short: 'Owner', values: (m) => [`o:${m.owner}`] },
  { key: 'keys', label: '+ shared worker or control key', short: '+ keys', values: (m) => links.get(m.id).keys.map((k) => `k:${k}`) },
  { key: 'peer', label: '+ same peer ID', short: '+ peer ID', values: (m) => (links.get(m.id).peer ? [`p:${links.get(m.id).peer}`] : []) },
  { key: 'net', label: '+ same announced public IP or DNS name', short: '+ address', values: (m) => links.get(m.id).net.map((a) => `n:${a}`) },
]

const parent = new Map(miners.map((m) => [m.id, m.id]))
const find = (id) => {
  while (parent.get(id) !== id) {
    parent.set(id, parent.get(parent.get(id)))
    id = parent.get(id)
  }
  return id
}

const levels = []
for (const level of LEVELS) {
  const first = new Map()
  for (const m of miners) {
    for (const value of level.values(m)) {
      if (first.has(value)) parent.set(find(m.id), find(first.get(value)))
      else first.set(value, m.id)
    }
  }

  const groups = new Map()
  for (const m of miners) {
    const root = find(m.id)
    if (!groups.has(root)) groups.set(root, [])
    groups.get(root).push(m)
  }
  // Largest first; a miner's group number at this level is its group's rank.
  const ranked = [...groups.values()]
    .map((members) => ({ members, capacity: sum(members, (m) => m.capacity) }))
    .sort((a, b) => b.capacity - a.capacity || a.members[0].id.localeCompare(b.members[0].id))
  ranked.forEach((group, i) => group.members.forEach((m) => ((m.groups ??= {})[level.key] = i + 1)))

  let running = 0
  const cumulative = ranked.map((g) => (running += g.capacity) / total)
  levels.push({
    key: level.key,
    label: level.label,
    short: level.short,
    groups: ranked.length,
    largest: ranked[0].capacity,
    half: cumulative.findIndex((c) => c >= 0.5) + 1,
    ninety: cumulative.findIndex((c) => c >= 0.9) + 1,
    top: ranked.slice(0, 10).map((g, i) => ({
      group: i + 1,
      miners: g.members.length,
      owners: new Set(g.members.map((m) => m.owner)).size,
      agents: new Set(g.members.map((m) => m.agent).filter(Boolean)).size,
      capacity: g.capacity,
      largestMiner: g.members.reduce((a, b) => (b.capacity > a.capacity ? b : a)).id,
    })),
  })
}

// Links that are looked at but not used for grouping, and how far shared addresses reach.
const count = (items) => items.reduce((n, x) => n + (x ? 1 : 0), 0)
const ownersPer = new Map()
for (const m of miners) {
  for (const address of links.get(m.id).net) {
    if (!ownersPer.has(address)) ownersPer.set(address, new Set())
    ownersPer.get(address).add(m.owner)
  }
}
const multisigs = [...owners.values()].filter((o) => o.type === 'multisig')
// Multisig owners with a signer that also signs for another owner, and how many of those the
// shared keys had not already put in one group.
const keysGroup = new Map(miners.map((m) => [m.owner, m.groups.keys]))
const sharing = multisigs.filter((o) => multisigs.some((p) => p !== o && p.signerList.some((signer) => o.signerList.includes(signer))))
const sharingUnjoined = sharing.filter((o) =>
  multisigs.some(
    (p) => p !== o && p.signerList.some((signer) => o.signerList.includes(signer)) && keysGroup.get(p.address) !== keysGroup.get(o.address),
  ),
)
for (const o of multisigs) delete o.signerList
const otherBeneficiary = miners.filter((m) => links.get(m.id).beneficiary !== m.owner)
const checks = {
  minersAnnouncingAddress: count(miners.map((m) => links.get(m.id).net.length)),
  addressesSharedAcrossOwners: count([...ownersPer.values()].map((set) => set.size > 1)),
  mostOwnersOnOneAddress: Math.max(...[...ownersPer.values()].map((set) => set.size)),
  multisigsSharingSigner: sharing.length,
  multisigsSharingSignerNotJoinedByKeys: sharingUnjoined.length,
  // A beneficiary that is another miner's owner, or shared by miners of different owners.
  minersWithOtherBeneficiary: otherBeneficiary.length,
  beneficiariesLinkingOwners: count(
    otherBeneficiary.map((m) => {
      const b = links.get(m.id).beneficiary
      return owners.has(b) || otherBeneficiary.some((n) => n.owner !== m.owner && links.get(n.id).beneficiary === b)
    }),
  ),
}

// --- Write ------------------------------------------------------------------------------------

const ownerList = [...owners.values()].sort((a, b) => b.capacity - a.capacity)
await mkdir(DATA, { recursive: true })
await writeFile(
  path.join(DATA, `${date}.json`),
  `${JSON.stringify(
    {
      network: snapshot.network,
      capacitySnapshot: { date, height: snapshot.height },
      linksReadAt: { height: head.Height, time: new Date(head.Blocks[0].Timestamp * 1000).toISOString() },
      totalCapacity: total,
      levels,
      checks,
      glifPool,
      agents: agents.filter((a) => a.registeredMiners || a.borrowed).sort((a, b) => b.capacity - a.capacity || a.id - b.id),
      owners: ownerList,
      miners,
    },
    null,
    1,
  )}\n`,
)

// The charts' text per language; `suffix` is that of the files, as for translated posts.
const CHART_TEXT = [
  {
    suffix: '',
    short: Object.fromEntries(LEVELS.map((l) => [l.key, l.short])),
    axis: 'Miners grouped by',
    groups: { title: 'Number of groups', description: 'Number of groups of miners at each level of grouping' },
    half: {
      title: 'Groups that hold half of the capacity',
      description: 'Number of groups holding half of the registered capacity at each level of grouping',
    },
  },
  {
    suffix: '.zh',
    lang: 'zh-Hans',
    short: { miner: '矿工 ID', owner: 'Owner', keys: '+ 密钥', peer: '+ 节点 ID', net: '+ 地址' },
    axis: '矿工的归并依据',
    groups: { title: '组的数量', description: '各归并层级下矿工组的数量' },
    half: { title: '持有一半容量的组数', description: '各归并层级下持有一半登记容量的组数' },
  },
]

await mkdir(CHARTS, { recursive: true })
for (const text of CHART_TEXT) {
  for (const name of ['groups', 'half']) {
    await writeFile(
      path.join(CHARTS, `${date}-${name}${text.suffix}.svg`),
      barChart(
        levels.map((l) => ({ label: text.short[l.key], value: l[name], text: int(l[name]) })),
        { ...text[name], axis: text.axis, lang: text.lang },
      ),
    )
  }
}

// --- Report -----------------------------------------------------------------------------------

console.log(`wrote data/operators/${date}.json and the charts\n`)
for (const l of levels) {
  console.log(
    `${l.label.padEnd(40)} ${String(l.groups).padStart(4)} groups, largest ${pib(l.largest)} (${percent(l.largest / total)}), 50%: ${l.half}, 90%: ${l.ninety}`,
  )
}

const types = {}
for (const o of ownerList) {
  const t = (types[o.type] ??= { owners: 0, miners: 0, capacity: 0 })
  t.owners++
  t.miners += o.miners
  t.capacity += o.capacity
}
console.log()
for (const [type, t] of Object.entries(types)) {
  console.log(`${type.padEnd(9)} ${String(t.owners).padStart(4)} owners, ${String(t.miners).padStart(4)} miners, ${pib(t.capacity)} (${percent(t.capacity / total)})`)
}

const active = agents.filter((a) => a.address)
const moved = sum(agents, (a) => a.movedAway)
if (moved) console.log(`\n${moved} live miners are still in the GLIF registry but owned by another address`)
console.log(
  `\nGLIF: ${agentCount} agents, ${agents.filter((a) => a.registeredMiners).length} with registered miners (${sum(agents, (a) => a.registeredMiners)} miners), ` +
    `${active.length} owning ${sum(active, (a) => a.liveMiners)} miners with live sectors, ${pib(sum(active, (a) => a.capacity))} (${percent(sum(active, (a) => a.capacity) / total)})`,
)
console.log(
  `pool: ${int(glifPool.totalBorrowed)} FIL lent of ${int(glifPool.totalAssets)} FIL, ${int(sum(active, (a) => a.borrowed))} FIL to those ${active.length} agents`,
)
console.log(`\nchecks: ${JSON.stringify(checks)}`)
const multi = ownerList.filter((o) => o.miners > 1)
console.log(
  `\n${ownerList.length - multi.length} owners with one miner; ${multi.length} owners with ${sum(multi, (o) => o.miners)} miners hold ${percent(sum(multi, (o) => o.capacity) / total)}`,
)
console.log(`capacity in PiB: total ${(total / PiB).toFixed(1)}`)
