import {hasPack} from '../src/data/local.mjs'
import {dataFile} from '../src/data/local.mjs'
import test from 'node:test'
const packTest=hasPack?test:test.skip
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { byId, byName, compareAugments, communityAvailable, library, resolveChampion } from '../src/data/augments.mjs'
import { Practice, validAction } from '../src/main/session.mjs'
import type { Slot } from '../src/shared.js'

function setup() {
  const callbacks: (()=>void)[] = []
  const practice = new Practice(() => {}, fn => callbacks.push(fn))
  const commit = (slot:Slot) => {
    const {epoch,revision} = practice.view.facts
    practice.dispatch({type:'select',slot,epoch,revision})
  }
  const put = (slot:Slot,id:number) => {
    const {epoch,revision} = practice.view.facts
    practice.dispatch({type:'place',slot,id,epoch,revision})
  }
  return {practice, callbacks, commit, put}
}

packTest('KIWI 16.24 · 244 source IDs, 243 named, 223 exact matches, no unresolved placeholders', () => {
  const raw = JSON.parse(readFileSync(dataFile('kiwi.json'), 'utf8'))
  assert.equal(raw.all.length,244)
  assert.equal(library.all.length,243)
  assert.equal(byId.size,243)
  assert.equal(byName.size,243)
  assert.equal(byId.has(3176),false)
  assert.deepEqual(['silver','gold','prismatic'].map(t=>library.all.filter(a=>a.tier===t).length),[71,99,73])
  assert.equal(library.all.filter(a=>a.communityId).length,223)
  assert.equal(library.unmatched.length,5)
  for (const a of library.all) {
    assert.ok(a.name && a.effect.trim() && a.tags.every(Boolean))
    assert.doesNotMatch(a.effect, /[@{}<>]|%i:|undefined|NaN/)
    assert.equal(byName.get(a.name)?.id,a.id)
  }
})

packTest('all 243 entries can be placed, inspected and confirmed without leaking across games', () => {
  const {practice:p, put, commit} = setup()
  library.all.forEach((a,i) => {
    const slot = (i % 3) as Slot
    p.dispatch({type:'reset'})
    assert.deepEqual(p.view.facts.picked,[])
    put(slot,a.id)
    assert.equal(p.view.facts.cards[slot],a.name)
    assert.equal(byName.get(p.view.facts.cards[slot]!)?.effect,a.effect)
    assert.deepEqual(p.view.facts.picked,[])
    commit(slot)
    assert.deepEqual(p.view.facts.picked,[a.name])
    assert.deepEqual(p.view.facts.cards,[null,null,null])
  })
})

packTest('normal deals reach the entire named pool and never mix tiers or repeat a slot', () => {
  const {practice:p} = setup()
  const reached = new Set<string>()
  for (let i=0;i<100;i++) {
    p.dispatch({type:'deal'})
    const hand = p.view.facts.cards.map(c=>byName.get(c!)!)
    assert.equal(new Set(hand.map(a=>a.tier)).size,1)
    assert.equal(new Set(hand.map(a=>a.name)).size,3)
    for (const card of hand) reached.add(card.name)
  }
  assert.equal(reached.size,243)
})

packTest('W16, W17 · unknown heroes, Gwen aliases, warning-only Shyvana and missing Ashe', () => {
  assert.ok(communityAvailable)
  for (const alias of ['剪刀妹','格温','灵罗娃娃',' ＧwＥＮ ']) assert.equal(resolveChampion(alias)?.id,'Gwen')
  assert.equal(resolveChampion('不认识的外号'),undefined)
  const {practice:p} = setup()
  const compare = (champion:string) => compareAugments({...p.view.facts,champion})!
  assert.ok(compare('格温')[0].notes.some(n=>n.includes('社区搭配')))
  const caution = compare('龙女')[2]
  assert.equal(caution.notes.length,0)
  assert.match(caution.cautions[0],/陷阱/)
  assert.ok(compare('寒冰').every(a=>a.notes.every(n=>!n.includes('社区搭配'))))
  assert.deepEqual(compare('龙女').map(c=>c.name),p.view.facts.cards)
})

packTest('W18 · no cross-mode alias; distinguish punctuation, hidden template and unrecognized slots', () => {
  const steel = byName.get('钢化你心')!
  assert.equal(steel.id,1152)
  assert.match(steel.effect,/300.*3 倍/)
  assert.equal(steel.communityId,undefined)
  assert.equal(byId.has(152),false)
  assert.equal(byName.has('任务：钢化你心'),false)
  assert.notEqual(byName.get('罪恶快感')?.id,byName.get('罪恶快感！')?.id)
  const {practice:p} = setup()
  for (const name of [null,'任务：钢化你心','别的模式']) {
    assert.equal(compareAugments({...p.view.facts,cards:['虚幻武器',name,'神射法师']}),undefined)
  }
})

packTest('W20 · IPC admits only known IDs in the current revision', () => {
  const {practice:p,put} = setup()
  const {epoch,revision} = p.view.facts
  const place = {type:'place',slot:1,epoch,revision,id:1048} as const
  assert.ok(validAction(place))
  for (const bad of [{id:152},{id:3176},{id:'1048'},{id:-1},{slot:5},{sql:'select'},{file:'x'},{url:'x'},{revision:1.2}]) {
    assert.equal(validAction({...place,...bad}),false)
  }
  for (const value of ['https://example.com','../file','SELECT *;']) assert.ok(!validAction({type:'hero',value}))
  put(1,1058)
  const before = p.view
  p.dispatch(place)
  assert.deepEqual(p.view,before)
  put(2,1058)
  assert.deepEqual(p.view,before)
})

packTest('W05 · late comparison cannot overwrite a reroll, manual correction, hero change or new game', () => {
  const {practice:p,callbacks,put} = setup()
  p.dispatch({type:'query'})
  const first = callbacks.shift()!
  p.dispatch({type:'reroll',slot:1})
  assert.equal(p.view.facts.cards[1],null)
  callbacks.shift()!()
  assert.equal(byName.get(p.view.facts.cards[1]!)?.tier,'gold')
  p.dispatch({type:'query'})
  callbacks.shift()!()
  const accepted = p.view.comparison
  assert.ok(accepted)
  first()
  assert.equal(p.view.comparison,accepted)
  put(1,1048)
  assert.equal(p.view.comparison,undefined)
  for (const change of [() => put(1,1152), () => p.dispatch({type:'hero',value:'龙女'}), () => p.dispatch({type:'reset'})]) {
    p.dispatch({type:'query'})
    change()
    callbacks.shift()!()
    assert.equal(p.view.comparison,undefined)
  }
})
