// Explicit, one-session cloud check. Never imported by the ordinary UI or offline tests.
import {mkdirSync,writeFileSync} from 'node:fs'
import {LiveController} from './live.mjs'
import {explain} from '../data/hero101.mjs'
import {byId} from '../data/augments.mjs'
import {gatewayFailure} from './protocol.mjs'

const key=process.env.MOSS_API_KEY?.trim()
delete process.env.MOSS_API_KEY
if(!key||!process.argv.includes('--one-paid-request')){
  console.error('缺少本次授权或本机密钥，未连接。')
  process.exit(2)
}
const opening=explain({hero:81,ids:[3088,1996,3060]},byId)
if(!opening||opening.slot!==1)throw new Error('Missing replay example')
try{
  const response=await fetch('https://api.moss.cn/v1/models',{
    headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(10000),redirect:'error'
  })
  if(!response.ok){
    console.log('模型列表',response.status,gatewayFailure(response.status,await response.text()))
    process.exit(3)
  }
  const {data}=await response.json() as {data:{id:string}[]}
  console.log('模型列表鉴权通过',data.some(row=>row.id==='moss-live-1.1')?'含 moss-live-1.1':'未列出 moss-live-1.1')
}catch{console.log('无法获取模型列表，未启动付费会话。');process.exit(3)}
const audio:Buffer[]=[]
let total=0,deadline=0
const timers=new Set<ReturnType<typeof setTimeout>>()
const timeout=setTimeout(()=>controller.abort(),60000)
const controller=new LiveController(key,event=>{
  if(event.type==='audio'){
    total+=event.pcm.byteLength
    if(total>96_000*55)return controller.abort()
    audio.push(Buffer.from(event.pcm))
    // Drain the PCM queue at real time without ever opening the speaker.
    deadline=Math.max(deadline,performance.now())+event.pcm.byteLength/96
    const timer=setTimeout(()=>{
      timers.delete(timer)
      controller.handle({type:'played',id:event.id,chunk:event.chunk})
    },deadline-performance.now())
    timers.add(timer)
  }
  if(event.type==='stop')controller.abort()
  if(event.type!=='state')return
  console.log(event.phase,event.message)
  if(event.phase!=='idle')return
  clearTimeout(timeout)
  for(const timer of timers)clearTimeout(timer)
  if(!event.message.startsWith('讲解已播完')||total<96000||!audio.some(x=>x.some(v=>v!==0))){
    process.exitCode=1
    return
  }
  const header=Buffer.alloc(44)
  header.write('RIFF');header.writeUInt32LE(total+36,4);header.write('WAVEfmt ',8)
  header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22)
  header.writeUInt32LE(48000,24);header.writeUInt32LE(96000,28)
  header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(total,40)
  mkdirSync('out/kiwi-test',{recursive:true})
  writeFileSync('out/kiwi-test/moss-opening.wav',Buffer.concat([header,...audio]))
  console.log('MOSS-Live PASS',audio.length,'chunks',total/96000,'seconds')
})
if(!controller.narrate(opening.text)){clearTimeout(timeout);process.exitCode=1}
