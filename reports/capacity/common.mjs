// Shared by the capacity report and its language templates.

export const CHARTS = 'images/capacity'
export const DATA_URL = 'https://github.com/dire-states/blog/blob/main/data/capacity'
export const GENESIS = 1598306400 // mainnet; epochs are 30 s apart

export const epochDate = (epoch) => new Date((GENESIS + epoch * 30) * 1000).toISOString().slice(0, 10)

export function isoWeek(date) {
  const d = new Date(`${date}T00:00:00Z`)
  // The week belongs to the year of its Thursday.
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1)
  return { year: d.getUTCFullYear(), week: Math.ceil(((d - yearStart) / 86400000 + 1) / 7) }
}

// Registered raw capacity: every live sector at the miner's sector size, faulty ones included.
export const capacity = (m) => m.live * m.sectorSize

export const sizeName = (bytes) => `${bytes / 2 ** 30} GiB`
