import {hasPack} from '../src/data/local.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
const packTest=hasPack?test:test.skip
import {HeroHistory,sameTitles,titleMask,hasPanel} from '../src/window-logic.js'
import {byId} from '../src/data/augments.mjs'
import {windowComparison,windowRequest} from '../src/data/hero101.mjs'
import {Narrator} from '../src/main/narrator.mjs'
import {LiveController} from '../src/main/live.mjs'

packTest('Window comparison stays local unless the dedicated guide was authorized',()=>{
  const voice=new LiveController('test',()=>{},()=>assert.fail('unexpected connection'))
  const speaker=new Narrator(voice,()=>{},true)
  const pick={hero:81,ids:[3088,1996,3060]}
  assert.equal(speaker.explain(pick),null)
  speaker.scope='compare'
  assert.equal(speaker.authorize(1),false)
  assert.equal(speaker.say(pick,'moss',true),0)
  assert.equal(speaker.say(pick,'local',true),0)
  const row=speaker.explain(pick)!
  assert.equal(row.slot,1)
  assert.match(row.text,/中间.*耀光.*咒刃/)
  assert.equal(row.gains,undefined)
  assert.doesNotMatch(row.text,/胜率|百分点/)
  assert.equal(windowComparison({hero:81,ids:[1071,1384,1029]},byId)?.close,true)
  assert.equal(windowComparison({...pick,ids:[1996,3088,3060]},byId)?.slot,0)
  assert.equal(windowComparison({...pick,ids:[3088,3060,1996]},byId)?.slot,2)
  assert.equal(windowComparison({...pick,ids:[null,3060,1996]},byId),null)
})

packTest('Live guidance validates each combination, grounds the name and excludes third place from close calls',()=>{
  const main=windowRequest({hero:81,ids:[3088,1996,3060]},byId)!
  assert.ok(main.generate)
  assert.match(main.text,/伊泽瑞尔.*升级：耀光.*咒刃/)
  assert.doesNotMatch(main.text,/单曲红人|深红钴蓝闪光/)
  const pair=windowRequest({hero:81,ids:[1029,1071,1384]},byId)!
  assert.equal(pair.generate,false)
  assert.match(pair.text,/捐赠.*金币.*更万用的瞄准镜.*增加攻击距离/)
  assert.doesNotMatch(pair.text,/虚幻武器/)
  for(const pick of [{hero:81,ids:[null,1,3]},{hero:887,ids:[1029,1152,2126]},
    {hero:81,ids:[3088,1996,3060],prompt:'arbitrary'}])assert.equal(windowRequest(pick,byId),undefined)
})

packTest('Live guide budgets require explicit consent and do not carry across sources',()=>{
  const voice=new LiveController('test',()=>{},()=>{throw Error('mock connection failure')})
  const speaker=new Narrator(voice,()=>{},true)
  const pick={hero:81,ids:[3088,1996,3060]}
  assert.equal(speaker.authorizeWindow(3,true),false)
  speaker.scope='compare'
  assert.equal(speaker.guide(pick),null)
  assert.equal(speaker.authorizeWindow(1,false),false)
  assert.equal(speaker.authorizeWindow(50,true),false)
  assert.equal(speaker.authorizeWindow(1,true),true)
  assert.equal(speaker.guide({...pick,extra:123}),null)
  assert.equal(speaker.guide(pick)?.remaining,0)
  assert.equal(speaker.guide(pick),null)
  assert.equal(speaker.authorizeWindow(12,true),true)
  speaker.scope=null
  speaker.scope='compare'
  assert.equal(speaker.guide(pick),null)
})

test('Window portrait requires two agreeing observations for fallback and forgets stale or conflicting heroes',()=>{
  const memory=new HeroHistory()
  assert.equal(memory.observe(10,81),81)
  assert.equal(memory.observe(100),undefined)
  memory.observe(200,81)
  assert.equal(memory.observe(75010),81)
  assert.equal(memory.observe(75011),undefined)
  memory.observe(80000,81)
  memory.observe(80100,81)
  assert.equal(memory.observe(80500,887),887)
  assert.equal(memory.observe(81000),undefined)
})

test('Black screens, missing titles and a single swapped slot cannot confirm a stable panel',()=>{
  assert.equal(hasPanel(new Uint8ClampedArray(320*180*4)),false)
  const pixels=new Uint8ClampedArray(886*36*4)
  assert.equal(titleMask(pixels),undefined)
  const fill=(slot:number,x:number)=>{
    for(let y=10;y<24;y++)pixels.fill(244,(y*886+316*slot+x)*4,(y*886+316*slot+x+35)*4)
  }
  fill(0,60);fill(2,60)
  assert.equal(titleMask(pixels),undefined)
  fill(1,60)
  const mask=titleMask(pixels)!
  assert.ok(mask&&sameTitles(mask,mask.slice()))
  fill(1,120)
  assert.equal(sameTitles(mask,titleMask(pixels)!),false)
})
