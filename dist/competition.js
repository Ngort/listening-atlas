// Competition ranks: ties at second place give 1, 2, 2, 4.
export function competitionRanks(totals, limit = Infinity) {
  const sorted = [...totals]
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
  const ranks = new Map()
  let rank = 0,
    previous = -Infinity
  for (const [i, [key, value]] of sorted.entries()) {
    if (Math.abs(previous - value) > 1e-9) {
      rank = i + 1
      previous = value
    }
    if (rank > limit) break
    ranks.set(key, rank)
  }
  return ranks
}
