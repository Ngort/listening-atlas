import test from 'node:test'
import assert from 'node:assert/strict'
import {
  indexArchive,
  topSeries,
  moments,
  rankedCategories,
  timeline,
  mapIndex,
  neighbors,
} from '../dist/analysis.js'

const data = {
  records: [
    [0, 0, 30000, 2],
    [0, 1, 60000, 1],
    [2, 0, 90000, 1],
    [2, 2, 0, 1],
  ],
  artists: [
    ['First', [0, 1, 2]],
    ['Second', [0]],
    ['Third', []],
  ],
  tags: [
    ['a', 'A', 'One', 'alpha'],
    ['same path', 'A', 'One', 'alpha'],
    ['b', 'B', 'Two', 'beta'],
  ],
  tracks: [
    [0, 0, 0, [0, 1], 0],
    [1, 1, 1, [1], 1],
    [0, 2, 0, [0, 1], 0],
  ],
  features: [[0.2], [0.8]],
  featureNames: ['energy'],
}
const idx = indexArchive(data)
const opts = {
  by: '1',
  start: 0,
  end: 2,
  width: 3,
  metric: 'minutes',
  threshold: 30,
  mode: 'bins',
  selected: new Set(['A', 'B']),
}
test('equal path shares conserve time and count duplicate catalog paths once', () => {
  const [p] = timeline(data, idx, opts).points
  assert.equal(p.values.get('A').y, 2.25)
  assert.equal(p.values.get('B').y, 1.25)
})
test('a strict stream threshold excludes exact matches and skipped plays', () => {
  const [p] = timeline(data, idx, { ...opts, metric: 'streams' }).points
  assert.equal(p.values.get('A').y, 1.5)
  assert.equal(p.values.get('B').y, 0.5)
})
test('rolling windows include silent months and shorten at archive boundaries', () => {
  const result = timeline(data, idx, { ...opts, mode: 'rolling' })
  assert.deepEqual(
    result.points.map((p) => p.values.get('A').y),
    [1.5, 0.75, 0.75],
  )
  assert.deepEqual(
    timeline(data, idx, { ...opts, width: 2 }).points.map((p) => [
      p.first,
      p.last,
    ]),
    [
      [0, 1],
      [2, 2],
    ],
  )
})
test('feature spread uses population variance, with play-frequency weighted quartiles', () => {
  const h = new Map([
    [0, 3],
    [4, 1],
  ])
  assert.deepEqual(moments(h, 'median'), {
    y: 0,
    lo: 0,
    hi: 1,
    variance: 3,
    n: 4,
  })
  assert.deepEqual(moments(h, 'mean'), {
    y: 1,
    lo: 1 - Math.sqrt(3),
    hi: 1 + Math.sqrt(3),
    variance: 3,
    n: 4,
  })
  assert.deepEqual(moments(h, 'variance'), {
    y: 1,
    lo: -2,
    hi: 4,
    variance: 3,
    n: 4,
  })
  assert.equal(moments(new Map(), 'median'), null)
})
test('co-credit edges count distinct recordings across editions, including recording ID zero', () => {
  const result = neighbors(data, mapIndex(data, idx), 0, 'credit', 10)
  assert.deepEqual(result, [{ other: 1, score: 1, detail: '1 shared track' }])
})

test('area and bar stacks share cumulative bin boundaries', async () => {
  const { stackLayers, bandGeometry } = await import('../dist/area.js')
  const rows = [
    new Map([
      ['A', { y: 3 }],
      ['B', { y: 2 }],
    ]),
    new Map([['B', { y: 7 }]]),
  ].map((values) => ({ values }))
  const layers = stackLayers(rows, ['A', 'B'])
  assert.deepEqual(layers[1], [
    { lower: 3, upper: 5 },
    { lower: 0, upper: 7 },
  ])
  assert.deepEqual(
    bandGeometry(
      layers[1],
      () => 0,
      (v) => 10 - v,
      0,
      100,
      true,
    ),
    [
      { x: 0, top: 5, bottom: 7 },
      { x: 50, top: 5, bottom: 7 },
      { x: 50, top: 3, bottom: 10 },
      { x: 100, top: 3, bottom: 10 },
    ],
  )
})

test('ten thin layers use separate callouts above the plot after a width change', async () => {
  const { placeLabels } = await import('../dist/area.js')
  for (const width of [280, 900]) {
    const bands = Array.from({ length: 10 }, (_, i) =>
      [0, width].map((x) => ({ x, top: 150 + i, bottom: 151 + i })),
    )
    const boxes = placeLabels(bands, Array(10).fill(130), {
      left: 0,
      right: width,
      top: 0,
      bottom: 300,
    })
    assert.equal(boxes.length, 10)
    for (const [i, a] of boxes.entries()) {
      assert.ok(a.anchor)
      assert.ok(a.y + a.height / 2 < 0)
      assert.equal(a.anchor.y, 150.5 + a.i)
      assert.ok(a.x >= a.width / 2 && a.x <= width - a.width / 2)
      assert.ok(
        boxes
          .slice(i + 1)
          .every(
            (b) =>
              Math.abs(a.x - b.x) >= (a.width + b.width) / 2 ||
              Math.abs(a.y - b.y) >= 20,
          ),
      )
    }
  }
})

test('all-listening and selected-series scales use the active metric and period', () => {
  const subset = { ...opts, selected: new Set(['B']) }
  for (const [metric, amount, total] of [
    ['minutes', 1.25, 3.5],
    ['streams', 0.5, 2],
  ]) {
    for (const mode of ['rolling', 'bins']) {
      const divisor = mode === 'rolling' ? 3 : 1
      const point = (scale) =>
        timeline(data, idx, { ...subset, metric, mode, scale }).points.at(-1)
      const raw = point('raw'),
        all = point('all'),
        selected = point('selected')
      assert.equal(raw.volume, total / divisor)
      assert.equal(raw.selectedVolume, amount / divisor)
      assert.equal(raw.values.get('B').y, amount / divisor)
      assert.ok(
        Math.abs(all.values.get('B').y - (100 * amount) / total) < 1e-10,
      )
      assert.equal(selected.values.get('B').y, 100)
      assert.equal(selected.values.get('B').amount, raw.selectedVolume)
    }
  }
})

test('silent periods have empty composition and finite coordinates on either percent scale', () => {
  for (const scale of ['all', 'selected']) {
    const [point] = timeline(data, idx, {
      ...opts,
      start: 1,
      end: 1,
      scale,
    }).points
    assert.equal(point.volume, 0)
    assert.equal(point.selectedVolume, 0)
    assert.ok(
      [...point.values.values()].every((v) => v.y === 0 && v.amount === 0),
    )
  }
})

test('genre presets include broad genres and skip missing or unclassified tags before taking N', () => {
  const tags = [
    ['jazz', 'Jazz', 'Jazz (broadly)', 'Jazz (broadly)'],
    ['hard bop', 'Jazz', 'Bebop', 'Hard bop'],
    ['jazz fusion', 'Jazz', 'Fusion', 'Fusion'],
    ['mood', 'Unclassified', 'Mood or listening context', 'Atmosphere'],
  ]
  const index = indexArchive({ ...data, tags })
  const ranked = ['Unknown', 'Unclassified', 'Jazz']
  assert.deepEqual(topSeries(ranked, index, '1', 5), ['Jazz'])
  assert.deepEqual(
    topSeries(
      [
        'Jazz (broadly)',
        'Mood or listening context',
        'No catalog genre',
        'Fusion',
        'Bebop',
      ],
      index,
      '2',
      2,
    ),
    ['Jazz (broadly)', 'Fusion'],
  )
  assert.deepEqual(
    topSeries(
      ['Atmosphere', 'Jazz (broadly)', 'Fusion', 'Hard bop'],
      index,
      '3',
      5,
    ),
    ['Jazz (broadly)', 'Fusion', 'Hard bop'],
  )
  assert.deepEqual(topSeries(['Unknown', 'Unclassified'], index, '1', 5), [])
  for (const group of ['artist', 'album'])
    assert.deepEqual(topSeries(ranked, index, group, 2), ranked.slice(0, 2))
})

test('labels fit across their full width or point out of the plot', async () => {
  const { placeLabels } = await import('../dist/area.js')
  const wide = [0, 100].map((x) => ({ x, top: 50, bottom: 85 }))
  const narrowPeak = [
    { x: 0, top: 49, bottom: 50 },
    { x: 50, top: 12, bottom: 50 },
    { x: 100, top: 49, bottom: 50 },
  ]
  const bounds = { left: 0, right: 100, top: 12, bottom: 120 }
  const [inline, above] = placeLabels([wide, narrowPeak], [84, 85], bounds)
  assert.equal(inline.anchor, undefined)
  assert.ok(inline.y - 10 >= 50 && inline.y + 10 <= 85)
  assert.ok(above.y + above.height / 2 < bounds.top)
  assert.equal(above.anchor.x, 50)
  const [wrapped] = placeLabels([wide], [140], bounds, [
    { width: 96, height: 36 },
  ])
  assert.equal(wrapped.height, 36)
  assert.ok(wrapped.y + wrapped.height / 2 < bounds.top)
})

test('duration is converted before statistics and lower displayed bounds respect zero', () => {
  const d = {
    ...data,
    featureNames: ['duration_ms'],
    features: [[60000], [1260000]],
  }
  for (const stat of ['mean', 'variance', 'median']) {
    const v = timeline(d, idx, {
      ...opts,
      by: 'f:0',
      stat,
    }).points[0].values.get('feature')
    // Four 1-minute observations and one 21-minute observation.
    assert.equal(v.variance, 64)
    assert.equal(v.y, stat === 'median' ? 1 : 5)
    assert.equal(v.lo, stat === 'median' ? 1 : 0)
    assert.equal(v.hi, stat === 'median' ? 1 : stat === 'mean' ? 13 : 69)
  }
})
test('categorical features count measured plays, including zero-coded C and Minor', () => {
  for (const [name, rawA, rawB, a, b, invalid] of [
    ['key', 0, 11, 'C', 'B', -1],
    ['mode', 0, 1, 'Minor', 'Major', 2],
    ['time_signature', 3, 4, '3 beats/bar', '4 beats/bar', 0],
  ]) {
    const d = {
      ...data,
      featureNames: [name],
      features: [[rawA], [rawB], [invalid]],
      tracks: [...data.tracks, [0, 0, 2, [], 3], [0, 0, null, [], 4]],
      records: [...data.records, [2, 3, 1000, 1], [2, 4, 1000, 1]],
    }
    assert.deepEqual(rankedCategories(d, 0), [a, b])
    for (const mode of ['bins', 'rolling']) {
      const r = timeline(d, indexArchive(d), {
        ...opts,
        mode,
        by: 'f:0',
        selected: new Set([a, b]),
        stat: 'median',
        scale: 'all',
      })
      const p = r.points.at(-1)
      assert.equal(r.matched, 5)
      assert.equal(r.total, 7)
      assert.equal(p.values.get(a).y, 80)
      assert.equal(p.values.get(b).y, 20)
      assert.equal(p.values.has('feature'), false)
    }
  }
})

test('artist geography rolls up one primary origin per play and keeps unresolved plays', () => {
  const d = {
    ...data,
    artists: [
      ['First', [], { region: 'Asia', subregion: 'East Asia', country: 'JP' }],
      ['Second', []],
      ['Third', [], { region: 'Europe', subregion: 'Western Europe', country: 'FR' }],
    ],
  }
  const index = indexArchive(d)
  for (const [by, key] of [['region', 'Asia'], ['subregion', 'East Asia'], ['country', 'JP']]) {
    const selected = new Set([key, 'Unknown'])
    const sample = timeline(d, index, { ...opts, by, selected }).points[0]
    assert.equal(sample.values.get(key).y, 2.5)
    assert.equal(sample.values.get('Unknown').y, 1)
    const streams = timeline(d, index, { ...opts, by, selected, metric: 'streams' }).points[0]
    assert.equal(streams.values.get(key).y, 1)
    assert.equal(streams.values.get('Unknown').y, 1)
    assert.deepEqual(topSeries(['Unknown', key], index, by, 5), [key])
  }
})

test('rank scale uses all competing series, preserves ties and distinguishes >10 from silence', () => {
  const d = {
    artists: Array.from({length:14},(_,i)=>['Artist '+i,[]]),
    tracks: Array.from({length:14},(_,i)=>[i,i,null]),
    records:[...Array.from({length:13},(_,i)=>[0,i,60000,i===1?15:15-i]),[2,13,60000,1]],
    tags:[],featureNames:[]
  }
  const o={by:'artist',scale:'rank',start:0,end:2,width:1,mode:'bins',metric:'minutes',selected:new Set(['1','2','12','13'])}
  const [first,empty,last]=timeline(d,indexArchive(d),o).points
  assert.equal(first.values.get('1').rank,1)
  assert.equal(first.values.get('2').rank,3)
  assert.deepEqual(first.values.get('12'),{amount:3,rank:13,y:11})
  assert.deepEqual(first.values.get('13'),{amount:0,rank:null,y:11})
  assert.equal(first.selectedVolume,31)
  assert.equal(empty.values.get('2').rank,null)
  assert.equal(last.values.get('13').y,1)
})
