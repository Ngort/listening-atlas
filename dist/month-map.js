const lenses = {
  coarse: 'Coarse genres',
  fine: 'Fine genres',
  artist: 'Artists',
  audio: 'Audio features',
}
const audioNames = { tempo: 'Tempo', loudness: 'Loudness' }
const palette = [
  [47, 91, 135],
  [50, 140, 133],
  [194, 149, 74],
  [180, 78, 55],
]
let mapCounter = 0

function timeColor(fraction) {
  const t = Math.max(0, Math.min(1, fraction)) * (palette.length - 1)
  const i = Math.min(palette.length - 2, Math.floor(t))
  return (
    'rgb(' +
    palette[i]
      .map((c, j) => Math.round(c + (palette[i + 1][j] - c) * (t - i)))
      .join(',') +
    ')'
  )
}

function positionMap(rows, width, height) {
  const coordinates = rows.flatMap((row) => (row?.xy ? [row.xy] : []))
  if (!coordinates.length) return []
  const xs = coordinates.map(([x]) => x),
    ys = coordinates.map(([, y]) => y)
  const xmin = Math.min(...xs),
    xmax = Math.max(...xs)
  const ymin = Math.min(...ys),
    ymax = Math.max(...ys)
  const scale = Math.min(
    (width - 58) / Math.max(1e-8, xmax - xmin),
    (height - 116) / Math.max(1e-8, ymax - ymin),
  )
  return rows.map((row) =>
    row?.xy
      ? [
          width / 2 + (row.xy[0] - (xmin + xmax) / 2) * scale,
          (height - 14) / 2 - (row.xy[1] - (ymin + ymax) / 2) * scale,
        ]
      : null,
  )
}

const clamp = (n, min, max) => Math.min(max, Math.max(min, n))
const audioValue = (key, n, format) =>
  key === 'tempo'
    ? format(n, 1) + ' BPM'
    : key === 'loudness'
      ? format(n, 1) + ' dB'
      : format(n, 2)

export async function mountMonthMap(container, ctx) {
  const data = await ctx.loadAsset('month-map.json.gz')
  if (
    data.schema !== 1 ||
    data.start !== ctx.d.start ||
    data.plays !== ctx.d.music ||
    data.months !== ctx.idx.months.length
  ) {
    throw new Error(
      'The month map was prepared for another archive. Rebuild its derived asset.',
    )
  }
  const { date, iso, monthNum, format, esc } = ctx
  const instance = 'month-umap-' + ++mapCounter
  const root = document.createElement('div')
  root.className = 'month-umap panel'
  root.innerHTML = `
    <div class="controls umap-controls">
      <label>Listening profile<select data-role="profile"></select></label>
      <label>Bin width<select data-role="width"></select></label>
      <label>Find a month<input type="month" data-role="month"></label>
      <label class="umap-check"><input type="checkbox" data-role="connect">Connect in time order</label>
    </div>
    <div class="plothead"><div><h3 data-role="heading"></h3>
      <p>Select a point to compare its listening profile with nearby periods.</p></div></div>
    <div class="mapbody">
      <div class="umap-frame"><svg role="group" tabindex="0" aria-label="Month UMAP. Use left and right arrow keys to select periods in date order."></svg></div>
      <aside class="umap-aside" aria-label="Selected period details">
        <div data-role="detail" aria-live="polite"></div>
        <div data-role="neighbors"></div>
      </aside>
    </div>
    <details class="umap-method footnote"><summary>How to read this map</summary><p data-role="method"></p>
      <p>Each bin starts where the preceding bin ends. Bins begin with the first month in the archive. The last bin can contain fewer months. UMAP places similar profiles near one another. Axes have no units, and each profile and bin width has its own layout. The closest-period list uses distances measured before projection.</p>
    </details>`
  container.replaceChildren(root)
  const find = (key) => root.querySelector('[data-role="' + key + '"]')
  const svg = root.querySelector('svg'),
    frame = root.querySelector('.umap-frame')
  const profileControl = find('profile'),
    widthControl = find('width'),
    jump = find('month'),
    connect = find('connect')
  for (const [key, label] of Object.entries(lenses))
    profileControl.add(new Option(label, key))
  for (let i = 1; i <= 12; i++)
    widthControl.add(new Option(i + (i === 1 ? ' month' : ' months'), i))
  jump.min = iso(0)
  jump.max = iso(data.months - 1)
  let profile = 'coarse',
    width = 1,
    selectedMonth = data.months - 1
  function active() {
    const bin = data.bins[width]
    return {
      periods: bin.periods,
      lens: bin.profiles[profile],
      index: Math.floor(selectedMonth / width),
    }
  }
  const periodText = (p) =>
    p.first === p.last ? date(p.first) : date(p.first) + ' – ' + date(p.last)
  function selectBin(index, maintainFocus = false) {
    const periods = active().periods
    if (!periods[index]) return
    selectedMonth = periods[index].first
    render()
    if (maintainFocus) svg.focus()
  }
  function draw() {
    const { periods, lens, index } = active()
    const w = Math.max(
      300,
      Math.floor(frame.getBoundingClientRect().width) || 700,
    )
    const h = Math.max(350, Math.min(520, w * 0.66))
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
    const mapped = positionMap(lens.rows, w, h)
    const barStart = 18,
      barWidth = Math.min(150, Math.max(78, w * 0.22))
    const grad = instance + '-time'
    const parts = [
      `<defs><linearGradient id="${grad}">` +
        palette
          .map(
            (rgb, i) =>
              `<stop offset="${(100 * i) / (palette.length - 1)}%" stop-color="rgb(${rgb.join(',')})"/>`,
          )
          .join('') +
        '</linearGradient></defs>',
      `<rect width="${w}" height="${h}" fill="#f9fbf7"/>`,
      `<text x="18" y="25" font-size="14" font-weight="650" fill="#334c43">${esc(lenses[profile])} · ${width}-month bins</text>`,
    ]
    if (mapped.length) {
      const pos = (i) => mapped[i].map((n) => n.toFixed(2)).join(',')
      if (connect.checked) {
        let path = '',
          prior = false
        mapped.forEach((point, i) => {
          if (point) path += (prior ? ' L' : ' M') + pos(i)
          prior = Boolean(point)
        })
        parts.push(
          `<path d="${path}" fill="none" stroke="#9ba9a1" stroke-width="1" opacity="0.65"/>`,
        )
      }
      const row = lens.rows[index]
      if (mapped[index]) {
        for (const [j] of row.near) {
          parts.push(
            `<path d="M${pos(index)} L${pos(j)}" stroke="#436454" stroke-width="1.4" stroke-dasharray="4 3" opacity=".8"/>`,
          )
        }
      }
      const drawOrder = periods
        .map((_, i) => i)
        .filter((i) => i !== index)
        .concat(index)
      for (const i of drawOrder) {
        if (!mapped[i]) continue
        const [x, y] = mapped[i],
          p = periods[i],
          focused = i === index
        const name = periodText(p),
          color = timeColor(p.first / Math.max(1, periods.at(-1).first))
        parts.push(`<g class="umap-point" data-bin="${i}" transform="translate(${x.toFixed(2)},${y.toFixed(2)})">
          <title>${esc(name)} · ${format(p.minutes)} min</title>
          <circle r="10" fill="transparent"/>
          ${focused ? '<circle r="9.6" fill="white" stroke="#233e32" stroke-width="1.8"/>' : ''}
          <circle class="umap-mark" r="${focused ? 6.4 : 5.1}" fill="${color}" stroke="white" stroke-width="1.1"/>
        </g>`)
      }
    } else {
      parts.push(
        `<text x="${w / 2}" y="${h / 2}" text-anchor="middle" fill="#516660" font-size="14">Too few distinct profiles for a map.</text>`,
      )
    }
    parts.push(`<text x="${barStart}" y="${h - 28}" fill="#486056" font-size="12">${esc(date(periods[0].first))}</text>
      <rect x="${barStart}" y="${h - 21}" width="${barWidth}" height="5" rx="2.5" fill="url(#${grad})"/>
      <text x="${barStart + barWidth + 9}" y="${h - 15}" fill="#486056" font-size="12">${esc(date(periods.at(-1).last))}</text>`)
    svg.innerHTML = parts.join('')
  }

  function render() {
    const { periods, lens, index } = active(),
      p = periods[index],
      row = lens.rows[index]
    const noun = width === 1 ? 'Monthly' : width + '-month'
    find('heading').textContent = noun + ' listening neighborhoods'
    jump.value = iso(selectedMonth)
    const count = lens.rows.filter(Boolean).length
    const distName =
      profile === 'audio' ? 'Standardized distance' : 'Hellinger distance'
    const summary = `<h3>${esc(periodText(p))}</h3>
      <p class="umap-summary">${format(p.minutes)} min · ${format(p.plays)} plays</p>`
    let detail = summary
    if (!row) {
      detail += '<p>This bin has no measurable listening for this profile.</p>'
    } else {
      const coverage = p.minutes ? (100 * row.minutes) / p.minutes : 0
      detail += `<p>${format(clamp(coverage, 0, 100), 1)}% of listening minutes represented</p>`
      detail += `<h4>${profile === 'audio' ? 'Mean audio features' : 'Leading ' + lenses[profile].toLowerCase()}</h4><dl class="umap-values">`
      for (const [key, value] of row.detail) {
        const label =
          profile === 'audio'
            ? audioNames[key] || key[0].toUpperCase() + key.slice(1)
            : key
        const display =
          profile === 'audio'
            ? audioValue(key, value, format)
            : format(value * 100, 1) + '%'
        detail += `<dt>${esc(label)}</dt><dd>${esc(display)}</dd>`
      }
      detail += '</dl>'
    }
    find('detail').innerHTML = detail
    const neighborList = find('neighbors')
    neighborList.replaceChildren()
    if (row?.near.length) {
      const heading = document.createElement('h4')
      heading.textContent = 'Closest periods'
      const note = document.createElement('p')
      note.textContent = distName + ' · smaller is closer'
      neighborList.append(heading, note)
      for (const [j, distance] of row.near) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'conn'
        btn.dataset.neighbor = j
        btn.innerHTML = `<b>${esc(periodText(periods[j]))}</b><span>${format(distance, 3)}</span>`
        neighborList.append(btn)
      }
    }
    const measurement =
      profile === 'audio'
        ? 'Each period averages nine continuous audio features, weighted by measured listening minutes. Features are standardized across periods before computing root-mean-square distance.'
        : profile === 'artist'
          ? 'Each period contains artist shares of listening minutes. Hellinger distance compares the shares after a square-root transformation.'
          : 'Each period contains genre shares of classified listening minutes. Listening time is split across distinct genre paths. Hellinger distance compares the shares after a square-root transformation.'
    find('method').textContent =
      measurement +
      ' ' +
      count +
      ' periods have usable profiles. ' +
      (lens.k
        ? 'UMAP uses ' +
          lens.k +
          ' neighbors, minimum distance ' +
          data.method.minDist +
          ', ' +
          data.method.epochs +
          ' epochs and seed ' +
          data.method.seed +
          '.'
        : '')
    draw()
  }
  widthControl.onchange = () => {
    width = Number(widthControl.value)
    render()
  }
  profileControl.onchange = () => {
    profile = profileControl.value
    render()
  }
  jump.onchange = () => {
    if (!jump.checkValidity() || !jump.value) {
      jump.reportValidity()
      return
    }
    selectedMonth = clamp(monthNum(jump.value), 0, data.months - 1)
    render()
  }
  connect.onchange = draw
  svg.onclick = (event) => {
    const point = event.target.closest('[data-bin]')
    if (point) selectBin(Number(point.dataset.bin), true)
  }
  svg.onkeydown = (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const { periods, index } = active()
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? periods.length - 1
          : index + (event.key === 'ArrowLeft' ? -1 : 1)
    selectBin(clamp(next, 0, periods.length - 1), true)
  }
  find('neighbors').onclick = (event) => {
    const btn = event.target.closest('[data-neighbor]')
    if (btn) selectBin(Number(btn.dataset.neighbor), true)
  }
  render()
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => {
      if (root.isConnected) draw()
      else observer.disconnect()
    })
    observer.observe(frame)
  }
  return {
    capture: () => ({
      profile,
      width,
      month: iso(selectedMonth),
      connect: connect.checked,
    }),
    restore(settings = {}) {
      const candidateWidth = Number(settings.width)
      width =
        Number.isInteger(candidateWidth) &&
        candidateWidth >= 1 &&
        candidateWidth <= 12
          ? candidateWidth
          : 1
      profile = Object.hasOwn(lenses, settings.profile)
        ? settings.profile
        : 'coarse'
      const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(settings.month)
        ? monthNum(settings.month)
        : data.months - 1
      selectedMonth = clamp(month, 0, data.months - 1)
      profileControl.value = profile
      widthControl.value = String(width)
      connect.checked = settings.connect === true
      render()
    },
  }
}
