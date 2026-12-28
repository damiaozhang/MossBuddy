import {ipcMain,type WebContents} from 'electron'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {LiveController} from '../src/main/live.mjs'
import {Narrator} from '../src/main/narrator.mjs'
import type WebSocket from 'ws'
import {MockSocket,attached,media,ref} from './voice-fixture.mjs'

type Run=(s:string)=>Promise<unknown>
export async function recapSmoke(wc:WebContents,script:Run,click:Run,check:Run,capture:Run,setScope:(yes:boolean)=>void){
  assert.ok(process.argv.includes('--smoke'))
  const sockets:MockSocket[]=[]
  const ctl=new LiveController('mock',e=>wc.send('voice:event',e),()=>{
    const socket=new MockSocket()
    sockets.push(socket)
    return socket as unknown as WebSocket
  })
  const review=new Narrator(ctl,()=>{},true)
  const handler=(key:string,fn:(...args:any[])=>unknown)=>{
    ipcMain.removeHandler(key)
    ipcMain.handle(key,(e,...args)=>e.sender===wc?fn(...args):null)
  }
  let id=0
  handler('voice:available',()=>true)
  handler('voice:command',c=>ctl.handle(c))
  handler('review:authorize',limit=>review.authorize(limit))
  handler('review:speak',(p,m,c,b)=>review.say(p,m,c,b))
  handler('film:open',()=>++id)
  ipcMain.on('review:stop',(_e,reset,revoke)=>{
    if(reset)review.scope=null
    else review.stop(revoke)
  })
  ipcMain.on('film:begin',(_e,n)=>{
    setScope(true)
    review.scope='replay'
    wc.send('film:event',n,{kind:'start',total:900})
  })
  await wc.loadURL(wc.getURL())
  await check('document.querySelector("#message").textContent.includes("已检测")')
  const image=await script(`(()=>{
    window.AudioContext=class extends OfflineAudioContext{
      constructor(){super(1,48000,48000)}
      async resume(){} async close(){}
      getOutputTimestamp(){return {contextTime:1}}
    }
    window.selectValue=(id,value)=>{
      const el=document.getElementById(id)
      el.value=value
      el.dispatchEvent(new Event("change"))
    }
    const c=document.createElement('canvas');c.width=640;c.height=360
    return c.toDataURL('image/jpeg').split(',')[1]
  })()`)
  const begin=async()=>{
    await click('#pickFilm')
    await check('document.querySelector("#sourceTag").textContent.includes("15:00")')
    for(let i=0;i<12;i++){
      wc.send('film:event',id,{kind:'shot',at:i*60,ids:i%2?[3060,1996,3088]:[3088,1996,3060],image})
    }
    await check('document.querySelector("#moments").length===12')
  }
  const move=async (i:number)=>{
    await script('selectValue("moments","'+i*60+'")')
    await check('!document.querySelector("#openSummary").disabled')
  }
  async function correct(){
    await script('selectValue("selfHero","81")')
    await check('document.querySelector("#why").textContent.includes("耀光")')
  }
  await begin()
  await correct()
  await move(1)
  await correct()
  await move(0)
  await click('#briefSpeech')
  await click('#mossRead')
  assert.equal(await script('document.querySelector("#readLimit").value'),'1')
  await capture('recap-consent')
  await click('#cancelNarration')
  assert.equal(sockets.length,0)
  async function start(){
    await click('#mossRead')
    await click('#acceptNarration')
    await check('document.querySelector("#cloudState").classList.contains("on")')
    const ws=sockets.at(-1)!
    ws.emit('open')
    ws.event('session_attached',attached)
    ws.event('session.updated',{error:'',reply_language:'zh'})
    ws.event('media.configured',media)
    assert.equal(ws.sent.filter(x=>x.action==='response.create').length,1)
    assert.equal(ws.sent.find(x=>x.action==='mic_state')?.enabled,false)
    return ws
  }
  const first=await start()
  assert.ok(JSON.stringify(first.sent).includes('可靠收益领先3.24个百分点'))
  first.chunk('one')
  first.event('response.audio.done',ref)
  for(let i=0;i<60&&!first.sent.some(x=>x.action==='session.close');i++)await delay(25)
  assert.equal(first.sent.at(-1)?.action,'session.close')
  first.event('session.closed',{usage:{audio_duration_ms:100}})
  await check('document.querySelector("#stopNarration").hidden')
  await delay(1250)
  assert.equal(sockets.length,1)
  assert.equal(await script('document.querySelector("#moments").selectedIndex'),0)
  const failed=await start()
  failed.emit('error',new Error('simulated'))
  await check('document.querySelector("#talkState").textContent.includes("连接中断")')
  assert.ok(!ctl.busy)
  const interrupted=await start()
  wc.send('vision:privacy')
  await check('document.querySelector("#talkState").textContent.includes("休眠")')
  await delay(60)
  assert.ok(!ctl.busy)
  interrupted.chunk('late')
  assert.equal(sockets.length,3)
  await script(`(()=>{for(let n=0;n<100;n++)selectValue('moments',String((n%12)*60));selectValue('moments','60')})()`)
  await check('!document.querySelector("#openSummary").disabled && document.querySelector("#why").textContent.includes("单曲红人")')
  assert.equal(await script('document.querySelector("#matches b").textContent'),'单曲红人')
  wc.send('film:event',id,{kind:'error',message:'测试中断。'})
  await check('document.querySelector("#scanTip").textContent.includes("已保留 12 组")')
  await click('#openSummary')
  await check('document.querySelectorAll(".moment").length===12')
  await capture('recap-partial')
  await click('#closeSummary')
  await click('#endScan')
  const old=id
  await begin()
  wc.send('film:event',old,{kind:'error',message:'过期'})
  wc.send('film:event',old,{kind:'shot',at:999,ids:[1029,1152,1129],image})
  await delay(200)
  assert.equal(await script('document.querySelector("#moments").length'),12)
  await click('#practiceTab')
  assert.ok(await script('document.querySelector("#moments").length===0'))
  console.log('RECAP PASS · offline cloud consent, budget, failure, lock, 101 quick switches, partial results, old events')
}
