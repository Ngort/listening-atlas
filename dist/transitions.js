// Directed genre transitions use the full matrix, including genres outside the viewport.
export function transitionTotals(data, first, last) {
  const n = data.genres.length
  const cells = Array.from({ length: n }, () => new Float64Array(n))
  const outgoing = new Float64Array(n),
    incoming = new Float64Array(n),
    coverage = {}
  let total = 0
  for (let month = first; month <= last; month++) {
    for (const [a, b, count] of data.months[month]) {
      cells[a][b] += count
      outgoing[a] += count
      incoming[b] += count
      total += count
    }
    for (const [key, count] of Object.entries(data.coverage[month])) {
      coverage[key] = (coverage[key] || 0) + count
    }
  }
  return { cells, outgoing, incoming, total, coverage }
}

export function transitionMeasures(totals, a, b) {
  const count = totals.cells[a][b]
  const probability = totals.outgoing[a] ? count / totals.outgoing[a] : null
  const baseline = totals.total ? totals.incoming[b] / totals.total : null
  const lift =
    probability !== null && baseline > 0 ? probability / baseline : null
  return { count, probability, baseline, lift }
}

const ns = 'http://www.w3.org/2000/svg'
const metrics = {
  probability: 'Next-genre probability',
  count: 'Weighted transitions',
  lift: 'Lift over destination baseline',
}
const axisGreen = '#17483d'
const neutral = [239, 242, 233]
const green = [20, 104, 82]
const blue = [67, 109, 158]
function ramp(end, fraction) {
  const t = Math.max(0, Math.min(1, fraction))
  return (
    'rgb(' +
    neutral.map((v, i) => Math.round(v + t * (end[i] - v))).join(',') +
    ')'
  )
}
function color(value, metric, maximum) {
  if (value === null) return '#e4e5e2'
  if (metric === 'lift') {
    return value < 1 ? ramp(blue, 1 - value) : ramp(green, Math.log2(value) / 3)
  }
  return ramp(green, Math.sqrt(value / (maximum || 1)))
}
function svgTag(name, attrs = {}, label = '') {
  const tag = document.createElementNS(ns, name)
  for (const [key, value] of Object.entries(attrs)) tag.setAttribute(key, value)
  tag.textContent = label
  return tag
}
function monthBounds(data, ctx) {
  const offset = data.start - ctx.d.start
  return { offset, last: data.months.length - 1 }
}

export async function mountTransitions(container, ctx) {
  const data = await ctx.loadAsset('transitions.json.gz')
  const { offset, last } = monthBounds(data, ctx)
  const names = data.genres
  const number = (n, d = 1) =>
    n.toLocaleString(undefined, { maximumFractionDigits: d })
  const pct = (n) => (n === null ? '—' : number(n * 100, 1) + '%')
  const fmt = (n, metric) =>
    n === null
      ? '—'
      : metric === 'probability'
        ? pct(n)
        : number(n, 2) + (metric === 'lift' ? '×' : '')
  const rangeCaption = (m) => ctx.date(offset + m)
  const esc = ctx.esc
  container.classList.add('tx-view')
  container.innerHTML = `
    <div class="controls">
      <label>Measure<select data-tx="measure"><option value="probability">Next-genre probability</option><option value="count">Weighted transitions</option><option value="lift">Lift over baseline</option></select></label>
      <label>Genres shown<select data-tx="limit"><option value="10">Top 10 + selected genres</option><option value="all">All genres</option></select></label>
      <label>From month<input type="month" data-tx="from"></label>
      <label>Through month<input type="month" data-tx="to"></label>
    </div>
    <div class="plothead"><div><h3>What plays next</h3><p data-tx="subtitle"></p></div></div>
    <div class="tx-layout">
      <div class="tx-plot" tabindex="0" aria-label="Genre transition matrix. Use arrow keys to select a source and destination."><svg role="img" aria-label="Directed genre transition heatmap"></svg></div>
      <aside class="tx-readout">
        <label>From genre<select data-tx="source"></select></label>
        <label>To genre<select data-tx="destination"></select></label>
        <div data-tx="details" aria-live="polite"></div>
      </aside>
    </div>
    <details class="tx-expand"><summary>Matrix values</summary><div class="tx-table"></div></details>
    <details class="tx-expand"><summary>How transitions are counted</summary><p data-tx="method"></p></details>`
  const get = (key) => container.querySelector('[data-tx="' + key + '"]')
  const svg = container.querySelector('svg'),
    plot = container.querySelector('.tx-plot')
  const table = container.querySelector('.tx-table')
  const measure = get('measure'),
    limit = get('limit'),
    from = get('from'),
    to = get('to')
  const source = get('source'),
    destination = get('destination')
  from.min = to.min = from.value = ctx.iso(offset)
  from.max = to.max = to.value = ctx.iso(offset + last)
  for (const select of [source, destination]) {
    select.replaceChildren(
      ...names.map((name, i) => new Option(name, String(i))),
    )
  }
  let firstMonth = 0,
    lastMonth = last,
    totals,
    order,
    visible,
    sourceId,
    destinationId,
    selection
  function readRange(changed) {
    const parse = (element, fallback) => {
      const raw = element.value
      if (!/^\d{4}-\d{2}$/.test(raw)) return fallback
      return Math.min(last, Math.max(0, ctx.monthNum(raw) - offset))
    }
    firstMonth = parse(from, firstMonth)
    lastMonth = parse(to, lastMonth)
    if (firstMonth > lastMonth) {
      if (changed === 'to') firstMonth = lastMonth
      else lastMonth = firstMonth
    }
    from.value = ctx.iso(firstMonth + offset)
    to.value = ctx.iso(lastMonth + offset)
    totals = transitionTotals(data, firstMonth, lastMonth)
    order = names
      .map((_, i) => i)
      .sort(
        (a, b) =>
          totals.outgoing[b] +
            totals.incoming[b] -
            (totals.outgoing[a] + totals.incoming[a]) ||
          names[a].localeCompare(names[b]),
      )
    sourceId ??= order[0]
    destinationId ??= order[0]
    const c = totals.coverage
    get('subtitle').textContent =
      rangeCaption(firstMonth) +
      ' – ' +
      rangeCaption(lastMonth) +
      ' · ' +
      number(c.transitions || 0, 0) +
      ' adjacent plays'
    get('method').textContent =
      `Two consecutive music plays form a transition when the gap from the first play’s end to the next start is at most ${data.gapMinutes} minutes. The destination’s UTC start month sets the date. Replays and skips count. Each play splits equally across its distinct genre paths before they roll up to families. All genres contribute to totals, even when the chart shows only the top ten. Unknown genres retain their share. Next-genre probability divides a cell by its full source-row total. Lift divides that probability by the destination’s overall share. Device start times are used when valid, and other starts are estimated from end time and duration. Non-music entries interrupt the sequence. In this range, ${number(c.uncertainAdjacency || 0, 0)} adjacent pairs had ambiguous ordering, ${number(c.overlap || 0, 0)} overlapped by more than ${data.overlapSeconds} seconds and ${number(c.longGap || 0, 0)} exceeded the session gap. These pairs are excluded.`
    render()
  }
  function selectedInfo() {
    const a = sourceId,
      b = destinationId,
      stats = transitionMeasures(totals, a, b)
    return { ...stats, a, b }
  }
  function showDetails() {
    const { count, probability, baseline, lift, a, b } = selectedInfo()
    source.value = a
    destination.value = b
    const outgoing = order
      .filter((i) => totals.cells[a][i] > 0)
      .sort((x, y) => totals.cells[a][y] - totals.cells[a][x])
      .slice(0, 3)
    const incoming = order
      .filter((i) => totals.cells[i][b] > 0)
      .sort((x, y) => totals.cells[y][b] - totals.cells[x][b])
      .slice(0, 3)
    const rank = (ids, next) =>
      ids
        .map((i) => {
          const weight = next
            ? totals.cells[a][i] / totals.outgoing[a]
            : totals.cells[i][b] / totals.incoming[b]
          return `<li><button type="button" data-${next ? 'next' : 'previous'}="${i}">${esc(names[i])}</button><span>${pct(weight)}</span></li>`
        })
        .join('')
    get('details').innerHTML = `
      <div class="tx-pair"><strong>${fmt(transitionMeasures(totals, a, b)[measure.value], measure.value)}</strong><span>${esc(metrics[measure.value])}</span></div>
      <dl><dt>Weighted count</dt><dd>${fmt(count, 'count')}</dd><dt>Share after ${esc(names[a])}</dt><dd>${pct(probability)}</dd><dt>Overall destination share</dt><dd>${pct(baseline)}</dd><dt>Lift</dt><dd>${fmt(lift, 'lift')}</dd></dl>
      <h4>Most common after ${esc(names[a])}</h4>${outgoing.length ? '<ol>' + rank(outgoing, true) + '</ol>' : '<p>No outgoing transitions.</p>'}
      <h4>Most common before ${esc(names[b])}</h4>${incoming.length ? '<ol>' + rank(incoming, false) + '</ol>' : '<p>No incoming transitions.</p>'}`
  }
  function selectPair(a, b) {
    sourceId = a
    destinationId = b
    if (
      !visible.includes(a) ||
      !visible.includes(b) ||
      (limit.value !== 'all' &&
        visible.some(
          (id) => !order.slice(0, 10).includes(id) && id !== a && id !== b,
        ))
    )
      return render()
    selection.setAttribute(
      'x',
      String(geometry.x + visible.indexOf(b) * geometry.step + 1),
    )
    selection.setAttribute(
      'y',
      String(geometry.y + visible.indexOf(a) * geometry.step + 1),
    )
    showDetails()
  }
  let geometry
  function render() {
    visible =
      limit.value === 'all'
        ? [...order]
        : [...new Set([...order.slice(0, 10), sourceId, destinationId])]
    const metric = measure.value
    const n = visible.length,
      step = n > 12 ? 24 : 35,
      x = 158,
      y = 144,
      size = n * step
    geometry = { x, y, step }
    const width = x + size + 24,
      height = y + size + 82
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
    svg.style.minWidth = (n > 12 ? 610 : 460) + 'px'
    const marks = document.createDocumentFragment()
    const add = (tag, attrs, label) => {
      const e = svgTag(tag, attrs, label)
      marks.append(e)
      return e
    }
    const label = (xx, yy, text, attrs = {}) =>
      add(
        'text',
        { x: xx, y: yy, fill: '#253c34', 'font-size': 13, ...attrs },
        text,
      )
    add(
      'title',
      {},
      metrics[metric] +
        ', ' +
        rangeCaption(firstMonth) +
        ' through ' +
        rangeCaption(lastMonth),
    )
    add(
      'desc',
      {},
      'Rows are current genres. Columns are next genres. The accessible matrix values follow the chart.',
    )
    label(x, 17, 'Next genre', { 'font-weight': 700 })
    label(10, y - 5, 'Current genre', { 'font-weight': 700 })
    svg.setAttribute(
      'aria-label',
      metrics[metric] + '. Select a row and column for details.',
    )
    const max =
      metric === 'probability'
        ? 1
        : Math.max(
            0,
            ...visible.flatMap((a) => visible.map((b) => totals.cells[a][b])),
          )
    for (let i = 0; i < n; i++) {
      const id = visible[i]
      label(x - 8, y + (i + 0.5) * step + 4, names[id], {
        'text-anchor': 'end',
      })
      const tx = x + (i + 0.5) * step,
        ty = y - 9
      label(tx, ty, names[id], { transform: `rotate(-56 ${tx} ${ty})` })
    }
    for (const [i, a] of visible.entries()) {
      for (const [j, b] of visible.entries()) {
        const v = transitionMeasures(totals, a, b)[metric]
        const cell = add('rect', {
          x: x + j * step,
          y: y + i * step,
          width: step - 1,
          height: step - 1,
          rx: 2,
          fill: color(v, metric, max),
          'data-a': a,
          'data-b': b,
        })
        cell.append(
          svgTag(
            'title',
            {},
            names[a] + ' → ' + names[b] + ' · ' + fmt(v, metric),
          ),
        )
      }
    }
    selection = add('rect', {
      x: x + visible.indexOf(destinationId) * step + 1,
      y: y + visible.indexOf(sourceId) * step + 1,
      width: step - 3,
      height: step - 3,
      rx: 2,
      fill: 'none',
      stroke: '#071913',
      'stroke-width': 2.4,
      'pointer-events': 'none',
    })
    const ly = y + size + 18
    const stops =
      metric === 'lift'
        ? [0, 0.5, 1, 2, 4, 8]
        : [0, 0.0625, 0.25, 0.5625, 1].map((p) => p * max)
    const sw = Math.min(54, size / stops.length)
    stops.forEach((v, i) => {
      add('rect', {
        x: x + i * sw,
        y: ly,
        width: sw - 1,
        height: 10,
        fill: color(v, metric, max),
      })
      label(
        x + i * sw,
        ly + 26,
        fmt(v, metric) +
          (metric === 'lift' && i === stops.length - 1 ? '+' : ''),
        { 'font-size': 12 },
      )
    })
    label(
      x,
      ly + 49,
      metric === 'lift' ? '1× = destination’s overall share' : metrics[metric],
      { 'font-size': 12, fill: axisGreen },
    )
    svg.replaceChildren(marks)
    table.innerHTML =
      '<table><caption>' +
      esc(metrics[metric]) +
      '</caption><thead><tr><th scope="col">From / to</th>' +
      visible
        .map((i) => '<th scope="col">' + esc(names[i]) + '</th>')
        .join('') +
      '</tr></thead><tbody>' +
      visible
        .map(
          (a) =>
            '<tr><th scope="row">' +
            esc(names[a]) +
            '</th>' +
            visible
              .map(
                (b) =>
                  '<td>' +
                  fmt(transitionMeasures(totals, a, b)[metric], metric) +
                  '</td>',
              )
              .join('') +
            '</tr>',
        )
        .join('') +
      '</tbody></table>'
    showDetails()
  }
  svg.addEventListener('click', (e) => {
    const cell = e.target.closest('rect[data-a]')
    if (cell) selectPair(Number(cell.dataset.a), Number(cell.dataset.b))
  })
  plot.addEventListener('keydown', (e) => {
    const dir = {
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
    }[e.key]
    if (!dir) return
    e.preventDefault()
    const move = (id, delta) =>
      visible[
        Math.max(0, Math.min(visible.length - 1, visible.indexOf(id) + delta))
      ]
    selectPair(move(sourceId, dir[0]), move(destinationId, dir[1]))
  })
  get('details').addEventListener('click', (e) => {
    const button = e.target.closest('button')
    if (button?.hasAttribute('data-next'))
      selectPair(sourceId, Number(button.dataset.next))
    else if (button?.hasAttribute('data-previous'))
      selectPair(Number(button.dataset.previous), destinationId)
  })
  source.onchange = () => selectPair(Number(source.value), destinationId)
  destination.onchange = () => selectPair(sourceId, Number(destination.value))
  from.onchange = () => readRange('from')
  to.onchange = () => readRange('to')
  measure.onchange = limit.onchange = render
  readRange()
  return {
    capture: () => ({
      from: from.value,
      to: to.value,
      measure: measure.value,
      limit: limit.value,
      source: names[sourceId],
      destination: names[destinationId],
    }),
    restore(settings = {}) {
      if (!settings || typeof settings !== 'object') return
      if (Object.hasOwn(metrics, settings.measure))
        measure.value = settings.measure
      if (['10', 'all'].includes(settings.limit)) limit.value = settings.limit
      if (typeof settings.from === 'string') from.value = settings.from
      if (typeof settings.to === 'string') to.value = settings.to
      if (names.includes(settings.source))
        sourceId = names.indexOf(settings.source)
      if (names.includes(settings.destination))
        destinationId = names.indexOf(settings.destination)
      readRange()
    },
  }
}
