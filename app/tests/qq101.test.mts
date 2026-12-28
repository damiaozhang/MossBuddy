import {hasPack} from '../src/data/local.mjs'
import test from 'node:test'
const packTest=hasPack?test:test.skip
import assert from 'node:assert/strict'
import { byId,library } from '../src/data/augments.mjs'

packTest('101 · named rows join by ID and name with sequential global rank, without replacing KIWI tiers',()=>{
  const rows=library.all.flatMap(a=>a.qq?[a.qq]:[]).sort((a,b)=>a.rank-b.rank)
  assert.equal(rows.length,235)
  assert.deepEqual(rows.map(r=>r.rank),Array.from({length:235},(_,i)=>i+1))
  assert.deepEqual(rows.filter(r=>r.tier!==byId.get(r.id)?.tier).map(r=>r.id),[2010,2078])
  assert.deepEqual(library.all.filter(a=>!a.qq).map(a=>a.id),[1343,2080,2109,2126,3170,3171,3172,3173])
  assert.equal(rows.filter(r=>r.recommended.length>0).length,225)
  assert.equal(rows.filter(r=>r.heroDate && r.heroDate!==library.qq.date).length,7)
  for(const [i,r] of rows.entries()){
    assert.equal(r.name,byId.get(r.id)?.name)
    if(i)assert.ok(rows[i-1].reliable>=r.reliable)
    assert.ok(r.winRate>=0&&r.winRate<=100&&r.pickRate>=0&&r.pickRate<=100)
    assert.ok(r.recommended.length<=5)
    assert.equal(new Set(r.recommended).size,r.recommended.length)
    assert.ok(r.recommended.every(id=>library.qq.heroes[id].name))
  }
})
packTest('101 · steel stats use percent units, ranking skips excluded rows, and no community alias is invented',()=>{
  const a=byId.get(1152)!
  assert.equal(a.communityId,undefined)
  const r=a.qq!
  assert.deepEqual([r.rank,r.prior,r.reliable,r.winRate,r.pickRate,r.sample],[19,23,2.09,52.4,2.89,12397625])
  assert.deepEqual(r.recommended.map(id=>library.qq.heroes[id].name),['赛恩','黛安娜','瑟提','塔姆','克烈'])
})
