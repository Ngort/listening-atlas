import { groups } from './analysis.js'

function weight(ms, count, metric, seconds) {
  return metric === 'minutes'
    ? (ms * count) / 60000
    : ms > seconds * 1000
      ? count
      : 0
}
function add(map, key, value) {
  map.set(key, (map.get(key) || 0) + value)
}

// Totals and drill-down use the same play weights, including the full denominator.
export function summarizePeriod(
  d,
  idx,
  first,
  last,
  { by, metric, seconds, focus, detail },
) {
  const categories = new Map(),
    contributors = new Map()
  let total = 0
  for (let month = first; month <= last; month++) {
    for (const [, track, ms, count] of idx.months[month]) {
      const value = weight(ms, count, metric, seconds)
      if (!value) continue
      total += value
      for (const [key, share] of groups(d, idx, by, track)) {
        const part = value * share
        add(categories, key, part)
        if (key === focus)
          add(contributors, d.tracks[track][detail === 'album' ? 1 : 0], part)
      }
    }
  }
  return { categories, contributors, total, months: last - first + 1 }
}
export function differences(a, b, field, share) {
  const scale = (v, period) =>
    share ? (100 * v) / period.total : v / period.months
  const keys = new Set([...a[field].keys(), ...b[field].keys()])
  return [...keys]
    .map((key) => {
      const before = scale(a[field].get(key) || 0, a),
        after = scale(b[field].get(key) || 0, b)
      return { key, before, after, delta: after - before }
    })
    .sort(
      (x, y) =>
        Math.abs(y.delta) - Math.abs(x.delta) ||
        String(x.key).localeCompare(String(y.key)),
    )
}
export function rankBins(
  d,
  idx,
  { first, last, by, metric, seconds, width, mode, top },
) {
  const bins = []
  const eligible = idx.eligibleGenres[Number(by) - 1]
  const monthly = []
  for (let m = first; m <= last; m++) {
    monthly.push(
      summarizePeriod(d, idx, m, m, { by, metric, seconds }).categories,
    )
  }
  for (let m = first; m <= last; m += mode === 'bins' ? width : 1) {
    const lo = mode === 'bins' ? m : Math.max(first, m - width + 1)
    const hi = mode === 'bins' ? Math.min(last, m + width - 1) : m
    const totals = new Map()
    for (let i = lo; i <= hi; i++) {
      for (const [key, value] of monthly[i - first])
        if (eligible.has(key)) add(totals, key, value)
    }
    const sorted = [...totals].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    )
    const ranks = new Map()
    let rank = 0,
      previous = -Infinity
    for (const [i, [key, value]] of sorted.entries()) {
      if (Math.abs(previous - value) > 1e-9) {
        rank = i + 1
        previous = value
      }
      if (rank > top) break
      ranks.set(key, rank)
    }
    bins.push({ lo, hi, ranks })
  }
  return bins
}
