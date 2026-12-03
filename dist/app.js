import {
  studies,
  configureStudies,
  loadAsset,
} from './studies.js?v=7b4f8046efb6'
import {
  configureFavorites,
  showFavorites,
  notice,
} from './favorites.js?v=d88639791863'
import { downloadPlot, enableCopy } from './export.js?v=d642f9d4d73d'
import {
  stackLayers,
  bandGeometry,
  bandPolygon,
  labelBands,
  labelInk,
} from './area.js'
import { layoutOverview } from './overview.js'
import {
  indexArchive,
  seriesRanks,
  topSeries,
  isCategorical,
  isGeography,
  rankedCategories,
  timeline,
  mapIndex,
  neighbors,
  sum,
} from './analysis.js?v=a6bb3ea630c4'
const $ = (id) => document.getElementById(id)
// Okabe–Ito hues with neutral and deep-purple extensions for ten series.
const colors = [
  '#0072B2',
  '#D55E00',
  '#009E73',
  '#CC79A7',
  '#E69F00',
  '#56B4E9',
  '#5C4383',
  '#222222',
  '#897523',
  '#737373',
  '#237A83',
  '#95344F',
  '#3E5D99',
  '#976640',
  '#527844',
  '#872F67',
  '#2982A1',
  '#835922',
  '#48445E',
  '#526B78',
]
const dashes = [
  '',
  '9 3',
  '3 3',
  '8 3 2 3',
  '13 4',
  '5 2',
  '2 2',
  '10 3 3 3',
  '6 3 2 3',
  '12 3 2 3 2 3',
  '6 2 1 2',
  '2 4 7 4',
  '4 4',
  '9 2 4 2',
  '1 3',
  '7 4',
  '14 3 1 3',
  '5 3 1 3',
  '2 4 2 2',
  '10 4 2 4',
]
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  )
const format = (n, digits = 0) =>
  n.toLocaleString('en-US', { maximumFractionDigits: digits })
const options = (el, values) =>
  el.replaceChildren(...values.map(([id, name]) => new Option(name, id)))
const labels = {
  tempo: 'Tempo (BPM)',
  duration_ms: 'Track duration (min)',
  time_signature: 'Time signature',
  key: 'Pitch class',
  mode: 'Major / minor mode',
  loudness: 'Loudness (dB)',
}
const label = (k) => labels[k] || k[0].toUpperCase() + k.slice(1)
let d,
  idx,
  mi,
  selected = new Set(),
  rank = [],
  artistId = 0,
  lastChart,
  studyViews
const monthDate = (m) =>
  new Date(Date.UTC(Math.floor((d.start + m) / 12), (d.start + m) % 12, 1))
const date = (m) =>
  monthDate(m).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
const iso = (m) => monthDate(m).toISOString().slice(0, 7)
const monthNum = (s) => {
  const [y, m] = s.split('-').map(Number)
  return y * 12 + m - 1 - d.start
}
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
const countryName = (code) =>
  /^[A-Z]{2}$/.test(code) ? regionNames.of(code) : 'Unknown'
const group = () => $('group').value
const featureName = () =>
  group().startsWith('f:') ? d.featureNames[Number(group().slice(2))] : null
const category = () => isCategorical(featureName())
const feature = () => Boolean(featureName()) && !category()
const currentScale = () => $(category() ? 'categoryScale' : 'scale').value
function named(key) {
  if (group() === 'country') return countryName(key)
  if (group() === 'artist') return d.artists[+key][0]
  if (group() === 'album') {
    const [album, ai] = d.albums[+key]
    return album + ' · ' + d.artists[ai][0]
  }
  if (feature()) return label(d.featureNames[Number(group().slice(2))])
  return key
}
function updateChartMenu(preferred = $('display').value) {
  const numeric = feature()
  const choices = [['series', 'Line plot']]
  if (!numeric) choices.push(['area', 'Stacked area plot'])
  if ($('mode').value === 'bins')
    choices.push(['bars', numeric ? 'Bar plot' : 'Stacked bar plot'])
  const menu = $('display')
  options(menu, choices)
  menu.value = choices.some(([value]) => value === preferred)
    ? preferred
    : 'series'
  menu.disabled = choices.length === 1
}

function updateRankScale() {
  const allowed = $('display').value === 'series' && !feature()
  for (const id of ['scale', 'categoryScale']) {
    const menu = $(id)
    const option = menu.querySelector('option[value="rank"]')
    if (allowed && !option) menu.add(new Option('Rank', 'rank'))
    if (!allowed && option) {
      if (menu.value === 'rank') menu.value = id === 'scale' ? 'raw' : 'all'
      option.remove()
    }
  }
}
function setGeographicParents() {
  const by = group()
  const show = by === 'country' || by === 'subregion'
  $('geoParentLabel').hidden = !show
  const menu = $('geoParent')
  menu.replaceChildren(new Option('All regions', ''))
  if (!show) return
  const regions = new Map()
  for (const key of rank) {
    const origin = idx.geography[by].get(key)
    if (!origin) continue
    if (!regions.has(origin.region)) regions.set(origin.region, new Set())
    regions.get(origin.region).add(origin.subregion)
  }
  for (const region of [...regions.keys()].sort()) {
    menu.add(new Option(region, region))
    if (by === 'country') {
      const branch = document.createElement('optgroup')
      branch.label = region + ' · subregions'
      for (const subregion of [...regions.get(region)].sort()) {
        branch.append(new Option(subregion, 'sub:' + subregion))
      }
      menu.append(branch)
    }
  }
}
function rankedInBranch() {
  const parent = $('geoParent').value
  if (!parent || $('geoParentLabel').hidden) return rank
  const sub = parent.startsWith('sub:')
  return rank.filter((key) => {
    const origin = idx.geography[group()].get(key)
    return (
      origin &&
      (sub ? origin.subregion === parent.slice(4) : origin.region === parent)
    )
  })
}
function resetGroup(redraw = true) {
  updateChartMenu(feature() ? 'series' : 'area')
  if (category()) {
    $('categoryScale').value = 'all'
    rank = rankedCategories(d, Number(group().slice(2)))
    selected = new Set(rank)
    $('presetNote').textContent = 'Ranked by measured plays across the archive.'
  } else if (!feature()) {
    $('scale').value = 'selected'
    rank = seriesRanks(d, idx, group())
    $('presetNote').textContent = idx.eligibleGenres[Number(group()) - 1]
      ? 'Ranked by archive minutes. Top picks include “(broadly)” genres and skip unclassified or missing tags.'
      : 'Ranked by listening minutes across the archive.'
    selected = new Set(topSeries(rank, idx, group(), 5))
  }
  setGeographicParents()
  $('seriesSearch').value = ''
  $('picker').open = false
  if (redraw) renderTimeline()
}
function renderPicker() {
  const q = $('seriesSearch').value.trim().toLowerCase()
  const list = rankedInBranch()
    .filter((k) => named(k).toLowerCase().includes(q))
    .slice(0, 75)
  $('seriesList').replaceChildren(
    ...list.map((k) => {
      const row = document.createElement('label'),
        input = document.createElement('input')
      input.type = 'checkbox'
      input.checked = selected.has(k)
      input.disabled = !input.checked && !category() && selected.size >= 20
      input.onchange = () => {
        if (input.checked) selected.add(k)
        else selected.delete(k)
        renderTimeline()
      }
      row.append(input, document.createTextNode(named(k)))
      return row
    }),
  )
  if (!list.length) $('seriesList').textContent = 'No matching series.'
}
function renderTimeline() {
  $('timelineActions').disabled = true
  const f = feature(),
    bins = $('mode').value === 'bins',
    stat = $('stat').value
  if (!$('display').value) $('display').value = 'series'
  updateRankScale()
  const cat = category()
  $('scaleLabel').hidden = f || cat
  $('categoryScaleLabel').hidden = !cat
  $('metricLabel').hidden = f || cat
  $('statLabel').hidden = !f
  $('seriesTools').hidden = f
  $('thresholdLabel').hidden = f || cat || $('metric').value !== 'streams'
  const start = monthNum($('from').value),
    end = monthNum($('to').value)
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start > end ||
    start < 0 ||
    end >= idx.months.length
  ) {
    $('chart').textContent =
      'Choose a date range inside your archive with the start before the end.'
    $('chartExplain').textContent = ''
    $('coverage').textContent = ''
    $('readout').textContent = ''
    lastChart = null
    return
  }
  const cutoff = Number($('threshold').value)
  if (
    !f &&
    !cat &&
    $('metric').value === 'streams' &&
    (!Number.isFinite(cutoff) || cutoff < 0 || !$('threshold').value)
  ) {
    $('chart').textContent = 'Enter a nonnegative stream threshold.'
    $('readout').textContent = ''
    lastChart = null
    return
  }
  const res = timeline(d, idx, {
    by: group(),
    scale: currentScale(),
    start,
    end,
    metric: $('metric').value,
    width: Number($('window').value),
    threshold: cutoff,
    mode: $('mode').value,
    selected,
    stat,
  })
  const title = f
    ? named('feature')
    : cat
      ? label(featureName()) +
        (currentScale() === 'raw' ? ' · measured plays' : '')
      : $('metric').value === 'minutes'
        ? 'Minutes listened'
        : 'Streams above ' + format(cutoff, 2) + ' seconds'
  const scale = currentScale()
  $('chartTitle').textContent =
    f || scale === 'raw'
      ? title
      : title +
        ' · ' +
        (scale === 'all'
          ? cat
            ? '% of measured plays'
            : '% of all listening'
          : '% of selected series')
  $('chartExplain').textContent = f
    ? stat === 'median'
      ? 'Median with a 25th–75th percentile band.'
      : stat === 'variance'
        ? 'Mean with a literal ± population variance band. Variance uses squared feature units.'
        : 'Mean with a ±1 population standard deviation band. Inspect a point for its variance.'
    : bins
      ? 'Totals in non-overlapping calendar bins.'
      : 'Average per calendar month in each trailing window.'
  if (cat)
    $('chartExplain').textContent =
      (bins
        ? 'Plays per category in each bin.'
        : 'Plays per category in each trailing window.') +
      (scale === 'raw' && !bins ? ' Counts are monthly averages.' : '')
  if (f && featureName() === 'duration_ms')
    $('chartExplain').textContent +=
      ' Duration is measured in minutes. The band stops at zero.'
  if (!f && $('display').value !== 'series')
    $('chartExplain').textContent += ' The stack totals the selected series.'
  if (!f && scale === 'all')
    $('chartExplain').textContent += cat
      ? ' Each share uses plays with a known category.'
      : ' Each share uses all matching listening in the period.'
  if (!f && scale === 'selected')
    $('chartExplain').textContent +=
      ' Selected series sum to 100% in each period with listening.'
  if (scale === 'rank' && !f) {
    $('chartTitle').textContent =
      'Rank by ' + (cat ? 'measured plays' : title.toLowerCase())
    $('chartExplain').textContent =
      'Each selected series is ranked against all series with qualifying listening in the period. Ties share a rank. Ranks below the top ten and periods without a signal share the bottom row.'
  }
  const keys = f ? ['feature'] : [...selected]
  drawChart(res.points, keys, f)
  $('coverage').textContent =
    f || cat
      ? format(res.matched) +
        ' of ' +
        format(res.total) +
        ' plays have this feature in the selected dates. Each play has equal weight.'
      : group() === 'artist' || group() === 'album'
        ? 'Ranked by listening time across the archive. Choose up to twenty series.'
        : 'Genre shares sum to one play across distinct paths. Choose up to twenty series.'
  if (isGeography(group())) {
    const c = idx.originCoverage
    $('coverage').textContent =
      'Origin is documented for ' +
      format(c.known) +
      ' of ' +
      format(c.artists) +
      ' album artists, covering ' +
      format(c.percent, 1) +
      '% of archive minutes. Unknown is available in Choose series.'
  }
  if (!f) {
    $('legend').replaceChildren(
      ...keys.map((k, i) => {
        const b = document.createElement('button')
        b.title = 'Remove ' + named(k)
        b.setAttribute('aria-label', b.title)
        b.innerHTML =
          '<svg width="22" height="12" aria-hidden="true"><path d="M1 6h20" fill="none" stroke="' +
          colors[i] +
          '" stroke-width="3.5" stroke-dasharray="' +
          dashes[i] +
          '"/></svg>' +
          esc(named(k)) +
          ' ×'
        b.onclick = () => {
          selected.delete(k)
          renderTimeline()
        }
        return b
      }),
    )
    renderPicker()
  }
}
function drawChart(points, keys, f, activeIndex = points.length - 1) {
  const area = !f && $('display').value === 'area'
  const binned = $('mode').value === 'bins',
    bars = $('display').value === 'bars' && binned
  const W = Math.max(
      200,
      Math.round($('chart').getBoundingClientRect().width) || 1060,
    ),
    H = area ? 360 : 300,
    L = !f && currentScale() === 'rank' ? 114 : W < 500 ? 48 : 72,
    R = 20,
    T = 18,
    B = 40,
    pw = W - L - R,
    ph = H - T - B
  const all = points.flatMap((p) =>
    keys.map((k) => p.values.get(k)).filter(Boolean),
  )
  if (!all.length) {
    $('chart').innerHTML =
      '<p class="empty">' +
      (f
        ? 'No measured plays in this range.'
        : 'Choose a series below to draw the timeline.') +
      '</p>'
    $('readout').textContent = ''
    lastChart = null
    return
  }
  let low = Math.min(0, ...all.map((v) => v.lo ?? v.y)),
    high = Math.max(0, ...all.map((v) => v.hi ?? v.y))
  const layers = !f && (area || bars) ? stackLayers(points, keys) : []
  if (layers.length) high = Math.max(0, ...layers.at(-1).map((p) => p.upper))
  const ranking = !f && currentScale() === 'rank'
  if (ranking) {
    low = 1
    high = 11
  }
  const percentage = !f && ['all', 'selected'].includes(currentScale())
  if (percentage) high = 100
  if (high === low) high = low + 1
  const x = (i) =>
      binned
        ? L + ((i + 0.5) * pw) / points.length
        : points.length === 1
          ? L + pw / 2
          : L + (i * pw) / (points.length - 1),
    y = (v) => T + ((ranking ? v - low : high - v) / (high - low)) * ph
  const fmt = (v) =>
    Math.abs(v) >= 10000
      ? format(v / 1000, 1) + 'k'
      : format(v, Math.abs(high - low) < 10 ? 2 : 1)
  let svg = ''
  const intervals = ranking ? 10 : 4
  for (let j = 0; j <= intervals; j++) {
    const n = low + ((high - low) * j) / intervals
    svg +=
      '<path d="M' +
      L +
      ' ' +
      y(n) +
      'h' +
      pw +
      '" stroke="#dce3d9" stroke-dasharray="3 4"/><text x="' +
      (L - 12) +
      '" y="' +
      (y(n) + 5) +
      '" text-anchor="end" font-size="14" fill="#53675e">' +
      (ranking ? (n === 11 ? '&gt;10 / no signal' : '#' + n) : fmt(n)) +
      (percentage ? '%' : '') +
      '</text>'
  }
  const tickCount = Math.min(
    points.length,
    Math.max(2, Math.min(7, Math.floor(pw / 84))),
  )
  const ticks = Array.from(
    new Set(
      Array.from({ length: tickCount }, (_, i) =>
        Math.round((i * (points.length - 1)) / Math.max(1, tickCount - 1)),
      ),
    ),
  )
  for (const i of ticks) {
    svg +=
      '<text x="' +
      x(i) +
      '" y="' +
      (H - 12) +
      '" text-anchor="' +
      (i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle') +
      '" fill="#53675e" font-size="14">' +
      date(points[i].last) +
      '</text>'
  }
  const bands = layers.map((layer) =>
    bandGeometry(layer, x, y, L, L + pw, binned),
  )
  keys.forEach((k, ki) => {
    if (area) {
      const band = bands[ki]
      svg +=
        '<polygon class="stack-area" points="' +
        bandPolygon(band) +
        '" fill="' +
        colors[ki] +
        '" stroke="#fff" stroke-width=".8"><title>' +
        esc(named(k)) +
        '</title></polygon>'
      return
    }
    if (bars) {
      const width = (pw / points.length) * 0.82
      points.forEach((p, i) => {
        const value = p.values.get(k)
        if (!value) return
        const { lower, upper } = f
          ? { lower: 0, upper: value.y }
          : layers[ki][i]
        const left = x(i) - width / 2
        svg +=
          '<rect class="bin-bar" x="' +
          left +
          '" width="' +
          width +
          '" y="' +
          Math.min(y(lower), y(upper)) +
          '" height="' +
          Math.abs(y(lower) - y(upper)) +
          '" fill="' +
          colors[ki] +
          '" stroke="white" stroke-width=".45"/>'
        if (f) {
          svg +=
            '<rect class="bin-spread" x="' +
            left +
            '" width="' +
            width +
            '" y="' +
            y(value.hi) +
            '" height="' +
            (y(value.lo) - y(value.hi)) +
            '" fill="#56B4E9" opacity=".36"/>'
          svg +=
            '<path d="M' +
            x(i) +
            ' ' +
            y(value.hi) +
            'V' +
            y(value.lo) +
            ' M' +
            left +
            ' ' +
            y(value.y) +
            'h' +
            width +
            '" stroke="#1a3750" fill="none"/>'
        }
      })
      return
    }
    let run = []
    const flush = () => {
      if (!run.length) return
      const line = run.map(([i, v]) => [x(i), y(v.y)].join(',')).join(' ')
      if (f) {
        const first = run[0][0],
          last = run.at(-1)[0]
        const pad = first === last ? 2 : 0
        const left = points.length === 1 ? L : Math.max(L, x(first) - pad)
        const right =
          points.length === 1 ? L + pw : Math.min(L + pw, x(last) + pad)
        const spread = bandGeometry(
          run.map(([, v]) => ({ lower: v.lo, upper: v.hi })),
          (i) => x(run[i][0]),
          y,
          left,
          right,
          false,
        )
        svg +=
          '<polygon class="feature-spread" points="' +
          bandPolygon(spread) +
          '" fill="#56B4E9" opacity=".32"/>'
      }
      svg +=
        '<polyline fill="none" stroke-dasharray="' +
        dashes[ki] +
        '" stroke="' +
        colors[ki] +
        '" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" points="' +
        line +
        '"/>'
      if (run.length === 1) {
        const [i, v] = run[0]
        if (f)
          svg +=
            '<line x1="' +
            x(i) +
            '" x2="' +
            x(i) +
            '" y1="' +
            y(v.lo) +
            '" y2="' +
            y(v.hi) +
            '" stroke="#56B4E9" stroke-width="7"/>'
        svg +=
          '<circle r="3.5" cx="' +
          x(i) +
          '" cy="' +
          y(v.y) +
          '" fill="' +
          colors[ki] +
          '"/>'
      }
      run = []
    }
    points.forEach((p, i) => {
      const v = p.values.get(k)
      if (v) run.push([i, v])
      else flush()
    })
    flush()
  })
  svg +=
    '<line id="cursor" stroke="#4f6254" stroke-dasharray="3 3" y1="' +
    T +
    '" y2="' +
    (H - B) +
    '"/>'
  $('chart').innerHTML =
    '<svg viewBox="0 0 ' +
    W +
    ' ' +
    H +
    '" role="img" aria-label="' +
    esc($('chartTitle').textContent) +
    '">' +
    svg +
    '</svg>'
  if (area)
    labelBands($('chart').firstElementChild, bands, keys.map(named), colors, {
      left: L,
      right: L + pw,
      top: T,
      bottom: H - B,
    })
  $('timelineActions').disabled = false
  lastChart = { points, keys, f, x, width: W, low, high, ranking, index: null }
  const inspect = (e) => {
    if (!lastChart) return
    const rect = $('chart').firstElementChild.getBoundingClientRect()
    const fraction = (((e.clientX - rect.left) / rect.width) * W - L) / pw
    selectPoint(
      binned
        ? Math.floor(fraction * points.length)
        : Math.round(fraction * (points.length - 1)),
    )
  }
  $('chart').onpointermove = inspect
  $('chart').onpointerdown = inspect
  selectPoint(activeIndex)
}
function selectPoint(i) {
  if (!lastChart) return
  const { points, keys, x } = lastChart
  i = Math.max(0, Math.min(points.length - 1, i))
  if (lastChart.index === i) return
  lastChart.index = i
  const p = points[i],
    cursor = $('cursor')
  cursor.setAttribute('x1', x(i))
  cursor.setAttribute('x2', x(i))
  const period =
    p.first === p.last ? date(p.last) : date(p.first) + ' – ' + date(p.last)
  const title = '<strong>' + esc(period) + '</strong>'
  const rail = (inside, description) =>
    '<div class="slice-bar" role="img" aria-label="' +
    esc(description) +
    '">' +
    inside +
    '</div>'
  if (lastChart.f) {
    const v = p.values.get('feature')
    if (!v) {
      $('readout').innerHTML = title + ' · No measured plays'
      return
    }
    const { low, high } = lastChart
    const pct = (n) =>
      Math.max(0, Math.min(100, ((n - low) / (high - low)) * 100))
    const detail =
      named('feature') +
      ' ' +
      format(v.y, 3) +
      ' · band ' +
      format(v.lo, 3) +
      ' to ' +
      format(v.hi, 3) +
      (featureName() === 'duration_ms' ? ' min' : '') +
      ' · variance ' +
      format(v.variance, 4) +
      (featureName() === 'duration_ms' ? ' min²' : '') +
      ' · ' +
      format(v.n) +
      ' plays'
    const interval =
      '<span class="slice-interval" style="left:' +
      pct(v.lo) +
      '%;width:' +
      (pct(v.hi) - pct(v.lo)) +
      '%"></span><span class="slice-marker" style="left:' +
      pct(v.y) +
      '%"></span>'
    $('readout').innerHTML =
      title +
      ' · ' +
      esc(detail) +
      rail(interval, detail) +
      '<div class="slice-axis"><span>' +
      format(low, 2) +
      '</span><span>' +
      format(high, 2) +
      '</span></div>'
    return
  }
  const onlySelected = currentScale() === 'selected'
  const denominator = onlySelected ? p.selectedVolume : p.volume
  const entries = keys.map((k, index) => ({
    name:
      currentScale() === 'rank'
        ? named(k) +
          ' · ' +
          (p.values.get(k).rank === null
            ? 'no signal'
            : '#' + p.values.get(k).rank)
        : named(k),
    amount: p.values.get(k).amount,
    color: colors[index],
  }))
  const remainder = p.volume - p.selectedVolume
  if (!onlySelected && remainder > Math.max(p.volume * 1e-12, 0))
    entries.push({
      name: category() ? 'Other measured categories' : 'Other listening',
      amount: remainder,
      color: '#c5c9cb',
    })
  const unit = category()
    ? 'plays'
    : $('metric').value === 'minutes'
      ? 'min'
      : 'streams'
  const description = onlySelected
    ? 'Share of selected series'
    : category()
      ? 'Share of measured plays'
      : 'Share of all listening'
  const heading =
    title +
    ' · ' +
    description +
    ' · ' +
    format(denominator, 1) +
    ' ' +
    unit +
    ($('mode').value === 'rolling' ? ' per month' : '')
  if (!denominator) {
    $('readout').innerHTML =
      heading +
      (currentScale() === 'rank' ? ' · No signal for any series.' : '') +
      rail('', 'No qualifying listening in this period')
    return
  }
  const bar = [],
    details = []
  for (const { name, amount, color } of entries) {
    const share = (amount / denominator) * 100,
      percent = format(share, 1) + '%'
    const info = name + ' · ' + format(amount, 1) + ' ' + unit + ' · ' + percent
    if (share > 0)
      bar.push(
        '<span class="slice-segment" style="width:' +
          share +
          '%;background:' +
          color +
          ';color:' +
          labelInk(color) +
          '" title="' +
          esc(info) +
          '">' +
          (share >= 12 ? percent : '') +
          '</span>',
      )
    details.push(
      '<span class="slice-item"><i style="background:' +
        color +
        '"></i>' +
        esc(info) +
        '</span>',
    )
  }
  $('readout').innerHTML =
    heading +
    rail(bar.join(''), description + ' for ' + period) +
    '<div class="slice-details">' +
    details.join('') +
    '</div>'
}
const overviewCache = new Map()
function renderOverview(basis) {
  let cached = overviewCache.get(basis)
  if (!cached) {
    const ranked = idx.artistMinutes
      .map((v, i) => i)
      .filter((i) => idx.artistMinutes[i] > 0)
      .sort((a, b) => idx.artistMinutes[b] - idx.artistMinutes[a])
    const eligible = ranked.filter((i) =>
      basis === 'credit'
        ? mi.credits[i].size
        : basis === 'genre'
          ? mi.tags[i].size
          : mi.stats[i],
    )
    const included = new Set(eligible.slice(0, basis === 'credit' ? 40 : 60))
    if (basis === 'credit') {
      for (const id of [...included]) {
        const best = neighbors(d, mi, id, basis, 1)[0]
        if (best && included.size < 65) included.add(best.other)
      }
    }
    const links = new Map()
    for (const id of included) {
      const top = neighbors(
        d,
        mi,
        id,
        basis,
        basis === 'credit' ? mi.credits[id].size : 3,
        included,
      )
        .filter((e) => included.has(e.other))
        .slice(0, 3)
      for (const e of top) {
        const a = Math.min(id, e.other),
          b = Math.max(id, e.other)
        links.set(a + '/' + b, {
          a,
          b,
          weight:
            basis === 'credit'
              ? Math.min(1, 0.35 + Math.log1p(e.score) / 4)
              : e.score,
        })
      }
    }
    const edges = [...links.values()]
    cached = { ...layoutOverview([...included], edges), edges }
    overviewCache.set(basis, cached)
  }
  const { nodes, byId, edges } = cached
  $('mapTitle').textContent = 'Archive overview'
  $('connectionHeading').textContent = 'Explore an artist'
  $('artistSearch').value = ''
  $('artistSearch').placeholder = 'Find any artist…'
  $('mapNote').textContent =
    (basis === 'credit'
      ? 'The overview starts with 40 frequently played artists with co-credits and adds their closest collaborators.'
      : 'The overview connects up to 60 of your most-played artists with measurements, using each artist’s three closest matches.') +
    ' Larger circles indicate more listening time. Select an artist to explore their full neighborhood.'
  $('connections').replaceChildren()
  if (!nodes.length) {
    $('network').textContent = 'No measured artists for this connection type.'
    return
  }
  const lines = edges
    .map((e) => {
      const a = byId.get(e.a),
        b = byId.get(e.b)
      return (
        '<line x1="' +
        a.x +
        '" y1="' +
        a.y +
        '" x2="' +
        b.x +
        '" y2="' +
        b.y +
        '" stroke="#95ac95" stroke-opacity=".6" stroke-width="' +
        (0.6 + 2 * e.weight) +
        '"/>'
      )
    })
    .join('')
  const labelBoxes = []
  const marks = nodes
    .map(({ id, x, y }, i) => {
      const name = d.artists[id][0],
        minutes = idx.artistMinutes[id],
        size =
          4 +
          12 * Math.sqrt(minutes / Math.max(1, idx.artistMinutes[nodes[0].id]))
      const title = esc(name + ' · ' + format(minutes) + ' min')
      const color = colors[i < 10 ? 0 : 4]
      const labelText = name.length > 22 ? name.slice(0, 21) + '…' : name
      const length = labelText.length * 7.2,
        lx = Math.max(3, Math.min(705 - length, x - length / 2)),
        ly = y - size - 5
      const box = [lx, ly - 13, lx + length, ly + 2]
      const show =
        i < 14 &&
        !labelBoxes.some(
          ([l, t, r, b]) =>
            box[0] < r && box[2] > l && box[1] < b && box[3] > t,
        )
      if (show) labelBoxes.push(box)
      return (
        '<g class="node" data-artist="' +
        id +
        '" role="button" tabindex="0" aria-label="' +
        title +
        '"><title>' +
        title +
        '</title><circle cx="' +
        x +
        '" cy="' +
        y +
        '" r="' +
        size +
        '" fill="' +
        color +
        '"/>' +
        (show
          ? '<text x="' +
            lx +
            '" y="' +
            ly +
            '" font-size="13" fill="#16372a" stroke="white" stroke-width="3" paint-order="stroke">' +
            esc(labelText) +
            '</text>'
          : '') +
        '</g>'
      )
    })
    .join('')
  $('network').innerHTML =
    '<svg viewBox="0 0 710 480" aria-label="Artist network overview">' +
    lines +
    marks +
    '</svg>'
  for (const n of nodes.slice(0, 10)) {
    const b = document.createElement('button')
    b.className = 'conn'
    b.innerHTML =
      esc(d.artists[n.id][0]) +
      '<span>' +
      format(idx.artistMinutes[n.id]) +
      ' min</span>'
    b.onclick = () => focusArtist(n.id)
    $('connections').append(b)
  }
  bindMapNodes()
}
function showOrigin(origin) {
  const el = $('mapOrigin')
  if (!origin) {
    el.textContent = 'Country of origin · Unknown'
    return
  }
  const country = countryName(origin.country)
  const place =
    origin.place &&
    origin.place !== country &&
    origin.place !== origin.countryName
      ? origin.place + ', ' + country
      : country
  const kind = origin.kind === 'formation' ? 'Formed in' : 'Born in'
  el.replaceChildren(document.createTextNode(kind + ' ' + place))
  const path = document.createElement('small')
  path.className = 'origin-path'
  path.textContent = [origin.region, origin.subregion, country].join(' › ')
  if (
    /^https:\/\/(?:musicbrainz\.org|(?:www\.)?wikidata\.org)\//.test(
      origin.source,
    )
  ) {
    const link = document.createElement('a')
    link.href = origin.source
    link.target = '_blank'
    link.rel = 'noreferrer'
    link.textContent = origin.source.includes('musicbrainz.org/')
      ? 'MusicBrainz'
      : 'Wikidata'
    if (origin.method) link.title = origin.method
    el.append(' · ', link)
  }
  el.append(path)
}
function renderMap() {
  $('mapActions').disabled = true
  mi ??= mapIndex(d, idx)
  const basis = $('basis').value,
    count = Number($('neighbors').value),
    name = d.artists[artistId][0]
  const overview = $('mapView').value === 'overview'
  $('mapOrigin').hidden = overview
  if (!overview) showOrigin(d.artists[artistId][2])
  $('neighbors').parentElement.hidden = overview
  $('mapKicker').textContent = $('basis').selectedOptions[0].text.toUpperCase()
  if (overview) {
    renderOverview(basis)
    return
  }
  $('connectionHeading').textContent = 'Connected artists'
  const list = neighbors(d, mi, artistId, basis, count)
  $('artistSearch').value = name
  $('mapTitle').textContent = name
  $('mapKicker').textContent = $('basis').selectedOptions[0].text.toUpperCase()
  $('mapNote').textContent =
    basis === 'genre'
      ? 'Similarity is the fraction of shared source tags among all distinct tags on the two artists.'
      : basis === 'credit'
        ? 'Each connection counts distinct recordings in this archive with both artists in the same catalog credit.'
        : 'Each artist profile averages nine features across distinct measured tracks. Similarity uses standardized feature distances; the center artist has ' +
          format(mi.profileSizes[artistId]) +
          ' measured tracks.'
  $('connections').replaceChildren()
  if (!list.length) {
    $('network').innerHTML =
      '<p class="empty">No documented connections for this artist in this view.</p>'
    $('connections').textContent = 'Try another artist or connection type.'
    return
  }
  const cx = 355,
    cy = 200,
    W = 710,
    H = 410
  const pts = list.map((r, i) => {
    const angle = (2 * Math.PI * i) / list.length - Math.PI / 2
    return {
      ...r,
      x: cx + 225 * Math.cos(angle),
      y: cy + 150 * Math.sin(angle),
    }
  })
  let edges = '',
    nodes = ''
  for (const [i, r] of pts.entries()) {
    const nm = d.artists[r.other][0],
      text = nm.length > 19 ? nm.slice(0, 18) + '…' : nm
    const anchor = r.x > cx + 30 ? 'start' : r.x < cx - 30 ? 'end' : 'middle',
      dx = anchor === 'start' ? 9 : anchor === 'end' ? -9 : 0,
      dy = anchor === 'middle' ? (r.y < cy ? -14 : 24) : 4
    edges +=
      '<line x1="' +
      cx +
      '" y1="' +
      cy +
      '" x2="' +
      r.x +
      '" y2="' +
      r.y +
      '" stroke="#9dab9b" stroke-width="' +
      (1 + (2 * r.score) / pts[0].score) +
      '"/>'
    nodes +=
      '<g class="node" role="button" aria-label="' +
      esc('Center on ' + nm) +
      '" tabindex="0" data-artist="' +
      r.other +
      '"><title>' +
      esc(nm + ' · ' + r.detail) +
      '</title><circle cx="' +
      r.x +
      '" cy="' +
      r.y +
      '" r="8" fill="' +
      colors[i % 5] +
      '"/><text x="' +
      (r.x + dx) +
      '" y="' +
      (r.y + dy) +
      '" text-anchor="' +
      anchor +
      '" font-size="13" fill="#263d30">' +
      esc(text) +
      '</text></g>'
    const b = document.createElement('button')
    b.className = 'conn'
    b.title = r.detail
    b.innerHTML =
      '<span class="conntext"><b>' +
      esc(nm) +
      '</b><small>' +
      esc(r.detail) +
      '</small></span><span>' +
      (basis === 'credit' ? format(r.score) : format(r.score * 100, 0) + '%') +
      '</span>'
    b.onclick = () => focusArtist(r.other)
    $('connections').append(b)
  }
  $('network').innerHTML =
    '<svg viewBox="0 0 ' +
    W +
    ' ' +
    H +
    '" aria-label="Neighborhood of ' +
    esc(name) +
    '">' +
    edges +
    '<circle cx="' +
    cx +
    '" cy="' +
    cy +
    '" r="38" fill="#dfedc4"/><circle cx="' +
    cx +
    '" cy="' +
    cy +
    '" r="18" fill="#245638"/><title>' +
    esc(name) +
    '</title>' +
    nodes +
    '</svg>'
  bindMapNodes()
}
function bindMapNodes() {
  $('mapActions').disabled = false
  $('network')
    .querySelectorAll('[data-artist]')
    .forEach((el) => {
      el.onclick = () => focusArtist(Number(el.dataset.artist))
      el.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          el.click()
        }
      }
    })
}
function focusArtist(id) {
  $('mapView').value = 'artist'
  artistId = id
  renderMap()
}
function artistOptions() {
  const q = $('artistSearch').value.toLowerCase().trim()
  const matches = d.artists
    .map(([name], i) => [name, i])
    .filter(([n]) => n.toLowerCase().includes(q))
    .sort((a, b) => idx.artistMinutes[b[1]] - idx.artistMinutes[a[1]])
    .slice(0, 60)
  options(
    $('artistNames'),
    matches.map(([n]) => [n, n]),
  )
}
function renderTags() {
  const q = $('tagSearch').value.toLowerCase().trim(),
    rows = d.tags
      .filter((r) => r.some((v) => v.toLowerCase().includes(q)))
      .sort(
        (a, b) =>
          a[1].localeCompare(b[1]) ||
          a[2].localeCompare(b[2]) ||
          a[3].localeCompare(b[3]),
      )
  $('indexCount').textContent = format(rows.length) + ' source tags'
  $('tagRows').innerHTML = rows
    .map(
      ([t, c, f, v]) =>
        '<tr>' +
        [c, f, v, t].map((s) => '<td>' + esc(s) + '</td>').join('') +
        '</tr>',
    )
    .join('')
}
const timelineFields = [
  'mode',
  'window',
  'metric',
  'threshold',
  'stat',
  'scale',
  'categoryScale',
  'display',
  'from',
  'to',
  'geoParent',
]
const mapFields = ['mapView', 'basis', 'neighbors']
function stableSeries(key) {
  if (group() === 'artist') return d.artists[Number(key)][0]
  if (group() === 'album') {
    const [title, artist] = d.albums[Number(key)]
    return JSON.stringify([title, d.artists[artist][0]])
  }
  return key
}
function capturePlot(page) {
  if (page === 'studies') return studyViews.capture()
  const fields = page === 'map' ? mapFields : timelineFields
  const settings = Object.fromEntries(fields.map((id) => [id, $(id).value]))
  if (page === 'map')
    return {
      page,
      settings,
      artist: d.artists[artistId][0],
      summary:
        $('mapTitle').textContent + ' · ' + $('basis').selectedOptions[0].text,
    }
  return {
    page,
    settings,
    by: group(),
    feature: featureName(),
    series: feature() ? [] : [...selected].map(stableSeries),
    period: iso(lastChart.points[lastChart.index].last),
    summary:
      $('group').selectedOptions[0].text +
      ' · ' +
      $('window').selectedOptions[0].text +
      ' · ' +
      $('from').value +
      ' – ' +
      $('to').value,
  }
}
function applyField(id, value) {
  const el = $(id)
  if (
    el.tagName === 'SELECT' &&
    ![...el.options].some((o) => o.value === value)
  )
    return
  if (el.type === 'month')
    value = value < el.min ? el.min : value > el.max ? el.max : value
  el.value = value
}
function openRankTimeline(settings) {
  if (settings) {
    applyField('group', settings.by)
    resetGroup(false)
    for (const [id, value] of Object.entries({
      mode: settings.mode,
      window: settings.width,
      metric: settings.metric,
      threshold: settings.seconds,
      from: settings.first,
      to: settings.last,
    }))
      applyField(id, value)
    selected = new Set(topSeries(rank, idx, group(), Number(settings.top) || 5))
    if (
      settings.active &&
      rank.includes(settings.active) &&
      !selected.has(settings.active)
    ) {
      if (selected.size >= 20) selected.delete([...selected].at(-1))
      selected.add(settings.active)
    }
  } else if (feature()) {
    $('group').value = '1'
    resetGroup(false)
  }
  updateChartMenu('series')
  updateRankScale()
  $(category() ? 'categoryScale' : 'scale').value = 'rank'
  window.history.replaceState(null, '', '#timeline')
  route()
  renderTimeline()
  if (settings && lastChart)
    selectPoint(Math.min(settings.cursor ?? 0, lastChart.points.length - 1))
}
async function openFavorite(preset) {
  const { page, settings } = preset
  if (page === 'studies' && preset.study === 'ranks')
    return openRankTimeline(settings)
  if (page === 'studies' && Object.hasOwn(studies, preset.study)) {
    location.hash = preset.study
    route()
    const api = await studyViews.show(preset.study)
    if (api && location.hash === '#' + preset.study) api.restore(settings)
    return
  }
  if (page === 'map') {
    const center = d.artists.findIndex(([name]) => name === preset.artist)
    if (settings.mapView === 'artist' && center < 0) {
      notice('The saved artist is missing from this archive.')
      return
    }
    for (const id of mapFields) applyField(id, settings[id])
    if (center >= 0) artistId = center
  } else {
    const by = preset.feature
      ? 'f:' + d.featureNames.indexOf(preset.feature)
      : preset.by
    if (![...$('group').options].some((o) => o.value === by)) {
      notice('The saved grouping is missing from this archive.')
      return
    }
    $('group').value = by
    applyField('mode', settings.mode)
    resetGroup(false)
    for (const id of timelineFields) applyField(id, settings[id])
    updateChartMenu(settings.display)
    updateRankScale()
    applyField('scale', settings.scale)
    applyField('categoryScale', settings.categoryScale)
    if (!feature()) {
      const current = new Map(rank.map((key) => [stableSeries(key), key]))
      selected = new Set(
        preset.series
          .filter((key) => current.has(key))
          .map((key) => current.get(key)),
      )
    }
  }
  location.hash = page
  route()
  if (page === 'timeline') {
    renderTimeline()
    const point = lastChart?.points.findIndex(
      (p) => p.last === monthNum(preset.period),
    )
    if (point >= 0) selectPoint(point)
  }
}
function route() {
  notice('')
  const hash = location.hash.slice(1)
  if (hash === 'ranks') return openRankTimeline()
  const study = Object.hasOwn(studies, hash)
  const page = study
    ? 'studies'
    : ['map', 'genres', 'favorites'].includes(hash)
      ? hash
      : 'timeline'
  const pages = {
    studies: study ? studies[hash] : [],
    timeline: [
      'Listening timeline',
      'Trace the artists, genres and sounds that shaped your listening.',
    ],
    map: ['Artist map', 'Explore how the artists in your archive connect.'],
    favorites: [
      'Favorites',
      'Your saved plot presets are stored in this browser.',
    ],
    genres: [
      'Genre index',
      'Explore the three-level classification behind your listening history.',
    ],
  }
  for (const key of Object.keys(pages)) $(key).hidden = key !== page
  document.querySelectorAll('nav a').forEach((a) => {
    if (
      (a.id === 'analysisLink' && study) ||
      a.hash === '#' + (study ? hash : page)
    )
      a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  })
  $('pageTitle').textContent = pages[page][0]
  $('intro').textContent = pages[page][1]
  if (study) studyViews.show(hash)
  if (page === 'map') renderMap()
  if (page === 'genres') renderTags()
  if (page === 'favorites') showFavorites(openFavorite)
}
async function start() {
  d = await loadAsset('archive.json.gz')
  idx = indexArchive(d)
  studyViews = configureStudies({
    d,
    idx,
    date,
    iso,
    monthNum,
    format,
    esc,
    colors,
    loadAsset,
  })
  const heard = new Set(d.tracks.map((t) => t[0]))
  idx.geography = { country: new Map(), subregion: new Map() }
  for (const i of heard) {
    const origin = d.artists[i][2]
    if (origin) {
      idx.geography.country.set(origin.country, origin)
      idx.geography.subregion.set(origin.subregion, origin)
    }
  }
  const documented = [...heard].filter((i) => d.artists[i][2]?.country)
  const totalMinutes = sum(idx.trackMinutes)
  idx.originCoverage = {
    artists: heard.size,
    known: documented.length,
    percent: totalMinutes
      ? (100 * sum(documented.map((i) => idx.artistMinutes[i]))) / totalMinutes
      : 0,
  }
  $('minutes').textContent = format(sum(idx.trackMinutes)) + ' min'
  $('plays').textContent = format(d.music)
  $('artistCount').textContent = format(new Set(d.tracks.map((t) => t[0])).size)
  $('albumCount').textContent = format(d.albums.length)
  $('period').textContent = date(0) + ' — ' + date(idx.months.length - 1)
  options(
    $('window'),
    Array.from({ length: 12 }, (_, i) => [
      i + 1,
      i + 1 + (i === 0 ? ' month' : ' months'),
    ]),
  )
  $('window').value = '3'
  options(
    $('featureOptions'),
    d.featureNames.map((f, i) => ['f:' + i, label(f)]),
  )
  for (const key of ['from', 'to']) {
    const el = $(key)
    el.min = iso(0)
    el.max = iso(idx.months.length - 1)
    el.value = key === 'from' ? el.min : el.max
  }
  if (window.ResizeObserver) {
    const observer = new ResizeObserver((entries) => {
      const width = Math.round(entries[0].contentRect.width)
      if (width > 0 && lastChart && width !== lastChart.width) {
        const { points, keys, f, index } = lastChart
        drawChart(points, keys, f, index)
      }
    })
    observer.observe($('chart'))
  }
  configureFavorites(capturePlot)
  window.addEventListener('storage', () => {
    if (location.hash === '#favorites') showFavorites(openFavorite)
  })
  enableCopy($('timelineCopy'), () => $('chart').querySelector('svg'))
  enableCopy($('mapCopy'), () => $('network').querySelector('svg'))
  $('timelineExport').onclick = () =>
    downloadPlot(
      $('chart').querySelector('svg'),
      $('chartTitle').textContent,
      [
        $('group').selectedOptions[0].text,
        $('chartExplain').textContent,
        $('from').value,
        $('to').value,
        ...(feature() ? [] : [...selected].map(named)),
      ].join(' · '),
    )
  $('mapExport').onclick = () =>
    downloadPlot(
      $('network').querySelector('svg'),
      $('mapTitle').textContent,
      $('mapKicker').textContent,
    )
  $('group').onchange = () => {
    const keepRank = lastChart?.ranking && !feature()
    resetGroup(false)
    if (keepRank) {
      updateChartMenu('series')
      updateRankScale()
      $(category() ? 'categoryScale' : 'scale').value = 'rank'
    }
    renderTimeline()
  }
  $('mode').onchange = () => {
    updateChartMenu()
    renderTimeline()
  }
  for (const id of [
    'metric',
    'stat',
    'window',
    'from',
    'to',
    'display',
    'scale',
    'categoryScale',
  ])
    $(id).onchange = renderTimeline
  $('threshold').oninput = renderTimeline
  $('seriesSearch').oninput = renderPicker
  $('geoParent').onchange = () => {
    selected = new Set(topSeries(rankedInBranch(), idx, group(), 5))
    $('seriesSearch').value = ''
    renderTimeline()
  }
  for (const n of [5, 10, 15, 20]) {
    $('top' + n).onclick = () => {
      selected = new Set(topSeries(rankedInBranch(), idx, group(), n))
      $('seriesSearch').value = ''
      renderTimeline()
    }
  }
  $('chart').onkeydown = (e) => {
    if (lastChart && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault()
      selectPoint(lastChart.index + (e.key === 'ArrowRight' ? 1 : -1))
    }
  }
  artistId = idx.artistMinutes.indexOf(Math.max(...idx.artistMinutes))
  $('artistSearch').oninput = () => {
    artistOptions()
    const i = d.artists.findIndex(
      ([n]) => n.toLowerCase() === $('artistSearch').value.toLowerCase(),
    )
    if (i >= 0) focusArtist(i)
  }
  $('artistSearch').onchange = () => {
    const q = $('artistSearch').value.trim().toLowerCase()
    if (!q) return
    const i = d.artists.findIndex(([n]) => n.toLowerCase() === q)
    if (i < 0) {
      $('artistSearch').setCustomValidity('Choose an artist from the archive.')
      $('artistSearch').reportValidity()
      $('artistSearch').setCustomValidity('')
    }
  }
  $('artistSearch').onfocus = () => {
    $('artistSearch').select()
    artistOptions()
  }
  $('mapView').onchange = renderMap
  $('basis').onchange = renderMap
  $('neighbors').onchange = renderMap
  $('tagSearch').oninput = renderTags
  if (d.nomenclatureUrl) {
    $('driveLink').href = d.nomenclatureUrl
    $('driveLink').hidden = false
  }
  const cov = d.coverage || {}
  $('notes').innerHTML =
    '<p>Music plays from the audio and video exports are grouped by UTC calendar month. ' +
    format(d.excluded) +
    ' records without usable music metadata or duration were excluded. Album names are paired with artists.</p><p>Moving averages divide by calendar months available in the selected window, including silent months. Discrete bins start at the selected first month and use totals. Boundary months reflect the export coverage. Stream counts use a strict greater-than threshold.</p><p>Genre paths come from catalog artist tags. Unknown identifies artists without catalog tags. Unclassified preserves descriptive and unresolved tags. ' +
    format(cov.genreArtists || 0) +
    ' exported artists have genre metadata. Audio features use exact track IDs. Missing values leave gaps. Variance is the population variance across measured plays. Pitch class, major/minor mode and time signature show distributions over measured plays. Time signature gives the number of beats per bar. Track duration uses minutes and variance uses minutes squared.</p><p>Country of origin uses the album artist’s documented birthplace for people and formation place for groups. Plays with an unresolved origin count toward Unknown. Each country or territory belongs to one subregion and one region. Artist neighborhoods link to the supporting record. <a href="https://github.com/Ngort/listening-atlas/blob/main/ORIGINS.md" target="_blank" rel="noreferrer">Origin sources, regional boundaries and re-query instructions</a>.</p><p>Catalogs: ' +
    (d.sources || [])
      .filter((s) => /^https:\/\//.test(s.url))
      .map(
        (s) =>
          '<a target="_blank" rel="noreferrer" href="' +
          esc(s.url) +
          '">' +
          esc(s.title) +
          '</a>',
      )
      .join(' · ') +
    '</p>'
  $('status').hidden = true
  $('methods').hidden = false
  resetGroup()
  route()
  window.addEventListener('hashchange', () => {
    route()
    window.scrollTo(0, 0)
  })
}
start().catch((e) => {
  $('status').hidden = false
  $('status').textContent =
    'The archive could not be opened. Reload this page to try again.'
  console.error(e)
})
