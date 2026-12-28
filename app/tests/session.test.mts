import test from 'node:test'
import assert from 'node:assert/strict'
import { Practice, validAction } from '../src/main/session.mjs'

function setup() {
  const jobs: (() => void)[] = []
  const p = new Practice(() => {}, fn => jobs.push(fn), true)
  return { p, jobs }
}

function select(p: Practice, slot: 0 | 1 | 2) {
  const { epoch, revision } = p.view.facts
  p.dispatch({ type: 'select', slot, epoch, revision })
}

test('stale confirmation cannot select the next card in the same position', () => {
  const { p, jobs } = setup()
  const { epoch, revision } = p.view.facts
  p.dispatch({ type: 'reroll', slot: 0 })
  jobs.pop()!()
  p.dispatch({ type: 'select', slot: 0, epoch, revision })
  assert.deepEqual(p.view.facts.picked, [])
  assert.equal(p.view.facts.cards[0], '星河')
})

test('W04 independent rerolls, unread cards cannot commit', () => {
  const { p, jobs } = setup()
  select(p, 1)
  p.dispatch({ type: 'deal' })
  const before = p.view.facts
  p.dispatch({ type: 'reroll', slot: 0 })
  select(p, 0)
  p.dispatch({ type: 'reroll', slot: 1 })
  assert.deepEqual(p.view.facts.cards, [null, null, before.cards[2]])
  jobs[1]!()
  jobs[0]!()
  const after = p.view.facts
  assert.notEqual(after.cards[0], before.cards[0])
  assert.notEqual(after.cards[1], before.cards[1])
  assert.equal(after.cards[2], before.cards[2])
  assert.deepEqual(after.picked, ['青松'])
})

test('W05 Q2 before Q1, 20 times with duplicate replies', () => {
  const { p, jobs } = setup()
  for (let i = 0; i < 20; i++) {
    p.dispatch({ type: 'query' })
    const slow = jobs.shift()!
    p.dispatch({ type: 'reroll', slot: 0 })
    jobs.shift()!()
    p.dispatch({ type: 'query' })
    const fast = jobs.shift()!
    fast()
    const answer = p.view.status
    assert.ok(answer.startsWith('Q' + (2 * i + 2) + ' · '))
    slow()
    fast()
    assert.equal(p.view.status, answer)
  }
  assert.equal(p.view.discarded, 40)
})

test('W06 five resets isolate reused Q1 and late card updates', () => {
  const { p, jobs } = setup()
  for (let i = 0; i < 5; i++) {
    select(p, 2)
    p.dispatch({ type: 'deal' })
    p.dispatch({ type: 'goal', value: '整活' })
    p.dispatch({ type: 'item', value: '纳什' })
    p.dispatch({ type: 'flag', value: '赢一把就睡' })
    p.dispatch({ type: 'query' })
    p.dispatch({ type: 'reroll', slot: 1 })
    p.dispatch({ type: 'reset' })
    assert.deepEqual(p.view.facts, { epoch: i + 2, revision: 0, goal: '未说明',
      cards: [null, null, null], picked: [], items: [], flag: '', champion: '' })
    p.dispatch({ type: 'deal' })
    p.dispatch({ type: 'query' })
    const current = p.view
    assert.ok(current.status.startsWith('Q1 '))
    jobs.shift()!()
    jobs.shift()!()
    assert.deepEqual(p.view, current)
    jobs.pop()!()
    assert.ok(!p.view.pending)
  }
})

test('goal changes preserve confirmed items and invalidate the pending query', () => {
  const { p, jobs } = setup()
  select(p, 2)
  p.dispatch({type: 'item', value: '纳什，帽子'})
  p.dispatch({type: 'query'})
  p.dispatch({type: 'goal', value: '求稳'})
  jobs.pop()!()
  assert.deepEqual(p.view.facts.picked, ['日落'])
  assert.deepEqual(p.view.facts.items, ['纳什', '帽子'])
  assert.equal(p.view.discarded, 1)
})

test('interrupt, disconnect, reconnect and selection invalidate in-flight work', () => {
  const {p, jobs} = setup()
  p.dispatch({type: 'query'})
  p.dispatch({type: 'interrupt'})
  jobs.pop()!()
  assert.equal(p.view.discarded, 1)
  p.dispatch({type: 'reroll', slot: 0})
  select(p, 2)
  jobs.pop()!()
  assert.deepEqual(p.view.facts.cards, [null, null, null])
  p.dispatch({type: 'query'})
  p.dispatch({type: 'disconnect'})
  p.dispatch({type: 'deal'})
  assert.equal(p.view.connected, false)
  assert.deepEqual(p.view.facts.cards, [null, null, null])
  p.dispatch({type: 'connect'})
  const fresh = p.view
  jobs.pop()!()
  assert.deepEqual(p.view, fresh)
})

test('IPC rejects unknown commands, extra keys, invalid slots, and oversized facts', () => {
  for (const input of [null, 1, {}, [], {type:'open'}, {type:'goal',value:'bad'},
    {type:'query',url:'x'}, {type:'select',slot:3}, {type:'reroll',slot:'1'},
    {type:'flag',value:'a'.repeat(121)}, {type:'item',value:'x\n'}]) {
    assert.equal(validAction(input), false)
  }
  assert.ok(validAction({type:'select',slot:0,epoch:1,revision:1}))
})
