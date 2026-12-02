import { differences, summarizePeriod } from './periods.js'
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

export function mountChanges(container, ctx) {
  const { d, idx, esc, format } = ctx
  const end = idx.months.length - 1
  const length = Math.min(12, Math.max(1, Math.floor((end + 1) / 2)))
  const later = Math.max(0, end - length + 1),
    earlier = Math.max(0, later - length)
  const choices = [
    ...genreOptions,
    ['region', 'Origin · region'],
    ['subregion', 'Origin · subregion'],
    ['country', 'Origin · country'],
  ]
  container.innerHTML =
    '<div class="controls">' +
    monthField('a0', 'Earlier · from', ctx, earlier) +
    monthField('a1', 'Earlier · through', ctx, Math.max(0, later - 1)) +
    monthField('b0', 'Later · from', ctx, later) +
    monthField('b1', 'Later · through', ctx, end) +
    field('by', 'Compare', choices) +
    field('metric', 'Measure', metricOptions) +
    thresholdField +
    field('scale', 'Show change in', [
      ['share', 'Share of all listening'],
      ['monthly', 'Average per month'],
    ]) +
    '</div>' +
    '<div class="study-body"><p data-note></p><div data-chart class="study-chart"></div><div data-drill>' +
    '<div class="study-inline"><label>Break down<select data-focus></select></label>' +
    field('detail', 'Show contributions by', [
      ['artist', 'Artist'],
      ['album', 'Album'],
    ]) +
    '</div>' +
    '<div data-contributions></div></div></div>'
  const { values, restore } = controls(container)
  const get = (attr) => container.querySelector('[' + attr + ']')
  const countryNames = new Intl.DisplayNames(['en'], { type: 'region' })
  let focus = null
  function render() {
    const s = values()
    const [af, al, bf, bl] = [s.a0, s.a1, s.b0, s.b1].map(ctx.monthNum)
    get('data-threshold').hidden = s.metric !== 'streams'
    const chart = get('data-chart'),
      drill = get('data-drill'),
      note = get('data-note')
    drill.hidden = true
    chart.replaceChildren()
    if (
      !validPeriod(ctx, af, al) ||
      !validPeriod(ctx, bf, bl) ||
      !thresholdOK(s)
    ) {
      note.textContent =
        'Choose two valid date ranges and a nonnegative stream threshold.'
      return
    }
    const opts = { ...s, seconds: +s.seconds }
    const summarize = (first, last) =>
      summarizePeriod(d, idx, first, last, opts)
    const a = summarize(af, al),
      b = summarize(bf, bl)
    const share = s.scale === 'share'
    const unit = share
      ? 'pp'
      : s.metric === 'minutes'
        ? 'min/month'
        : 'streams/month'
    const amount = (value, signed = false) =>
      (signed && value > 0 ? '+' : '') + format(value, 2)
    if ((share && (!a.total || !b.total)) || (!a.total && !b.total)) {
      note.textContent =
        'There is too little matching listening in these periods to compare them on this scale.'
      return
    }
    const name = (key) =>
      s.by === 'country' && /^[A-Z]{2}$/.test(key) ? countryNames.of(key) : key
    const rows = differences(a, b, 'categories', share)
    if (!rows.some((row) => row.key === focus)) focus = rows[0].key
    const shown = rows.slice(0, 12)
    if (!shown.some((row) => row.key === focus))
      shown.push(rows.find((row) => row.key === focus))
    const max = Math.max(...shown.map((x) => Math.abs(x.delta)), 0.000001)
    const y = (i) => 28 + i * 29,
      zero = 500,
      extent = 192
    note.textContent =
      (share
        ? 'Change in percentage points of all listening. '
        : 'Change in monthly average. ') +
      'Earlier period: ' +
      format(a.total) +
      ' ' +
      (s.metric === 'minutes' ? 'minutes' : 'streams') +
      '. Later period: ' +
      format(b.total) +
      ' ' +
      (s.metric === 'minutes' ? 'minutes' : 'streams') +
      '. The largest absolute changes are shown first. Select a group to see its contributors.'
    chart.innerHTML =
      '<svg viewBox="0 0 800 ' +
      (shown.length * 29 + 22) +
      '" role="group" aria-label="Changes from earlier to later period">' +
      '<line x1="' +
      zero +
      '" x2="' +
      zero +
      '" y1="8" y2="' +
      (y(shown.length - 1) + 10) +
      '" stroke="#70837a"/>' +
      shown
        .map((row, i) => {
          const barWidth = (Math.abs(row.delta) * extent) / max
          const title =
            name(row.key) + ' · ' + amount(row.delta, true) + ' ' + unit
          return (
            '<g data-pick="' +
            i +
            '" tabindex="0" role="button" aria-label="' +
            esc(title) +
            '"><title>' +
            esc(title) +
            '</title>' +
            '<rect width="800" height="26" y="' +
            (y(i) - 18) +
            '" fill="' +
            (focus === row.key ? '#edf3ed' : 'white') +
            '"/>' +
            '<text x="8" y="' +
            y(i) +
            '" font-size="14">' +
            esc(name(row.key)) +
            '</text>' +
            '<line x1="' +
            zero +
            '" x2="' +
            zero +
            '" y1="' +
            (y(i) - 18) +
            '" y2="' +
            (y(i) + 8) +
            '" stroke="#9aac9f"/>' +
            '<rect x="' +
            (row.delta < 0 ? zero - barWidth : zero) +
            '" y="' +
            (y(i) - 12) +
            '" width="' +
            barWidth +
            '" height="13" fill="' +
            (row.delta < 0 ? '#b65327' : '#0072b2') +
            '"/>' +
            '<text x="790" y="' +
            y(i) +
            '" text-anchor="end" font-size="13">' +
            esc(amount(row.delta, true) + ' ' + unit) +
            '</text></g>'
          )
        })
        .join('') +
      '</svg>'
    const select = get('data-focus')
    select.replaceChildren(
      ...rows.map((row) => new Option(name(row.key), row.key)),
    )
    select.value = focus
    const pick = (key) => {
      focus = key
      render()
    }
    for (const mark of chart.querySelectorAll('[data-pick]')) {
      mark.onclick = () => pick(shown[+mark.dataset.pick].key)
      mark.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          mark.onclick()
          select.focus()
        }
      }
    }
    select.onchange = () => pick(select.value)
    opts.focus = focus
    const contributors = differences(
      summarize(af, al),
      summarize(bf, bl),
      'contributors',
      share,
    )
    const allChange = rows.find((row) => row.key === focus).delta
    const displayName = (id) =>
      s.detail === 'album'
        ? d.albums[id][0] + ' · ' + d.artists[d.albums[id][1]][0]
        : d.artists[id][0]
    const list = contributors.slice(0, 12)
    const tableRow = (label, row) =>
      '<tr><th scope="row">' +
      esc(label) +
      '</th><td>' +
      amount(row.before) +
      '</td><td>' +
      amount(row.after) +
      '</td><td>' +
      amount(row.delta, true) +
      '</td></tr>'
    const rest = contributors
      .slice(list.length)
      .reduce(
        (r, v) => ({
          before: r.before + v.before,
          after: r.after + v.after,
          delta: r.delta + v.delta,
        }),
        { before: 0, after: 0, delta: 0 },
      )
    const valueUnit = share ? '%' : unit
    get('data-contributions').innerHTML =
      '<p><strong>' +
      esc(name(focus)) +
      '</strong> · ' +
      esc(amount(allChange, true) + ' ' + unit) +
      '</p>' +
      '<div class="study-table"><table><thead><tr><th>' +
      (s.detail === 'artist' ? 'Artist' : 'Album') +
      '</th><th>Earlier (' +
      valueUnit +
      ')</th><th>Later (' +
      valueUnit +
      ')</th><th>Change (' +
      unit +
      ')</th></tr></thead><tbody>' +
      list.map((row) => tableRow(displayName(row.key), row)).join('') +
      (contributors.length > list.length
        ? tableRow('All remaining contributors', rest)
        : '') +
      '</tbody></table></div>'
    drill.hidden = false
  }
  container.addEventListener('change', (e) => {
    if (e.target.matches('[data-field]')) render()
  })
  render()
  return {
    capture: () => ({ ...values(), focus }),
    restore: (s) => {
      restore(s)
      focus = s.focus
      render()
    },
  }
}
