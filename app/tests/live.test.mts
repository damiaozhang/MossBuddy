import assert from 'node:assert/strict'
import { attached, media, MockSocket, ref } from './voice-fixture.mjs'
import test from 'node:test'
import type WebSocket from 'ws'
import { diagnostic, LiveController } from '../src/main/live.mjs'
import { LiveSession, validCommand, gatewayFailure } from '../src/main/protocol.mjs'
import { Playback } from '../src/renderer/playback.js'
import type { VoiceEvent } from '../src/voice.js'

const prepare={type:'prepare',consent:true,minutes:1}
test('429 distinguishes concurrent sessions and rate limits without exposing gateway details',()=>{
  assert.match(gatewayFailure(429,'{"error":{"code":"concurrency_limit_exceeded"}}'),/并发/)
  assert.match(gatewayFailure(429,'{"error":{"type":"rate_limit_error"}}'),/频率/)
  const {socket,events}=setup()
  socket.emit('unexpected-response',null,{statusCode:429,headers:{'retry-after':'20'},destroy(){}})
  const e=events.at(-1)
  assert.ok(e?.type==='state'&&e.message.includes('20 秒'))
})
function setup() {
  const events:VoiceEvent[]=[]
  const socket=new MockSocket()
  const http:number[]=[]
  const ctl=new LiveController('test',ev=>events.push(ev),()=>socket as unknown as WebSocket,status=>http.push(status))
  const id=ctl.handle(prepare)
  assert.ok(ctl.canRequestMic)
  assert.equal(ctl.handle(prepare),0)
  ctl.handle({type:'connect',id})
  assert.ok(!ctl.canRequestMic)
  function activate() {
    socket.emit('open')
    socket.event('session_attached',attached)
    socket.event('session.updated',{error:'',reply_language:'zh'})
    socket.event('media.configured',media)
  }
  const actions=()=>socket.sent.map(r=>r.action)
  const audio=()=>events.filter(e=>e.type==='audio')
  return {events,socket,ctl,activate,actions,audio,id,http}
}

test('W07 · no key, no consent, invalid duration and arbitrary destinations do not open a socket',()=>{
  const ctl=new LiveController('',()=>assert.fail(),()=>assert.fail())
  assert.equal(ctl.handle(prepare),0)
  assert.equal(ctl.available,false)
  for (const c of [{...prepare,consent:false},{...prepare,minutes:3},{...prepare,url:'http://example.com'},
    {type:'mic',id:1,pcm:new Uint8Array(641)},{type:'stopped',id:1,run:1,partial:NaN}]) {
    assert.ok(!validCommand(c))
  }
  assert.ok(diagnostic())
})

test('W08 · 401/403/429 are actionable, terminate once and never retry',()=>{
  for (const [code,pattern] of [[401,/鉴权/],[403,/权限/],[429,/受限/]] as const) {
    const {ctl,socket,events,http}=setup()
    socket.emit('unexpected-response',null,{statusCode:code,destroy(){}})
    assert.deepEqual(http,[code])
    socket.emit('close',1006)
    socket.emit('error',new Error('private'))
    assert.ok(!ctl.busy)
    assert.equal(socket.readyState,3)
    const last=events.at(-1)
    assert.ok(last?.type==='state' && last.phase==='idle')
    assert.match(last.message,pattern)
    assert.doesNotMatch(JSON.stringify(events),/private|Bearer/)
  }
})

test('W08 · timeout and mismatched session or media negotiation fail closed',()=>{
  for(const step of ['timeout','scope','config','format']){
    const {socket,ctl,actions}=setup()
    socket.emit('open')
    socket.event('session_attached',{...attached,memory_scope:step==='scope'?'user':'session'})
    socket.event('session.updated',{error:step==='config'?'invalid':'',reply_language:'zh'})
    if(step==='timeout') socket.emit('error',new Error('timeout'))
    else socket.event('media.configured',{...media,playback:'server'})
    assert.ok(!ctl.busy)
    assert.ok(!actions().includes('mic_state'))
  }
  const session=new LiveSession(1,1,{show(){},send(){},dispose(){}},'')
  session.prepare()
  session.expire()
  assert.equal(session.phase,'idle')
})

test('W09 · bidirectional PCM, muted input gate, corrected subtitles and no samples after end',()=>{
  const {socket,ctl,activate,events,actions,id}=setup()
  const sample={type:'mic',pcm:new Uint8Array(640),id}
  ctl.handle(sample)
  assert.deepEqual(actions(),[])
  activate()
  assert.deepEqual(actions(),['attach_session','session.update','media.mode','media.configure','mic_state'])
  assert.deepEqual(socket.sent[0],{action:'attach_session',memory_scope:'session'})
  assert.doesNotMatch(JSON.stringify(socket.sent),/video.state|session.thinking.append/)
  assert.match(JSON.stringify(socket.sent),/lookup_hextech/)
  socket.event('input.transcript.done',{turn:'t',text:'a'})
  socket.event('input.transcript.revised',{turn:'t',text:'b'})
  const lines=events.filter(e=>e.type==='caption')
  assert.equal(lines[0].turn,lines[1].turn)
  assert.equal(lines[1].text,'b')
  socket.chunk('one')
  ctl.handle(sample)
  ctl.handle({type:'mute',id,muted:true})
  ctl.handle(sample)
  ctl.handle({type:'mute',id,muted:false})
  ctl.handle(sample)
  ctl.handle({type:'end',id})
  ctl.handle(sample)
  ctl.handle({type:'end',id})
  assert.equal(actions().filter(x=>x==='mic').length,2)
  assert.equal(actions().filter(x=>x==='session.close').length,1)
  socket.event('session.closed',{usage:{audio_duration_ms:2000}})
  assert.ok(!ctl.busy)
  assert.match(JSON.stringify(events.at(-1)),/2 秒/)
})

test('W10 · partial playout is 80 ms, stale chunks stay silent, next turn plays',()=>{
  const {ctl,socket,activate,actions,events,audio,id}=setup()
  activate()
  socket.chunk('a')
  socket.chunk('b')
  socket.event('input.speech.started')
  assert.ok(!events.some(e=>e.type==='stop'))
  socket.event('response.audio.stop',ref)
  const [first,second]=audio()
  ctl.handle({type:'played',id,chunk:first.chunk})
  ctl.handle({type:'stopped',id,run:second.run,partial:80})
  assert.deepEqual(socket.sent.slice(-2),[
    {action:'playback.chunk.completed',...ref,chunk_id:'a'},
    {action:'playback.stopped',...ref,played_audio_ms:80}
  ])
  socket.chunk('late')
  socket.event('response.audio.done',ref)
  ctl.handle({type:'played',id,chunk:second.chunk})
  assert.equal(audio().length,2)
  const next={run_id:'r2',turn_id:'t2'}
  socket.chunk('c',next)
  socket.event('response.audio.done',next)
  assert.equal(actions().includes('playback.completed'),false)
  ctl.handle({type:'played',id,chunk:audio()[2].chunk})
  assert.deepEqual(actions().slice(-2),['playback.chunk.completed','playback.completed'])
  ctl.abort()
})

test('W10 · a cut before the first sample discards late audio and text for that reply only',()=>{
  const {ctl,activate,socket,audio,events,id}=setup()
  activate()
  socket.event('response.created',ref)
  ctl.handle({type:'cut',id})
  socket.chunk('late')
  socket.event('output.transcript.updated',{...ref,text:'late'})
  assert.equal(audio().length,0)
  assert.ok(!events.some(e=>e.type==='caption'))
  const next={run_id:'r2',turn_id:'t2'}
  socket.event('response.created',next)
  socket.chunk('ok',next)
  assert.equal(audio().length,1)
  ctl.abort()
})

test('W10 · output clock rather than queued buffer length sets the stop position',()=>{
  let now=0
  const clock={
    currentTime:0,destination:{},getOutputTimestamp:()=>({contextTime:now}),
    createBufferSource:()=>({connect(){},start(){},stop(){},disconnect(){}}),
    createBuffer:(_channels:number,n:number)=>({getChannelData:()=>new Float32Array(n),duration:n/48000})
  }
  const heard:number[]=[]
  const player=new Playback(clock as unknown as AudioContext,c=>heard.push(c))
  try {
    for (const i of [1,2,3]) player.add(7,i,new Uint8Array(new Int16Array(4800).fill(8192).buffer))
    assert.deepEqual(heard,[])
    assert.equal(player.level,0)
    now=.050
    assert.equal(player.level,.25)
    now=.008+.100+.080
    assert.equal(player.stop(7),80)
    assert.deepEqual(heard,[1])
    assert.ok(!player.playing)
    assert.equal(player.level,0)
  } finally {player.dispose()}
})

test('W27 · timeout ends streaming and missing usage receipt cannot block indefinitely',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {ctl,activate,actions,id}=setup()
  activate()
  t.mock.timers.tick(60000)
  assert.equal(actions().at(-1),'session.close')
  ctl.handle({type:'mic',id,pcm:new Uint8Array(640)})
  assert.equal(actions().at(-1),'session.close')
  t.mock.timers.tick(5000)
  assert.ok(!ctl.busy)
})
