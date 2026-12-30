import assert from 'node:assert/strict'
import { project, applyDelta } from '../panel/model.mjs'

const row = (id, children = [], extra = {}) => ({
  id, name: id, kind: id.split(':')[0], status: 'working', children, ...extra,
})
const worker = (id, children, extra) => row('worker:' + id, children, { sessionKey: id, ...extra })
const grandchild = worker('project')
const child = worker('child', [grandchild])
const a = row('session:a', [
  child, worker('waiting', [], { status: 'waiting' }), worker('queued', [], { status: 'queued' }),
  worker('external', [worker('external-project')], { crossBot: true }),
])
const b = row('session:b', [worker('b-project')], { dependencyParent: a.id })
const c = row('session:c', [], { dependencyParent: 'worker:b-project' })
const roots = [
  row('bot:A', [a, row('session:unrelated')]),
  row('bot:B', [b, row('session:b-other')]),
  row('bot:C', [c]),
]
const run = (tree, input = roots, extra = {}) => project(input, { filter: 'working', expanded: {}, tree, ...extra }, 1)
const get = (result, id) => result.rows.find(item => item.node.id === id)
const list = run(false)
const tree = run(true)
assert.deepEqual(list.counts, tree.counts)
assert.equal(tree.hits, list.hits)
assert.equal(new Set(tree.rows.map(item => item.node.id)).size, tree.rows.length)
assert.equal(get(list, b.id).level, 1)
assert.equal(get(tree, b.id).level, 1)
assert.equal(get(tree, c.id).level, 3)
assert.equal(get(tree, 'session:b-other').level, 0)
assert.equal(get(tree, b.id).activeChildren, 1)
assert.equal(get(tree, 'bot:A'), undefined)
assert.equal(get(tree, child.id).activeChildren, 1)
assert.equal(get(run(true, roots, { query: 'session:c' }), a.id).match, false)
let snapshot = { generatedAt: 1, roots }
for (const [item, count] of [[null, 2], [child, 1], [grandchild, 0]]) {
  if (item) snapshot = applyDelta(snapshot, {
    base: snapshot.generatedAt, generatedAt: snapshot.generatedAt + 1, roots: roots.map(node => node.id), remove: [],
    upsert: [{ ...item, status: 'done', children: item.children.map(node => node.id) }],
  })
  for (const mode of [true, false]) assert.equal(get(run(mode, snapshot.roots), a.id).activeChildren, count)
}
a.dependencyParent = c.id
assert.equal(get(run(true), a.id).level, 0)
assert.equal(get(run(true), b.id).level, 0)
assert.equal(get(run(true), c.id).level, 0)
assert.equal(run(true).hits, tree.hits)
a.dependencyParent = 'missing'
assert.equal(get(run(true), a.id).level, 0)
console.log('Dependency projection passed: 2 → 1 → 0, Bot boundaries, multi-hop, filters, missing parents and cycles.')

const a1 = row('session:A1', [], { status: 'done' })
const b1 = row('session:B1', [worker('C1')], { status: 'done', dependencyParent: a1.id })
const b2 = row('session:B2', [worker('D1')])
const chain = [row('bot:B', [b1, b2]), row('bot:A', [a1])]
const projected = run(true, chain)
assert.deepEqual(projected.rows.map(r => [r.node.id, r.level, r.caller?.name]), [
  [b2.id, 0, undefined], ['worker:D1', 1, b2.name],
  [a1.id, 0, undefined], [b1.id, 1, a1.name], ['worker:C1', 2, b1.name],
])
assert.equal(get(projected, a1.id).activeChildren, 0)
assert.equal(get(projected, b1.id).activeChildren, 1)
assert.equal(get(projected, b1.id).bot.id, 'bot:B')
assert.equal(projected.counts.working, 3)
const folded = run(true, chain, { expanded: { [a1.id]: false } })
assert.equal(get(folded, 'worker:C1'), undefined)
assert.equal(get(folded, 'worker:D1').level, 1)
assert.deepEqual(folded.counts, projected.counts)

for (const [filter, status, open] of [
  ['recent', 'working', false], ['pending', 'queued', false], ['done', 'done', false],
  ['waiting', 'waiting', true], ['working', 'working', true],
]) {
  const group = row('bot:group', [row('session:old', [], { status, recencyAt: 2 }), row('session:new', [], { status, recencyAt: 5 })])
  const render = (expanded = {}) => project([group], { filter, range: 'hour', expanded }, 10).rows
  assert.equal(render()[0].expanded, open, filter)
  assert.deepEqual(render({ [group.id]: true }).slice(1).map(x => x.node.id), ['session:new', 'session:old'])
  group.children[0].recencyAt = 8
  assert.equal(render({ [group.id]: true })[1].node.id, 'session:old')
}
const ordered = run(true, [row('bot:first', [row('session:first', [], { recencyAt: 1 }), row('session:last', [], { recencyAt: 5 })]),
  row('bot:middle', [row('session:middle', [], { recencyAt: 3 })])])
assert.deepEqual(ordered.rows.map(item => item.node.id), ['session:last', 'session:middle', 'session:first'])
const ownOrder = run(false, [row('bot:times', [
  row('session:older', [worker('busy', [], { recencyAt: 900 })], { recencyAt: 10 }),
  row('session:newer', [], { recencyAt: 20 }),
])])
assert.equal(ownOrder.rows[1].node.id, 'session:newer')
