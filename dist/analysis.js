import { competitionRanks } from './competition.js'
export const sum = (a) => a.reduce((x, y) => x + y, 0)
const add = (map, k, v) => map.set(k, (map.get(k) || 0) + v)
export function indexArchive(d) {
  const months = Array.from(
    { length: d.records[d.records.length - 1][0] + 1 },
    () => [],
  )
  const trackMinutes = d.tracks.map(() => 0),
    artistMinutes = d.artists.map(() => 0)
  for (const row of d.records) {
    const [month, track, ms, n] = row
    months[month].push(row)
    trackMinutes[track] += (ms * n) / 60000
    artistMinutes[d.tracks[track][0]] += (ms * n) / 60000
  }
  const paths = d.artists.map(([, tags]) => {
    const distinct = new Map(
      tags.map((i) => {
        const path = d.tags[i].slice(1)
        return [JSON.stringify(path), path]
      }),
    )
    return distinct.size
      ? [...distinct.values()]
      : [['Unknown', 'No catalog genre', 'No catalog genre']]
  })
  const genreWeights = [0, 1, 2].map((level) =>
    paths.map((list) => {
      const weights = new Map()
      for (const path of list) add(weights, path[level], 1 / list.length)
      return [...weights]
    }),
  )
  // Presets use taxonomy paths. Descendants of unclassified buckets can have ordinary-looking names.
  const eligibleGenres = [new Set(), new Set(), new Set()]
  const placeholders = new Set([
    'unclassified',
    'unknown',
    'no catalog genre',
    'unresolved tag',
    'generic',
    'general',
    'other',
    'unspecified',
    'miscellaneous',
  ])
  for (const [, ...path] of d.tags) {
    for (const [level, name] of path.entries()) {
      const base = name
        .trim()
        .toLowerCase()
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .replaceAll('’', "'")
        .replace(/\s+\(broadly\)$/, '')
      if (placeholders.has(base)) break
      eligibleGenres[level].add(name)
    }
  }
  return { months, trackMinutes, artistMinutes, genreWeights, eligibleGenres }
}
export const isGeography = (by) =>
  ['region', 'subregion', 'country'].includes(by)
export function groups(d, idx, by, track) {
  const [artist, album] = d.tracks[track]
  if (isGeography(by)) return [[d.artists[artist][2]?.[by] || 'Unknown', 1]]
  if (by === 'artist') return [[String(artist), 1]]
  if (by === 'album') return [[String(album), 1]]
  return idx.genreWeights[Number(by) - 1][artist]
}
export function seriesRanks(d, idx, by) {
  const ranks = new Map()
  idx.trackMinutes.forEach((minutes, t) => {
    for (const [name, w] of groups(d, idx, by, t)) add(ranks, name, minutes * w)
  })
  return [...ranks].sort((a, b) => b[1] - a[1]).map((r) => r[0])
}
export function topSeries(ranked, idx, by, count) {
  if (isGeography(by))
    return ranked.filter((name) => name !== 'Unknown').slice(0, count)
  const eligible = idx.eligibleGenres[Number(by) - 1]
  return (
    eligible ? ranked.filter((name) => eligible.has(name)) : ranked
  ).slice(0, count)
}
function quantile(values, n, fraction) {
  const h = (n - 1) * fraction,
    lo = Math.floor(h),
    hi = Math.ceil(h)
  let seen = 0,
    lower
  for (const [val, count] of values) {
    seen += count
    if (lower === undefined && seen > lo) lower = val
    if (seen > hi) return lower + (val - lower) * (h - lo)
  }
}
export function moments(hist, stat) {
  const values = [...hist].sort((a, b) => a[0] - b[0])
  const n = sum(values.map((v) => v[1]))
  if (!n) return null
  const mean = sum(values.map(([v, c]) => v * c)) / n
  const variance = sum(values.map(([v, c]) => (v - mean) ** 2 * c)) / n
  if (stat === 'median')
    return {
      y: quantile(values, n, 0.5),
      lo: quantile(values, n, 0.25),
      hi: quantile(values, n, 0.75),
      variance,
      n,
    }
  const width = stat === 'variance' ? variance : Math.sqrt(variance)
  return { y: mean, lo: mean - width, hi: mean + width, variance, n }
}
const pitches = [
  'C',
  'C♯ / D♭',
  'D',
  'D♯ / E♭',
  'E',
  'F',
  'F♯ / G♭',
  'G',
  'G♯ / A♭',
  'A',
  'A♯ / B♭',
  'B',
]
export function isCategorical(name) {
  return name === 'key' || name === 'mode' || name === 'time_signature'
}
export function categoryLabel(name, value) {
  if (!Number.isInteger(value)) return null
  if (name === 'key') return pitches[value] ?? null
  if (name === 'mode') return ['Minor', 'Major'][value] ?? null
  if (name === 'time_signature' && value > 0)
    return value + (value === 1 ? ' beat/bar' : ' beats/bar')
  return null
}
export function rankedCategories(d, fi) {
  const counts = new Map()
  for (const [, track, , plays] of d.records) {
    const row = d.features[d.tracks[track][2]]
    const category = categoryLabel(d.featureNames[fi], row?.[fi])
    if (category !== null) add(counts, category, plays)
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([category]) => category)
}
export function timeline(d, idx, o) {
  const feature = o.by.startsWith('f:'),
    fi = feature ? Number(o.by.slice(2)) : -1,
    name = d.featureNames[fi],
    categorical = feature && isCategorical(name)
  const ranking = o.scale === 'rank' && (!feature || categorical)
  let matched = 0,
    total = 0
  const monthly = idx.months.slice(o.start, o.end + 1).map((rows) => {
    const bucket = new Map()
    let volume = 0
    for (const [, t, ms, n] of rows) {
      total += n
      if (feature) {
        const id = d.tracks[t][2],
          value = id === null ? null : d.features[id][fi]
        if (!Number.isFinite(value) || (name === 'duration_ms' && value < 0))
          continue
        if (categorical) {
          const category = categoryLabel(name, value)
          if (category === null) continue
          volume += n
          if (ranking || o.selected.has(category)) add(bucket, category, n)
        } else add(bucket, name === 'duration_ms' ? value / 60000 : value, n)
        matched += n
      } else {
        const amount =
          o.metric === 'minutes'
            ? (ms * n) / 60000
            : ms > o.threshold * 1000
              ? n
              : 0
        volume += amount
        for (const [key, w] of groups(d, idx, o.by, t)) {
          if (ranking || o.selected.has(key)) add(bucket, key, w * amount)
        }
      }
    }
    return { bucket, volume }
  })
  const bins = o.mode === 'bins',
    points = []
  for (let i = 0; i < monthly.length; i += bins ? o.width : 1) {
    const first = bins ? i : Math.max(0, i - o.width + 1)
    const last = bins ? Math.min(i + o.width, monthly.length) - 1 : i
    const agg = new Map()
    let volume = 0
    for (let j = first; j <= last; j++) {
      volume += monthly[j].volume
      for (const [k, v] of monthly[j].bucket) add(agg, k, v)
    }
    const values = new Map()
    const point = { first: o.start + first, last: o.start + last, values }
    if (feature && !categorical) {
      const stat = moments(agg, o.stat)
      if (stat && name === 'duration_ms') stat.lo = Math.max(0, stat.lo)
      values.set('feature', stat)
    } else {
      const divisor = bins ? 1 : last - first + 1
      point.volume = volume / divisor
      point.selectedVolume =
        sum([...o.selected].map((k) => agg.get(k) || 0)) / divisor
      const ranks = ranking ? competitionRanks(agg) : null
      const base =
        o.scale === 'all'
          ? point.volume
          : o.scale === 'selected'
            ? point.selectedVolume
            : null
      for (const k of o.selected) {
        const amount = (agg.get(k) || 0) / divisor
        if (ranks) {
          const rank = ranks.get(k) ?? null
          values.set(k, { amount, rank, y: Math.min(11, rank ?? 11) })
          continue
        }
        values.set(k, {
          amount,
          y: base === null ? amount : base > 0 ? (amount / base) * 100 : 0,
        })
      }
    }
    points.push(point)
  }
  return { points, matched, total }
}
export function mapIndex(d, idx) {
  const credits = d.artists.map(() => new Map()),
    profiles = d.artists.map(() => new Map())
  const fields = [
    'acousticness',
    'danceability',
    'energy',
    'instrumentalness',
    'liveness',
    'speechiness',
    'valence',
    'tempo',
    'loudness',
  ].map((k) => d.featureNames.indexOf(k))
  const seen = new Set()
  d.tracks.forEach(([artist, album, fi, names, uri], t) => {
    const track = uri ?? String(t)
    if (fi !== null) {
      const vector = fields.map((i) => d.features[fi][i])
      if (vector.every(Number.isFinite)) profiles[artist].set(track, vector)
    }
    if (seen.has(track)) return
    seen.add(track)
    for (let i = 0; i < names.length; i++)
      for (let j = i + 1; j < names.length; j++) {
        add(credits[names[i]], names[j], 1)
        add(credits[names[j]], names[i], 1)
      }
  })
  const stats = profiles.map((rows) => {
    if (!rows.size) return null
    const totals = fields.map(() => 0)
    for (const vals of rows.values()) vals.forEach((v, i) => (totals[i] += v))
    return totals.map((v) => v / rows.size)
  })
  const valid = stats.filter(Boolean)
  const scales = fields.map((_, i) => {
    if (!valid.length) return 1
    const mean = sum(valid.map((a) => a[i])) / valid.length
    return (
      Math.sqrt(sum(valid.map((a) => (a[i] - mean) ** 2)) / valid.length) || 1
    )
  })
  return {
    credits,
    stats,
    scales,
    profileSizes: profiles.map((v) => v.size),
    tags: d.artists.map((a) => new Set(a[1])),
    artistMinutes: idx.artistMinutes,
  }
}
export function neighbors(d, mi, id, basis, limit, candidates) {
  const found = []
  if (basis === 'credit') {
    for (const [other, n] of mi.credits[id])
      found.push({
        other,
        score: n,
        detail: n + ' shared ' + (n === 1 ? 'track' : 'tracks'),
      })
  } else
    for (const other of candidates || d.artists.keys()) {
      if (other === id) continue
      if (basis === 'genre') {
        const a = mi.tags[id],
          b = mi.tags[other]
        const common = [...a].filter((v) => b.has(v))
        if (common.length)
          found.push({
            other,
            score: common.length / (a.size + b.size - common.length),
            detail: common.map((v) => d.tags[v][0]).join(', '),
          })
      } else {
        const a = mi.stats[id],
          b = mi.stats[other]
        if (!a || !b) continue
        const distance = Math.sqrt(
          sum(a.map((v, i) => ((v - b[i]) / mi.scales[i]) ** 2)) / a.length,
        )
        found.push({
          other,
          score: 1 / (1 + distance),
          detail: mi.profileSizes[other] + ' measured tracks',
        })
      }
    }
  return found
    .sort(
      (a, b) =>
        b.score - a.score ||
        mi.artistMinutes[b.other] - mi.artistMinutes[a.other],
    )
    .slice(0, limit)
}
