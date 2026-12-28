// Explicit dev-only launch. Synthetic 16 kHz mono WAV only. No device or display access.
import {LiveController} from '../src/main/live.mjs'
import {readFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
const key=process.env.MOSS_API_KEY
delete process.env.MOSS_API_KEY
assert.ok(key&&process.argv.includes('--paid-memory-test')&&process.argv.includes('--permit-two'))
const inputs=new Map<string,string>()
let state='',caption='',question='',audios=0,restored=0,last=0
const ctl=new LiveController(key,e=>{
  if(e.type==='state'){
    state=e.phase
    console.log('call',e.id,state,e.message)
  }
  if(e.type==='memory')restored=e.count
  if(e.type==='progress'&&e.kind==='video')assert.equal(e.ms,0)
  if(e.type==='caption'){
    if(e.who==='model')caption=e.text
    else {
      inputs.set(e.turn,e.text)
      question=[...inputs.values()].join(' ')
    }
  }
  if(e.type==='audio'){
    audios++;last=Date.now()
    setImmediate(()=>ctl.handle({type:'played',id:e.id,chunk:e.chunk}))
  }
},undefined,code=>console.log('HTTP',code))
const until=async(fn:()=>boolean,ms:number)=>{
  const end=Date.now()+ms
  while(!fn()&&Date.now()<end)await wait(50)
  assert.ok(fn(),'Timed out in '+state)
}
try{
  for(let i=0;i<2;i++){
    inputs.clear()
    caption=question=''
    restored=audios=0
    const wav=readFileSync('out/kiwi-test/memory-test-'+i+'.wav')
    const data=wav.indexOf('data')
    assert.ok(data>=36&&wav.readUInt32LE(24)===16000&&wav.length<320000)
    const audio=wav.subarray(data+8)
    const id=ctl.handle({type:'prepare',minutes:1,consent:true,remember:true})
    assert.ok(id&&ctl.handle({type:'connect',id}))
    await until(()=>state==='active'||state==='idle',13000)
    assert.equal(state,'active')
    console.log('restored',restored)
    if(i===1)assert.ok(restored>0)
    const start=performance.now()
    for(let packet=0;packet<1100&&ctl.busy;packet++){
      const pcm=new Uint8Array(640)
      if(packet>=25)pcm.set(audio.subarray((packet-25)*640,(packet-24)*640))
      ctl.handle({type:'mic',id,pcm})
      if(audios&&caption&&Date.now()-last>1400)break
      await wait(Math.max(0,start+20*(packet+1)-performance.now()))
    }
    console.log('test utterance',question,'reply',caption,'audio chunks',audios)
    ctl.handle({type:'end',id})
    await until(()=>!ctl.busy,6500)
    assert.ok(audios>0)
    if(i===0){
      assert.ok(restored>0&&question.length>0)
      // Space out new calls after the gateway rate-limited consecutive connections.
      await wait(63000)
    }else assert.match(caption,/蓝色鲸鱼/)
  }
  assert.ok(ctl.handle({type:'forget'}))
  console.log('MEMORY PASS')
}finally{ctl.abort()}
