import {ipcMain,type WebContents} from 'electron'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import type WebSocket from 'ws'
import {LiveController} from '../src/main/live.mjs'
import {Narrator} from '../src/main/narrator.mjs'
import {MockSocket,attached,media,ref} from './voice-fixture.mjs'

const dir='out/kiwi-test/'
const sockets:MockSocket[]=[]
export function mockGuide(wc:WebContents,scope:(mode:unknown)=>void){
  assert.ok(process.argv.includes('--smoke'))
  const ctl=new LiveController('mock',e=>wc.send('voice:event',e),()=>{
    const socket=new MockSocket()
    sockets.push(socket)
    setTimeout(()=>{
      socket.emit('open')
      socket.event('session_attached',attached)
      socket.event('session.updated',{error:'',reply_language:'zh'})
      socket.event('media.configured',media)
      setTimeout(()=>{
        socket.event('output.transcript.done',{...ref,text:'模拟的动态讲解'})
        for(let i=0;i<5;i++)socket.chunk(String(i))
        socket.event('response.audio.done',ref)
      },120)
    },25)
    return socket as unknown as WebSocket
  })
  const n=new Narrator(ctl,()=>{},true)
  function handler(key:string,fn:(...args:any[])=>unknown){
    ipcMain.removeHandler(key)
    ipcMain.handle(key,(e,...args)=>e.sender===wc?fn(...args):null)
  }
  handler('voice:available',()=>true)
  handler('review:window',(limit,consent)=>{scope('compare');n.scope='compare';return n.authorizeWindow(limit,consent)})
  handler('review:guide',pick=>n.guide(pick))
  handler('voice:command',cmd=>{
    const result=ctl.handle(cmd)
    const socket=sockets.at(-1)
    if(socket?.sent.at(-1)?.action==='session.close')socket.event('session.closed',{usage:{audio_duration_ms:500}})
    return result
  })
  ipcMain.on('review:stop',(_e,_reset,revoke)=>n.stop(revoke))
}
function wave(data:Buffer){
  const header=Buffer.alloc(44)
  header.write('RIFF');header.writeUInt32LE(data.length+36,4);header.write('WAVEfmt ',8)
  header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22)
  header.writeUInt32LE(48000,24);header.writeUInt32LE(96000,28)
  header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(data.length,40)
  return Buffer.concat([header,data])
}

export async function verifyGuide(wc:WebContents,paint:(i:number)=>Promise<number>,capture:(name:string)=>Promise<void>,paid:boolean){
  const js=(text:string)=>wc.executeJavaScript(text,true)
  const wait=async(test:string,ms=4000)=>{
    const stop=performance.now()+ms
    while(performance.now()<stop){
      if(await js(test))return
      await delay(30)
    }
    console.log(await js('[sourceTag.textContent,guideState.textContent,fastText.textContent,scanTip.textContent,parts.length]'))
    await capture('timeout')
    assert.fail('Timeout '+test)
  }
  // Record only what the verification renderer schedules in its muted context.
  await js(`(()=>{
    window.parts=[]
    const orig=AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start=function(when=0,...args){
      const at=Date.now()
      const pcm=Int16Array.from(this.buffer.getChannelData(0),v=>Math.round(v*32768))
      orig.call(this,when,...args)
      const bytes=new Uint8Array(pcm.buffer)
      let raw=''
      for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192))
      parts.push({at,when,data:btoa(raw)})
    }
  })()`)
  const rows=JSON.parse(readFileSync(dir+'film-result.json','utf8')).rows
  const results=[]
  await delay(1300)
  await paint(12)
  await delay(350)
  for(const index of (paid?[0,3,7]:[0])){
    await js('parts.length=0')
    const start=await paint(index)
    await wait('parts.length>0')
    assert.equal(await js('titles()'),rows[index].names.join(','))
    await wait('parts.length>1 || guideState.textContent.includes("超时") || guideState.textContent.includes("失败")',8500)
    if(!await js('parts.length>1')){
      await capture('no-voice')
      assert.fail(await js('guideState.textContent'))
    }
    if(!paid)await paint(11)
    await delay(350)
    await capture('active-'+index)
    await wait('guideState.textContent.includes("讲解已播完")',30000)
    const info=await js('({caption:guideCaption.textContent,status:guideState.textContent,parts})')
    const [cue,first]=info.parts
    const offset=Math.round((first.when-cue.when)*48000)
    const intro=Buffer.from(cue.data,'base64')
    assert.ok(offset*2>=intro.length)
    const gap=Math.round((offset*2-intro.length)/96)
    const end=Math.max(...info.parts.map((p:any)=>Math.round((p.when-cue.when)*48000)+Buffer.from(p.data,'base64').length/2))
    assert.ok(end<48000*40)
    const all=Buffer.alloc(end*2)
    for(const part of info.parts)Buffer.from(part.data,'base64').copy(all,Math.round((part.when-cue.when)*48000)*2)
    const report={index,positionMs:cue.at-start,firstCloudMs:first.at-start,queueGapMs:gap,durationMs:Math.round(all.length/96),caption:info.caption,receipt:info.status}
    console.log('WINDOW VOICE',report)
    results.push(report)
    if(paid){
      assert.ok(all.subarray(offset*2).some(x=>x!==0))
      if(index===7&&info.caption){
        assert.match(info.caption,/捐赠.*瞄准镜/)
        assert.doesNotMatch(info.caption,/虚幻武器/)
      }
      writeFileSync(dir+'dynamic-'+index+'.wav',wave(all))
      writeFileSync(dir+'dynamic-latency.json',JSON.stringify(results,null,2))
    }
  }
  if(!paid){
    await paint(3)
    await wait('guideState.textContent.includes("正在讲解")')
    await paint(10)
    await wait('titles().includes("循环往复") && guideState.textContent.includes("正在讲解")')
    wc.send('diag:toggle')
    await wait('toggleGuide.textContent==="继续讲解"&&!cloudState.classList.contains("on")')
    await delay(200)
    assert.equal(sockets.length,3)
    assert.ok(sockets.every(s=>s.readyState===3))
    assert.ok(sockets.every(s=>s.sent.some(p=>p.action==='mic_state'&&p.enabled===false)))
    assert.ok(sockets.every(s=>s.sent.filter(p=>p.action==='response.create').length===1))
    assert.ok(JSON.stringify(sockets[1].sent).includes('屹立不倒'))
    assert.ok(JSON.stringify(sockets[2].sent).includes('循环往复'))
    sockets[1].chunk('late')
    const before=await js('parts.length')
    await paint(0)
    await wait('fastTime.textContent.includes("比较")&&titles().includes("单曲红人")')
    assert.equal(await js('parts.length'),before)
    await js('toggleGuide.click()')
    await wait('parts.length>'+before)
    assert.equal(sockets.length,3)
  }
  await paint(4)
  await wait('titles().includes("鼓声暴起")')
  await delay(300)
  assert.ok(await js('guideState.textContent.includes("额度已用完")&&!cloudState.classList.contains("on")'))
  await js('endScan.click()')
  await wait('frame.hidden&&fastPanel.hidden')
  console.log(paid?'PAID DYNAMIC PASS':'MOCK DYNAMIC PASS')
  if(paid)writeFileSync(dir+'dynamic-pass.json',JSON.stringify(results,null,2))
}
