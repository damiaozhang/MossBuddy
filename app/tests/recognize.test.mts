import {hasPack} from '../src/data/local.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
const packTest=hasPack?test:test.skip
import { match, Reader } from '../src/main/recognize.mjs'
import { byName,library } from '../src/data/augments.mjs'
import { Practice,validAction } from '../src/main/session.mjs'
import type { Action } from '../src/shared.js'

const id=(name:string)=>byName.get(name)!.id
packTest('W14 · all 243 titles map from separate OCR words, punctuation remains significant',()=>{
  for(const a of library.all){
    const glyphs=Array.from(a.name)
    const r=match(glyphs.map((c,i)=>[0,c,500-10*glyphs.length+i*20,20,18,20]),1000)
    assert.deepEqual(r.ids,[null,a.id,null])
  }
  assert.notEqual(id('罪恶快感'),id('罪恶快感！'))
  assert.deepEqual(match([[0,'虚却武器',100,20,80,20],[1,'获得更多力量',650,20,80,20]],1000).ids,[null,null,null])
})
packTest('W15 · positions use the title row, not the order in which OCR visits columns',()=>{
  assert.deepEqual(match([
    [1,'神射法师',720,180,90,24],[2,'力量',510,300,48,19],
    [3,'虚幻武器',160,182,90,24],[3,'钢化你心',460,178,90,24]
  ],1000).ids,['虚幻武器','钢化你心','神射法师'].map(id))
  assert.deepEqual(match([[1,'神射法师',720,180,90,24],[3,'虚幻武器',160,182,90,24]],1000).ids,
    [id('虚幻武器'),null,id('神射法师')])
})
packTest('W11 · reject malformed pixels and stale, duplicate or empty review imports',async()=>{
  const reader=new Reader()
  assert.equal((await reader.scan(1280,720,new Uint8Array(24))).error,'invalid')
  const p=new Practice(()=>{})
  const {epoch,revision}=p.view.facts
  const a=id('珠光护手')
  const cmd:Action={type:'review',epoch,revision,ids:[a,null,null]}
  assert.ok(validAction(cmd))
  for(const ids of [[null,null,null],[a,null,a],[a],[-10,null,null],new Array(3)]){
    assert.ok(!validAction({...cmd,ids}))
  }
  p.dispatch(cmd)
  assert.equal(p.view.facts.champion,'')
  assert.deepEqual(p.view.facts.picked,[])
  assert.deepEqual(p.view.facts.cards,['珠光护手',null,null])
  p.dispatch({type:'reset'})
  p.dispatch(cmd)
  assert.deepEqual(p.view.facts.cards,[null,null,null])
})
