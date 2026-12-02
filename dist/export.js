// Take a snapshot of the rendered SVG so responsive label positions stay intact.
export function downloadPlot(svg, title, description) {
  const { width, height } = svg.getBoundingClientRect()
  if (!(width > 0 && height > 0)) return
  const copy = svg.cloneNode(true)
  copy.setAttribute('width', width)
  copy.setAttribute('height', height)
  const originalMarks = svg.querySelectorAll('text, circle')
  const copiedMarks = copy.querySelectorAll('text, circle')
  originalMarks.forEach((mark, index) => {
    const style = window.getComputedStyle(mark)
    const properties =
      mark.localName === 'text'
        ? ['font-family', 'font-weight', 'font-size']
        : ['stroke', 'stroke-width']
    for (const property of properties) {
      const value = style.getPropertyValue(property)
      if (value) copiedMarks[index].setAttribute(property, value)
    }
  })
  const element = (name) => document.createElementNS(svg.namespaceURI, name)
  const heading = element('title')
  heading.textContent = title
  const desc = element('desc')
  desc.textContent = description
  const background = element('rect')
  background.setAttribute('width', '100%')
  background.setAttribute('height', '100%')
  background.setAttribute('fill', 'white')
  copy.prepend(heading, desc, background)
  const xml = new XMLSerializer().serializeToString(copy)
  const url = URL.createObjectURL(
    new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download =
    'listening-atlas-' +
    title
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase() +
    '.svg'
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
