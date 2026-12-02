// Convert each selected series into cumulative boundaries in data units.
export function stackLayers(points, keys) {
  const totals = points.map(() => 0)
  return keys.map((key) =>
    points.map((point, i) => {
      const lower = totals[i]
      totals[i] += point.values.get(key)?.y ?? 0
      return { lower, upper: totals[i] }
    }),
  )
}

export function bandGeometry(layer, x, y, left, right, discrete) {
  const slot = (right - left) / layer.length
  return layer.flatMap(({ lower, upper }, i) => {
    const edge = { top: y(upper), bottom: y(lower) }
    if (discrete || layer.length === 1)
      return [
        { x: left + i * slot, ...edge },
        { x: left + (i + 1) * slot, ...edge },
      ]
    return [{ x: x(i), ...edge }]
  })
}

export function bandPolygon(band) {
  return [
    ...band.map((p) => [p.x, p.top]),
    ...band
      .slice()
      .reverse()
      .map((p) => [p.x, p.bottom]),
  ]
    .map((pair) => pair.join(','))
    .join(' ')
}

function bandAt(band, x) {
  if (x < band[0].x || x > band.at(-1).x) return { x, top: 0, bottom: 0 }
  let i = 0
  while (i + 1 < band.length && band[i + 1].x <= x) i++
  const a = band[i],
    b = band[i + 1]
  if (!b || a.x === b.x) return a
  const t = (x - a.x) / (b.x - a.x)
  return {
    x,
    top: a.top + (b.top - a.top) * t,
    bottom: a.bottom + (b.bottom - a.bottom) * t,
  }
}

const labelHeight = 20
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi))
function overlaps(a, b) {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 + 3 &&
    Math.abs(a.y - b.y) < labelHeight + 3
  )
}

// Measure clearance across the entire label, including sharp changes at bin edges.
export function placeLabels(bands, widths, bounds, calloutSizes = []) {
  const { left, right, top } = bounds
  const placed = [],
    pending = []
  bands.forEach((band, i) => {
    const width = widths[i]
    const candidates = new Set()
    for (let j = 0; j < band.length; j++) {
      candidates.add(band[j].x)
      if (j) candidates.add((band[j - 1].x + band[j].x) / 2)
    }
    for (let x = left + width / 2; x < right; x += 8) candidates.add(x)
    let best = null,
      anchor = null
    for (const pos of candidates) {
      const at = bandAt(band, pos)
      const thick = at.bottom - at.top
      if (thick > 0 && (!anchor || thick > anchor.thick))
        anchor = { x: pos, y: (at.top + at.bottom) / 2, thick }
      if (width > right - left) continue
      const x = clamp(pos, left + width / 2, right - width / 2)
      const start = x - width / 2,
        end = x + width / 2
      const span = [
        bandAt(band, start),
        bandAt(band, end),
        ...band.filter((p) => p.x >= start && p.x <= end),
      ]
      const ceiling = Math.max(...span.map((p) => p.top)),
        floor = Math.min(...span.map((p) => p.bottom))
      const clearance = floor - ceiling
      const box = { i, x, y: (ceiling + floor) / 2, width }
      if (
        clearance >= labelHeight + 2 &&
        (!best || clearance > best.clearance) &&
        !placed.some((p) => overlaps(p, box))
      )
        best = { ...box, clearance }
    }
    if (best) placed.push(best)
    else if (anchor) pending.push({ i, width, anchor })
  })
  // Pack the overflow labels in anchor order. Add rows above the plot only as needed.
  const rows = []
  const gap = 8
  for (const item of pending.sort((a, b) => a.anchor.x - b.anchor.x)) {
    const size = calloutSizes[item.i] ?? {
      width: Math.min(item.width, right - left),
      height: labelHeight,
    }
    let row = rows.find((r) => r.used + gap + size.width <= right - left)
    if (!row) {
      row = { items: [], used: 0, height: 0 }
      rows.push(row)
    }
    row.used += (row.items.length ? gap : 0) + size.width
    row.height = Math.max(row.height, size.height)
    row.items.push({ ...item, ...size })
  }
  let rowBottom = top - 14
  for (const row of rows) {
    let nextLeft = left,
      remaining = row.used
    for (const item of row.items) {
      const x = clamp(
        item.anchor.x,
        nextLeft + item.width / 2,
        right - remaining + item.width / 2,
      )
      placed.push({ ...item, x, y: rowBottom - item.height / 2 })
      nextLeft = x + item.width / 2 + gap
      remaining -= item.width + gap
    }
    rowBottom -= row.height + gap
  }
  return placed
}

const ns = 'http://www.w3.org/2000/svg'
function node(tag, attrs, parent) {
  const el = document.createElementNS(ns, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  parent.append(el)
  return el
}
// Choose the higher-contrast text color using WCAG relative luminance.
export function labelInk(color) {
  const rgb = color
    .slice(1)
    .match(/../g)
    .map((pair) => parseInt(pair, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05)
    ? '#000'
    : '#fff'
}
export function labelBands(svg, bands, names, colors, bounds) {
  const group = node('g', { class: 'area-labels' }, svg)
  const ruler = node('text', { visibility: 'hidden' }, group)
  function measure(text) {
    ruler.textContent = text
    return ruler.getComputedTextLength?.() || text.length * 7.3
  }
  const padding = 10,
    lineStep = 16,
    plotWidth = bounds.right - bounds.left
  const widths = names.map((name) => Math.ceil(measure(name)) + padding)
  // Wrap long album and artist names in the callout so the full name remains readable.
  const lines = names.map((name, i) => {
    if (widths[i] <= plotWidth) return [name]
    const result = []
    let line = ''
    for (const word of name.split(/\s+/)) {
      const next = line ? line + ' ' + word : word
      if (measure(next) + padding <= plotWidth) {
        line = next
        continue
      }
      if (line) result.push(line)
      line = ''
      for (const char of word) {
        if (line && measure(line + char) + padding > plotWidth) {
          result.push(line)
          line = ''
        }
        line += char
      }
    }
    if (line) result.push(line)
    return result
  })
  const calloutSizes = lines.map((parts) => ({
    width: Math.min(
      plotWidth,
      Math.ceil(Math.max(...parts.map(measure))) + padding,
    ),
    height: labelHeight + (parts.length - 1) * lineStep,
  }))
  ruler.remove()
  const positions = placeLabels(bands, widths, bounds, calloutSizes)
  const viewTop = Math.min(
    0,
    ...positions
      .filter((p) => p.anchor)
      .map((p) => Math.floor(p.y - p.height / 2 - 5)),
  )
  if (viewTop < 0) {
    const [, , width, height] = svg
      .getAttribute('viewBox')
      .split(/\s+/)
      .map(Number)
    svg.setAttribute('viewBox', [0, viewTop, width, height - viewTop].join(' '))
  }
  for (const { i, anchor, x, y, width, height } of positions) {
    if (!anchor) continue
    const ax = anchor.x,
      ay = anchor.y
    node(
      'line',
      {
        x1: ax,
        y1: ay,
        x2: clamp(ax, x - width / 2, x + width / 2),
        y2: y + height / 2,
        stroke: colors[i],
        'stroke-width': 1.3,
      },
      group,
    )
    node(
      'circle',
      { cx: ax, cy: ay, r: 2.5, fill: colors[i], stroke: 'white' },
      group,
    )
  }
  for (const { i, x, y, width, height = labelHeight, anchor } of positions) {
    const label = node(
      'g',
      {
        'data-series': names[i],
        'data-placement': anchor ? 'above' : 'inside',
      },
      group,
    )
    node('title', {}, label).textContent = names[i]
    node(
      'rect',
      {
        x: x - width / 2,
        y: y - height / 2,
        width,
        height,
        rx: 4,
        fill: colors[i],
        stroke: '#fff',
        'stroke-width': 1,
      },
      label,
    )
    const text = node(
      'text',
      { 'text-anchor': 'middle', fill: labelInk(colors[i]) },
      label,
    )
    lines[i].forEach((line, j) => {
      node(
        'tspan',
        { x, y: y - height / 2 + 14.5 + j * lineStep },
        text,
      ).textContent = line
    })
  }
}
