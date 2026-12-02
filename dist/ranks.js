import { rankBins } from './periods.js'
import {
  controls,
  field,
  genreOptions,
  metricOptions,
  monthField,
  thresholdField,
  thresholdOK,
  validPeriod,
} from './period-controls.js'

export function mountRanks(container, ctx) {
  const { idx, d, esc, colors } = ctx
  container.innerHTML =
    '<div class="controls">' +
    field('by', 'Rank genres at', genreOptions) +
    field('metric', 'Rank by', metricOptions) +
    thresholdField +
    field('mode', 'Time grouping', [
      ['bins', 'Discrete bins'],
      ['rolling', 'Trailing window'],
    ]) +
    field(
      'width',
      'Months',
      Array.from({ length: 12 }, (_, i) => [String(i + 1), String(i + 1)]),
    ) +
    field(
      'top',
      'Show ranks',
      [5, 10, 15, 20].map((n) => [String(n), 'Top ' + n]),
    ) +
    monthField('first', 'From', ctx, 0) +
    monthField('last', 'Through', ctx, idx.months.length - 1) +
    '</div>' +
    '<div class="study-body"><p data-rank-note>Rank 1 is at the top. A line breaks when the genre leaves the displayed ranks. Ties share a rank. Unclassified and generic tags are excluded.</p>' +
    '<div class="study-chart" data-chart></div><div data-inspect><div class="study-inline"><label>Highlight genre<select data-highlight></select></label><label>Inspect period<input type="range" data-cursor min="0" step="1"></label></div>' +
    '<p data-period></p><div class="rank-key" data-key></div></div></div>'
  const get = (s) => container.querySelector(s)
  const { values, restore } = controls(container)
  const chart = get('[data-chart]'),
    slider = get('[data-cursor]'),
    highlight = get('[data-highlight]')
  let bins = [],
    names = [],
    series = new Map(),
    active = null
  get('[data-field="width"]').value = '3'
  const period = (p) =>
    p.lo === p.hi ? ctx.date(p.lo) : ctx.date(p.lo) + ' – ' + ctx.date(p.hi)
  function updateInspector() {
    const i = +slider.value,
      bin = bins[i]
    const line = chart.querySelector('[data-marker]')
    if (!bin || !line) return
    line.setAttribute('x1', x(i))
    line.setAttribute('x2', x(i))
    get('[data-period]').textContent = period(bin)
    slider.setAttribute('aria-valuetext', period(bin))
    const key = get('[data-key]')
    key.replaceChildren()
    for (const [name, rank] of bin.ranks) {
      const button = document.createElement('button')
      button.textContent = '#' + rank + ' ' + name
      button.style.borderLeft = '5px solid ' + series.get(name).color
      button.setAttribute('aria-pressed', String(name === active))
      button.onclick = () => {
        active = active === name ? null : name
        highlight.value = active || ''
        draw()
      }
      key.append(button)
    }
    if (!bin.ranks.size) key.textContent = 'No eligible genres in this period.'
  }
  const x = (i) =>
    bins.length === 1 ? 450 : 53 + (i * 791) / (bins.length - 1)
  function draw() {
    const top = +values().top
    const y = (rank) => 24 + ((rank - 1) * 286) / (top - 1)
    let svg = ''
    for (let rank = 1; rank <= top; rank++) {
      svg +=
        '<path d="M45 ' +
        y(rank) +
        'H850" stroke="#e0e6df"/><text x="35" y="' +
        (y(rank) + 4) +
        '" text-anchor="end" font-size="12">' +
        rank +
        '</text>'
    }
    const ticks = new Set(
      Array.from({ length: Math.min(6, bins.length) }, (_, i) =>
        Math.round(
          (i * (bins.length - 1)) / Math.max(1, Math.min(6, bins.length) - 1),
        ),
      ),
    )
    for (const i of ticks)
      svg +=
        '<text x="' +
        x(i) +
        '" y="337" font-size="12" text-anchor="middle">' +
        esc(ctx.date(bins[i].hi)) +
        '</text>'
    for (const name of [
      ...names.filter((n) => n !== active),
      ...(active ? [active] : []),
    ]) {
      const trace = series.get(name)
      if (!trace) continue
      let path = '',
        last = -2,
        points = ''
      for (const [i, rank] of trace.points) {
        path += (last === i - 1 ? 'L' : 'M') + x(i) + ' ' + y(rank) + ' '
        points +=
          '<circle cx="' +
          x(i) +
          '" cy="' +
          y(rank) +
          '" r="2.8"><title>' +
          esc(name + ' · #' + rank + ' · ' + period(bins[i])) +
          '</title></circle>'
        last = i
      }
      svg +=
        '<g data-series="' +
        trace.index +
        '" opacity="' +
        (!active || name === active ? 1 : 0.13) +
        '" fill="' +
        trace.color +
        '"><title>' +
        esc(name) +
        '</title>' +
        '<path d="' +
        path +
        '" stroke="' +
        trace.color +
        '" stroke-width="' +
        (active === name ? 3.5 : 2.2) +
        '" stroke-dasharray="' +
        trace.dash +
        '" fill="none"/>' +
        points +
        '</g>'
    }
    chart.innerHTML =
      '<svg viewBox="0 0 900 350" role="img" aria-label="Genre ranks by period, rank one at the top">' +
      svg +
      '<line data-marker y1="12" y2="314" stroke="#53665a" stroke-dasharray="3 4" pointer-events="none"/></svg>'
    const plot = chart.querySelector('svg')
    plot.onpointermove = (e) => {
      const rect = plot.getBoundingClientRect()
      if (rect.width <= 0) return
      slider.value = Math.max(
        0,
        Math.min(
          bins.length - 1,
          Math.round(
            ((((e.clientX - rect.left) / rect.width) * 900 - 53) *
              (bins.length - 1)) /
              791,
          ),
        ),
      )
      updateInspector()
    }
    plot.onclick = (e) => {
      const mark = e.target.closest('[data-series]')
      if (mark) {
        const name = names[+mark.dataset.series]
        active = active === name ? null : name
        highlight.value = active || ''
        draw()
      }
    }
    updateInspector()
  }
  function render(cursor = null) {
    const s = values(),
      first = ctx.monthNum(s.first),
      last = ctx.monthNum(s.last)
    get('[data-threshold]').hidden = s.metric !== 'streams'
    if (!validPeriod(ctx, first, last) || !thresholdOK(s)) {
      bins = []
      chart.textContent = 'Choose a valid date range and stream threshold.'
      get('[data-inspect]').hidden = true
      return
    }
    bins = rankBins(d, idx, {
      ...s,
      seconds: +s.seconds,
      first,
      last,
      width: +s.width,
      top: +s.top,
    })
    series = new Map()
    for (const [i, bin] of bins.entries()) {
      for (const [name, rank] of bin.ranks) {
        if (!series.has(name)) {
          const index = series.size
          series.set(name, {
            index,
            color: colors[index % colors.length],
            dash: ['', '7 3', '2 3'][Math.floor(index / colors.length) % 3],
            points: [],
          })
        }
        series.get(name).points.push([i, rank])
      }
    }
    if (!series.size) {
      chart.textContent = 'No qualifying, classified genre plays in this range.'
      get('[data-inspect]').hidden = true
      return
    }
    names = [...series.keys()]
    if (!series.has(active)) active = null
    highlight.replaceChildren(
      new Option('All genres', ''),
      ...[...names].sort().map((n) => new Option(n, n)),
    )
    highlight.value = active || ''
    slider.max = bins.length - 1
    slider.value =
      cursor === null
        ? bins.length - 1
        : Math.min(bins.length - 1, Math.max(0, cursor))
    get('[data-inspect]').hidden = false
    draw()
  }
  container.addEventListener('change', (e) => {
    if (e.target.matches('[data-field]')) render()
  })
  highlight.onchange = () => {
    active = highlight.value || null
    draw()
  }
  slider.oninput = updateInspector
  render()
  return {
    capture: () => ({ ...values(), active, cursor: +slider.value }),
    restore: (s) => {
      restore(s)
      active = s.active
      render(s.cursor)
    },
  }
}
