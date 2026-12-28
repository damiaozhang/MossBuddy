import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import type WebSocket from 'ws'
import {callStyle,defaults,gigabytesPerHour,merge,validShortcut} from '../src/settings.js'
import {SettingsFile} from '../src/main/settings.mjs'
import {checkKey,cleanKey,VoiceCatalog,Vault} from '../src/main/account.mjs'
import {LiveController} from '../src/main/live.mjs'
import {attached,media,MockSocket} from './voice-fixture.mjs'
import {deniedKey,goodKey,seen,stubFetch} from './gateway-stub.mjs'
import type {VoiceEvent} from '../src/voice.js'

test('Settings keep valid fields, drop unknown ones and never let shortcuts collide',()=>{
  const next=merge(defaults,{volume:80,theme:'neon',name:'   ',minutes:7,apiKey:'x',__proto__:{pin:true},glow:'hex'})
  assert.deepEqual(next,{...defaults,volume:80,glow:'hex'})
  assert.deepEqual(merge(defaults,{keyMark:defaults.keyPause}),defaults)
  assert.equal(merge(defaults,{keyMark:'Alt+M'}).keyMark,'Alt+M')
  assert.deepEqual(merge(defaults,[1]),defaults)
  for(const bad of ['F8','Shift+A','Control','Control+Shift+Space','A','Control+F13'])assert.ok(!validShortcut(bad),bad)
  assert.ok(Math.abs(gigabytesPerHour('high')-4.56)<.02)
})

test('Settings survive a restart and a damaged file falls back to defaults',()=>{
  mkdirSync('out',{recursive:true})
  const dir=mkdtempSync('out/settings-unit-'),file=join(dir,'nested','settings.json')
  try{
    const first=new SettingsFile(file)
    assert.deepEqual(first.value,defaults)
    assert.ok(first.update({name:'阿莫',quality:'light'}))
    assert.equal(new SettingsFile(file).value.name,'阿莫')
    assert.doesNotMatch(readFileSync(file,'utf8'),/key"|Bearer/i)
    writeFileSync(file,'{broken')
    const damaged=new SettingsFile(file)
    assert.deepEqual(damaged.value,defaults)
    assert.ok(damaged.reset())
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('Pasted keys are normalised, malformed ones never reach the network',()=>{
  assert.equal(cleanKey('  Bearer '+goodKey+'\n'),goodKey)
  assert.equal(cleanKey('"'+goodKey+'"'),goodKey)
  for(const bad of ['','short','has space in the key','中文密钥中文密钥中文密钥',null,'x'.repeat(600)])assert.equal(cleanKey(bad),'')
})

test('Key check separates accepted, rejected, limited and offline',async()=>{
  assert.equal((await checkKey(goodKey,stubFetch)).state,'ok')
  assert.equal(seen.at(-1)!.url,'https://api.moss.cn/v1/models')
  const denied=await checkKey(deniedKey,stubFetch)
  assert.equal(denied.state,'rejected')
  assert.match(denied.message,/密钥未通过验证/)
  assert.ok(!denied.message.includes(deniedKey)&&!denied.message.includes('iam'))
  const busy=await checkKey(goodKey,async()=>new Response('{"error":{"type":"rate_limit_error"}}',{status:429}))
  assert.equal(busy.state,'limited')
  assert.equal((await checkKey(goodKey,async()=>new Response('oops',{status:503}))).state,'limited')
  assert.equal((await checkKey(goodKey,async()=>{throw Error('offline')})).state,'offline')
})

test('Voice catalog hides sample links and requests samples without the key',async()=>{
  const catalog=new VoiceCatalog(stubFetch),{ok,list}=await catalog.list(goodKey)
  assert.ok(ok&&list.length===5)
  assert.deepEqual(list[0],{id:'v-nuan',name:'暖暖',detail:'女声 · 温柔 · 自然',preview:true})
  assert.doesNotMatch(JSON.stringify(list),/https?:/)
  assert.ok((await catalog.preview('v-nuan'))!.length>44)
  assert.equal(seen.at(-1)!.auth,'')
  assert.equal(await catalog.preview('https://example.com'),null)
  assert.equal((await catalog.list(deniedKey)).ok,false)
})

test('Without the Windows helper a key is kept for this run only',async()=>{
  const vault=new Vault()
  assert.equal(vault.persistent,false)
  assert.ok(await vault.save(goodKey)&&await vault.forget())
  assert.equal(await new Vault('/missing/helper').save(goodKey),false)
})

function call(patch:object,voiceError=false){
  const events:VoiceEvent[]=[],socket=new MockSocket()
  let opened:unknown[]=[]
  const ctl=new LiveController('',e=>events.push(e),(...args)=>{opened=args;return socket as unknown as WebSocket})
  assert.equal(ctl.handle({type:'prepare',consent:true,minutes:1,screen:'ask'}),0)
  assert.ok(ctl.setKey(goodKey))
  const chosen=merge(defaults,patch)
  ctl.model=chosen.model
  ctl.style=callStyle(chosen)
  const id=ctl.handle({type:'prepare',consent:true,minutes:1,screen:'ask'})
  assert.ok(id&&!ctl.setKey('other'))
  ctl.handle({type:'connect',id})
  socket.emit('open')
  socket.event('session_attached',attached)
  if(voiceError)socket.event('error',{code:'invalid_public_request'})
  socket.event('session.updated',{error:'',reply_language:'zh'})
  socket.event('media.configured',media)
  return {ctl,socket,events,opened,update:socket.sent.find(p=>p.action==='session.update')!.session as {
    persona:{name:string;prompt:string};scenario:{preset:string;description:string};instructions:string}}
}
test('Saved persona, voice and model shape the next call',()=>{
  const {ctl,socket,opened,update}=call({voice:'v-mumu',name:'阿$&岚',tone:'coach',extra:'少用黑话',initiative:'eager',model:'moss-live-1.1-2026-12-03'})
  assert.deepEqual(opened,[goodKey,'moss-live-1.1-2026-12-03'])
  assert.deepEqual(socket.sent[1],{action:'change_voice',voice_name:'v-mumu'})
  assert.equal(update.persona.name,'阿$&岚')
  assert.match(update.persona.prompt,/教练[\s\S]*少用黑话/)
  assert.equal(update.scenario.preset,'eager')
  assert.ok(update.scenario.description)
  assert.ok(update.instructions.includes('开黑的阿$&岚')&&!update.instructions.includes('不要自行抢话')&&update.instructions.includes('主动搭一句短话'))
  ctl.abort()
})
test('Defaults send no voice request, and an unavailable voice does not end the call',()=>{
  const plain=call({})
  assert.ok(!plain.socket.sent.some(p=>p.action==='change_voice'))
  assert.ok(plain.update.instructions.includes('moss')&&plain.update.instructions.includes('不要自行抢话'))
  plain.socket.event('error',{})
  assert.ok(!plain.ctl.busy)
  const {ctl,events,socket}=call({voice:'gone'},true)
  assert.ok(events.some(e=>e.type==='defaultVoice'))
  assert.ok(events.some(e=>e.type==='state'&&e.phase==='active'))
  socket.event('error',{})
  assert.ok(!ctl.busy)
})
