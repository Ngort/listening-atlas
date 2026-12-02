import test from 'node:test'
import assert from 'node:assert/strict'
import {
  indexArchive,
  moments,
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
