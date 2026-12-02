// A deterministic force layout keeps the same archive stable across visits.
export function layoutOverview(ids, links) {
  const nodes = ids.map((id, i) => {
    const angle = i * 2.399963,
      radius = 24 + 21 * Math.sqrt(i)
    return {
      id,
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      vx: 0,
      vy: 0,
    }
  })
  const byId = new Map(nodes.map((n) => [n.id, n]))
  for (let step = 0; step < 180; step++) {
    const cooling = 1 - step / 230
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]
      a.vx -= a.x * 0.0018
      a.vy -= a.y * 0.0018
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j],
          dx = a.x - b.x,
          dy = a.y - b.y
        const distance = Math.max(5, Math.hypot(dx, dy))
        const strength = 480 / distance ** 2
        a.vx += (dx / distance) * strength
        a.vy += (dy / distance) * strength
        b.vx -= (dx / distance) * strength
        b.vy -= (dy / distance) * strength
      }
    }
    for (const edge of links) {
      const a = byId.get(edge.a),
        b = byId.get(edge.b)
      const dx = b.x - a.x,
        dy = b.y - a.y,
        distance = Math.max(1, Math.hypot(dx, dy))
      const force = (distance - 40) * 0.035 * edge.weight
      a.vx += (dx / distance) * force
      a.vy += (dy / distance) * force
      b.vx -= (dx / distance) * force
      b.vy -= (dy / distance) * force
    }
    for (const n of nodes) {
      n.vx *= 0.72
      n.vy *= 0.72
      n.x += n.vx * cooling
      n.y += n.vy * cooling
    }
  }
  const xs = nodes.map((n) => n.x),
    ys = nodes.map((n) => n.y)
  const left = Math.min(...xs),
    top = Math.min(...ys)
  const width = Math.max(1, Math.max(...xs) - left),
    height = Math.max(1, Math.max(...ys) - top)
  for (const n of nodes) {
    n.x = 40 + ((n.x - left) * 630) / width
    n.y = 35 + ((n.y - top) * 410) / height
  }
  return { nodes, byId }
}
