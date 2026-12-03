// Take a snapshot of the rendered SVG so responsive label positions stay intact.
function snapshot(svg, title, description) {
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
  return {
    blob: new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }),
    width,
    height,
  }
}

export function downloadPlot(svg, title, description) {
  const plot = snapshot(svg, title, description)
  if (!plot) return
  const url = URL.createObjectURL(plot.blob)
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

async function renderPNG({ blob, width, height }) {
  const image = new Image()
  const url = URL.createObjectURL(blob)
  try {
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width))
    canvas.height = Math.max(1, Math.round(height))
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise((resolve, reject) => {
      canvas.toBlob(
        (png) => (png ? resolve(png) : reject(new Error('Image unavailable'))),
        'image/png',
      )
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

function manualCopy(png) {
  const dialog = document.getElementById('copyDialog')
  const preview = dialog.querySelector('img')
  const url = URL.createObjectURL(png)
  preview.src = url
  dialog.onclose = () => {
    preview.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
  dialog.showModal()
}

export function enableCopy(button, getSVG) {
  let timer
  button.onclick = async () => {
    const svg = getSVG()
    if (!svg) return
    clearTimeout(timer)
    button.disabled = true
    button.textContent = 'Copying…'
    try {
      const title = svg.getAttribute('aria-label') || 'Listening Atlas plot'
      const plot = snapshot(svg, title, '')
      if (!plot) throw new Error('Plot unavailable')
      const png = renderPNG(plot)
      // Start the clipboard write during the click. WebKit requires user activation.
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': png }),
        ])
        button.textContent = 'Copied!'
      } catch {
        manualCopy(await png)
        button.textContent = 'Copy image'
      }
    } catch {
      button.textContent = 'Copy failed · try again'
    } finally {
      button.disabled = false
      timer = setTimeout(() => {
        button.textContent = 'Copy image'
      }, 2500)
    }
  }
}
