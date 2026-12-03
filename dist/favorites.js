const prefix = 'listening-atlas.favorite.v1.'
const $ = (id) => document.getElementById(id)

export function showFavorites(open) {
  const list = $('favoriteList')
  list.replaceChildren()
  try {
    const saved = []
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(prefix)) continue
      const item = JSON.parse(window.localStorage.getItem(key))
      if (item && ['map', 'timeline', 'studies'].includes(item.plot?.page))
        saved.push([key, item])
    }
    saved.sort((a, b) => b[1].created - a[1].created)
    if (!saved.length)
      list.textContent =
        'Choose Save favorite on a plot to add your first preset.'
    for (const [key, item] of saved) {
      const row = document.createElement('div')
      row.className = 'favorite-row'
      const info = document.createElement('div')
      const title = document.createElement('strong')
      title.textContent = item.name
      const detail = document.createElement('small')
      detail.textContent = item.plot.summary
      info.append(title, detail)
      const controls = document.createElement('div')
      controls.className = 'favorite-controls'
      const restore = document.createElement('button')
      restore.textContent = 'Open'
      restore.setAttribute('aria-label', 'Open ' + item.name)
      restore.onclick = () => open(item.plot)
      const remove = document.createElement('button')
      remove.textContent = 'Remove'
      remove.setAttribute('aria-label', 'Remove ' + item.name)
      remove.onclick = () => {
        try {
          window.localStorage.removeItem(key)
          showFavorites(open)
          notice('Removed “' + item.name + '” from Favorites.')
        } catch {
          notice('This browser could not remove the favorite.')
        }
      }
      controls.append(restore, remove)
      row.append(info, controls)
      list.append(row)
    }
  } catch {
    list.textContent =
      'Favorites could not be read from this browser’s storage.'
  }
}

export function notice(message) {
  $('favoriteNotice').textContent = message
  $('favoriteNotice').hidden = !message
}

export function configureFavorites(capture) {
  const dialog = $('favoriteDialog')
  let plot
  for (const page of ['timeline', 'map', 'studies']) {
    $(page + 'Save').onclick = () => {
      plot = capture(page)
      $('favoriteName').value = plot.summary.slice(0, 120)
      $('saveError').textContent = ''
      dialog.showModal()
      $('favoriteName').select()
    }
  }
  $('cancelFavorite').onclick = () => dialog.close()
  $('favoriteForm').onsubmit = (e) => {
    e.preventDefault()
    const name = $('favoriteName').value.trim()
    if (!name) {
      $('saveError').textContent = 'Enter a name for this preset.'
      return
    }
    try {
      window.localStorage.setItem(
        prefix + crypto.randomUUID(),
        JSON.stringify({ name, plot, created: Date.now() }),
      )
    } catch {
      $('saveError').textContent =
        'Could not save this preset. Check that browser storage is available.'
      return
    }
    dialog.close()
    notice('Saved “' + name + '” to Favorites.')
  }
}
