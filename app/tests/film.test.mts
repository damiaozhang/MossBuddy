import {hasPack} from '../src/data/local.mjs'
import {test} from 'node:test'
const packTest=hasPack?test:test.skip
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import type {FilmEvent,Moment,ReviewNote} from '../src/shared.js'
import {FilmReader} from '../src/main/film.mjs'
import {groupMoments,recordChoice,priorHero} from '../src/rounds.js'
import {report} from '../src/main/report.mjs'
import {LiveController} from '../src/main/live.mjs'
import {Narrator} from '../src/main/narrator.mjs'
import {MockSocket,attached,media,ref} from './voice-fixture.mjs'
import type WebSocket from 'ws'

const moments:Moment[]=[
  {at:0,ids:[3088,1996,3060]},{at:10,ids:[1092,1996,3060]},
  {at:21,ids:[1071,1384,1029]},{at:75,ids:[1074,1384,1029]}
]
const notes=():ReviewNote[]=>moments.map(()=>({hero:81,mine:null,via:'direct',star:false}))
test('Rounds preserve a shared slot, split on a long gap, and record one manual choice',()=>{
  const groups=groupMoments(moments)
  assert.deepEqual(groups.map(g=>g.round),[1,1,2,3])
  assert.deepEqual(groups[1].changed,[true,false,false])
  const rows=notes()
  recordChoice(rows,groups,2,1)
  recordChoice(rows,groups,1,0)
  recordChoice(rows,groups,0,2)
  assert.deepEqual(rows.map(s=>s.mine),[2,null,1,null])
  recordChoice(rows,groups,0,null)
  assert.equal(rows[0].mine,null)
})
test('Missing portrait requires two recent matching observations before the shot',()=>{
  const observations=[{at:0,id:81},{at:5,id:81},{at:20,id:887},{at:25,id:887}]
  assert.equal(priorHero(observations,3),undefined)
  assert.equal(priorHero(observations,10),81)
  assert.equal(priorHero(observations,23),undefined)
  assert.equal(priorHero(observations,26),887)
  assert.equal(priorHero(observations,96),undefined)
})
packTest('Export uses typed notes and trusted local cards, with no active content or paths',()=>{
  const rows=notes()
  rows[0].star=true;rows[0].mine=2
  const html=report(moments,rows,false)!
  assert.match(html,/部分结果/)
  assert.match(html,/中间的升级：耀光/)
  assert.match(html,/重点 1 组/)
  assert.doesNotMatch(html,/https?:|<script|file:|<img|data:image/i)
  for(const patch of [{mine:3},{hero:99999},{star:1},{text:'bad'},{via:'__proto__'},{hero:null}]){
    assert.equal(report(moments,[{...rows[0],...patch},...rows.slice(1)],true),null)
  }
  rows[1].mine=0
  assert.equal(report(moments,rows,true),null)
  assert.equal(report(moments,rows.slice(1),true),null)
})
packTest('Cloud narration budget counts network failures and is revoked by stop and source change',()=>{
  const connections:MockSocket[]=[]
  const ctl=new LiveController('mock',()=>{},()=>{
    const socket=new MockSocket()
    connections.push(socket)
    return socket as unknown as WebSocket
  })
  const narrator=new Narrator(ctl,()=>{},true)
  const say=()=>narrator.say({hero:81,ids:moments[0].ids},'moss',true)
  assert.equal(narrator.authorize(1),false)
  narrator.scope='replay'
  for(const bad of [0,2,4,'5',undefined,6])assert.equal(narrator.authorize(bad),false)
  assert.ok(narrator.authorize(3))
  for(let i=0;i<3;i++){
    assert.ok(say()>0)
    assert.equal(say(),0)
    assert.equal(narrator.authorize(5),false)
    connections[i].emit('error',new Error('offline'))
    assert.ok(!ctl.busy)
  }
  assert.equal(say(),0)
  assert.ok(narrator.authorize(5))
  narrator.stop(true)
  assert.equal(say(),0)
  assert.ok(narrator.authorize(5))
  narrator.scope='image'
  assert.equal(say(),0)
  assert.equal(connections.length,3)
})
test('An empty or failed cloud reply cannot be reported as played',()=>{
  for(const action of ['response.audio.done','response.ended']){
    const ws=new MockSocket()
    let outcome=''
    const ctl=new LiveController('mock',event=>{
      if(event.type==='state'&&event.phase==='idle')outcome=event.message
    },()=>ws as unknown as WebSocket)
    ctl.narrate('fixture')
    ws.emit('open')
    ws.event('session_attached',attached)
    ws.event('session.updated',{error:'',reply_language:'zh'})
    ws.event('media.configured',media)
    ws.event(action,{...ref,status:'failed'})
    assert.equal(ws.sent.at(-1)?.action,'session.close')
    assert.ok(!ws.sent.some(p=>p.action==='playback.completed'))
    ws.event('session.closed',{})
    assert.match(outcome,/本机播报/)
  }
})
test('Stalled, crashed and replaced workers terminate once and do not mix film events',{timeout:10000},async()=>{
  const dir=mkdtempSync(join(tmpdir(),'moss-test-'))
  const file=join(dir,'stub.mp4')
  writeFileSync(file,Buffer.from('0000ftypisom'))
  const worker=(script:string)=>spawn(process.execPath,['-e',script],{windowsHide:true,stdio:'pipe'})
  const received:FilmEvent[]=[]
  const send=(e:FilmEvent)=>received.push(e)
  try{
    const hung=new FilmReader(()=>worker('setInterval(()=>{},1000)'),80)
    await hung.read(file,send)
    assert.equal(received.length,1)
    assert.match(JSON.stringify(received),/已停止/)
    const broken=new FilmReader(()=>worker("console.log('invalid')"))
    await broken.read(file,send)
    assert.equal(received.length,2)
    let i=0
    const reader=new FilmReader(()=>worker(++i===1?'setInterval(()=>{},1000)':"console.log(JSON.stringify({kind:'done',at:12,frames:300}))"))
    const old=reader.read(file,send)
    const current=reader.read(file,send)
    await Promise.all([old,current])
    reader.stop()
    assert.deepEqual(received.map(e=>e.kind),['error','error','done'])
  }finally{unlinkSync(file);rmdirSync(dir)}
})
