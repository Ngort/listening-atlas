import { downloadPlot } from './export.js'

export const studies = {
  'month-map': [
    'Month UMAP',
    'Find periods with similar listening profiles.',
    async () => (await import('./month-map.js')).mountMonthMap,
  ],
  changes: [
    'What changed?',
    'Compare two periods and trace changes to individual artists or albums.',
    async () => (await import('./changes.js')).mountChanges,
  ],
  transitions: [
    'Transitions',
    'See which genres follow each other within listening sessions.',
    async () => (await import('./transitions.js')).mountTransitions,
  ],
  ranks: [
    'Genre ranks',
    'Follow each genre’s position in your listening over time.',
    async () => (await import('./ranks.js')).mountRanks,
  ],
}
export async function loadAsset(file) {
  const response = await fetch(file, { cache: 'no-cache' })
  if (!response.ok) throw Error('Archive unavailable')
  const bytes = await response.arrayBuffer()
  return new Uint8Array(bytes)[0] === 31
    ? new Response(
        new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
      ).json()
    : JSON.parse(new TextDecoder().decode(bytes))
}
export function configureStudies(ctx) {
  const host = document.getElementById('studyViews'),
    actions = document.getElementById('studiesActions')
  const loaded = new Map()
  let current = null
  function sync() {
    const panel = loaded.get(current)
    actions.disabled = !panel?.api || !panel.node.querySelector('svg')
  }
  new window.MutationObserver(sync).observe(host, {
    childList: true,
    subtree: true,
  })
  async function show(key) {
    current = key
    for (const [other, panel] of loaded) panel.node.hidden = other !== key
    let panel = loaded.get(key)
    if (!panel) {
      const node = document.createElement('div')
      node.className = 'study-panel'
      node.dataset.study = key
      node.textContent = 'Loading visualization…'
      host.append(node)
      panel = { node }
      loaded.set(key, panel)
      panel.ready = studies[key][2]()
        .then((mount) => mount(node, ctx))
        .then((api) => {
          panel.api = api
          sync()
          return api
        })
        .catch((error) => {
          console.error(error)
          node.replaceChildren()
          const retry = document.createElement('button')
          retry.textContent = 'Retry loading visualization'
          retry.onclick = () => {
            node.remove()
            loaded.delete(key)
            show(key)
          }
          node.append(retry)
          sync()
          return null
        })
    }
    sync()
    return panel.ready
  }
  document.getElementById('studiesExport').onclick = () => {
    const svg = loaded.get(current)?.node.querySelector('svg')
    if (svg)
      downloadPlot(
        svg,
        studies[current][0],
        svg.getAttribute('aria-label') || studies[current][1],
      )
  }
  return {
    show,
    capture: () => ({
      page: 'studies',
      study: current,
      summary: studies[current][0],
      settings: loaded.get(current).api.capture(),
    }),
  }
}
