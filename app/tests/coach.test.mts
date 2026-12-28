import {hasPack} from '../src/data/local.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
const packTest=hasPack?test:test.skip
import type WebSocket from 'ws'
import { byId } from '../src/data/augments.mjs'
import { explain,roster,selfLabel } from '../src/data/hero101.mjs'
import { LiveController } from '../src/main/live.mjs'
import { Narrator } from '../src/main/narrator.mjs'
import {recordingFile} from '../src/main/film.mjs'
import {match} from '../src/main/recognize.mjs'
import {gatewayFailure} from '../src/main/protocol.mjs'
import { attached,media,MockSocket,ref } from './voice-fixture.mjs'
import type { VoiceEvent } from '../src/voice.js'

const pick={hero:887,ids:[1029,1152,1129]}

test('Gateway errors distinguish invalid credentials from permissions without exposing response text',()=>{
  const error=gatewayFailure(403,JSON.stringify({error:{message:'invalid API key: private',code:'111111'}}))
  assert.match(error,/密钥未通过验证/)
  assert.doesNotMatch(error,/private/)
  assert.match(gatewayFailure(403,'{}'),/密钥、模型权限/)
  assert.match(gatewayFailure(402,''),/余额/)
})

packTest('Replay accepts local video containers only and does not match shard titles',()=>{
  for(const path of ['https://example.invalid/film.mp4','//example/film.mp4','camera:0','data/hero101.json']){
    assert.equal(recordingFile(path),false)
  }
  assert.deepEqual(match([[1,'捐贈',470,20,40,24]],1000).ids,[null,1384,null])
  assert.deepEqual(match([[1,'法术强度碎片',100,20,126,22],[2,'生命值碎片',440,20,106,22],[3,'力量碎片',750,20,86,22]],1000).ids,[null,null,null])
})

packTest('Single-hero comparisons separate a clear lead, overlapping ranges and negative gains',()=>{
  const row=(ids:number[])=>explain({hero:81,ids},byId)!
  assert.match(row([3088,1996,3060]).text,/中间的升级：耀光.*咒刃.*3.24/)
  assert.match(row([3088,1996,3060]).brief!,/^伊泽瑞尔，选中间的升级：耀光，可靠收益领先3.24个百分点。$/)
  assert.equal(row([1071,1384,1029]).slot,undefined)
  assert.equal(row([1071,1384,1029]).close,true)
  assert.match(row([1074,1068,1077]).text,/不高于零.*中间的循环往复/)
  assert.match(row([1074,1068,1077]).brief!,/没正收益/)
})

packTest('Self identity requires an unambiguous labeled name, not a name from chat or the enemy team',()=>{
  assert.equal(roster.length,173)
  assert.equal(selfLabel(['格温','击杀：格温']),undefined)
  assert.equal(selfLabel(['我的英雄：格 温']),887)
  assert.equal(selfLabel(['使用英雄:Gwen','当前英雄：安妮']),undefined)
})
packTest('Replay analysis uses hero-specific gains and follows the selected slot after rerolls',()=>{
  const r=explain(pick,byId)!
  assert.equal(r.slot,0)
  assert.match(r.text,/格温.*左边的虚幻武器.*3.36/)
  assert.match(r.evidence,/334,104/)
  assert.equal(explain({...pick,ids:[1152,1129,1029]},byId)?.slot,2)
  for(const ids of [[1029,null,1152],[1029,1029,1152],[1029,1152,'1129']]){
    assert.equal(explain({...pick,ids},byId),null)
  }
  assert.equal(explain({...pick,extra:'invalid'},byId),null)
  assert.equal(explain({...pick,hero:99999},byId),null)
  assert.equal(explain({...pick,ids:[1029,1152,2126]},byId)?.slot,undefined)
  assert.equal(explain({...pick,ids:[1029,1004,1152]},byId)?.slot,undefined)
})
packTest('Replay speech requires consent and a review source, no mic, no image and close after playout',()=>{
  const ws=new MockSocket()
  const events:VoiceEvent[]=[]
  const controller=new LiveController('mock',e=>events.push(e),()=>ws as unknown as WebSocket)
  const review=new Narrator(controller,()=>{},true)
  assert.equal(review.say(pick,'moss',true),0)
  review.scope='replay'
  assert.equal(review.say(pick,'moss',true),0)
  assert.equal(review.authorize(6),false)
  assert.equal(review.authorize(1),true)
  assert.equal(review.say(pick,'moss',false),0)
  assert.equal(review.say({...pick,text:'arbitrary'},'moss',true),0)
  const id=review.say(pick,'moss',true)
  assert.ok(id>0)
  assert.equal(controller.canRequestMic,false)
  ws.emit('open')
  ws.event('session_attached',attached)
  ws.event('session.updated',{error:'',reply_language:'zh'})
  ws.event('media.configured',media)
  controller.handle({type:'mute',muted:false,id})
  controller.handle({type:'mic',pcm:new Uint8Array(640),id})
  assert.deepEqual(ws.sent.map(p=>p.action),['attach_session','session.update','media.configure','mic_state','response.create'])
  assert.equal(ws.sent[3].enabled,false)
  assert.deepEqual(ws.sent[4].response,{speech:explain(pick,byId)!.text,interrupt:false})
  ws.chunk('a')
  ws.event('response.audio.done',ref)
  const first=events.find(e=>e.type==='audio')!
  controller.handle({type:'played',id,chunk:first.chunk})
  assert.equal(ws.sent.at(-1)?.action,'session.close')
  ws.event('session.closed',{usage:{audio_duration_ms:500}})
  assert.ok(!controller.busy)
  assert.equal(review.say(pick,'moss',true),0)
})
test('Cancelling a review prevents late audio reaching the player',()=>{
  const ws=new MockSocket()
  const events:VoiceEvent[]=[]
  const controller=new LiveController('mock',e=>events.push(e),()=>ws as unknown as WebSocket)
  const review=new Narrator(controller,()=>{},true)
  review.scope='image'
  assert.equal(review.authorize(1),true)
  review.say(pick,'moss',true)
  review.stop()
  ws.emit('open')
  ws.chunk('late')
  assert.equal(events.filter(e=>e.type==='audio').length,0)
  assert.equal(controller.busy,false)
})
