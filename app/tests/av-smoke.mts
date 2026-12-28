import {ipcMain,type WebContents} from 'electron'
import {readFileSync,writeFileSync} from 'node:fs'
import {randomInt} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import type WebSocket from 'ws'
import {LiveController} from '../src/main/live.mjs'
import {attached,media,MockSocket} from './voice-fixture.mjs'

const out='out/kiwi-test/'
export async function testCompanion(wc:WebContents,scope:(mode:unknown)=>void,key?:string){
  const paid=key!==undefined
  const four=paid&&process.argv.includes('--four-build')
  assert.ok(paid?key&&process.argv.includes('--permit-one')&&process.argv.includes('--paid-av-test'):process.argv.includes('--smoke'))
  wc.setAudioMuted(true)
  const js=(s:string)=>wc.executeJavaScript(s,true)
  const click=(id:string)=>js('document.getElementById("'+id+'").click()')
  const shot=async(name:string)=>{
    wc.invalidate()
    await delay(150)
    const img=await wc.capturePage()
    if(!img.isEmpty())writeFileSync(out+'av-'+(four?'paid-four-':paid?'real-':'mock-')+name+'.png',img.toPNG())
  }
  const wait=async(expr:string,ms=5500)=>{
    const until=performance.now()+ms
    while(performance.now()<until){
      if(await js(expr))return
      await delay(50)
    }
    await shot('timeout')
    console.log(await js('[scanTip.textContent,heroSource.textContent,shareState.textContent,boardState.textContent,lookupState.textContent,document.querySelector("#message").textContent,lines.textContent]'))
    assert.fail('Timeout '+expr)
  }
  const socket=new MockSocket()
  let starts=0,frames=0,audio=0,mic=0,lookups=0,ack=0,auto=0,slots=0,chunkCount=0,played=0
  let lastAudio=0,switches=0
  let appearedAt=0
  const captions:string[]=[]
  const events:string[]=[]
  const ctl=new LiveController(key??'mock',e=>{
    if(e.type==='state'){console.log('State',e.phase,e.message);events.push(e.phase)}
    if(e.type==='progress'||e.type==='memory')console.log('Evidence',e)
    if(e.type==='features'){console.log('Negotiated',e);events.push('tools-'+e.tools)}
    if(e.type==='knowledge'){
      console.log('Knowledge',e.kind,e.choice,e.basis,appearedAt?Date.now()-appearedAt:0)
      if(e.kind==='lookup')lookups++
      if(e.kind==='confirmed')ack++
      if(e.kind==='advice'){
        auto++
        if(e.slot===(four?3:1))slots++
      }
    }
    if(e.type==='audio'){audio+=e.pcm.byteLength;lastAudio=Date.now();chunkCount++}
    if(e.type==='caption'&&e.who==='model')captions.push(e.text)
    if(!wc.isDestroyed())wc.send('voice:event',e)
  },paid?undefined:()=>{
    setTimeout(()=>{
      socket.emit('open')
      socket.event('session_attached',attached)
      socket.event('session.updated',{error:'',tools:['lookup_hextech'],reply_language:'zh'})
      socket.event('media.configured',{...media,video:{stream:{codec:'vp8',fps:6,max_long_side:960,bitrate_kbps:1000,keyframe_interval_ms:2000}}})
    },30)
    return socket as unknown as WebSocket
  },code=>console.log('HTTP',code))
  const hook=(channel:string,fn:(...args:any[])=>unknown)=>{
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel,(e,...args)=>e.sender===wc?fn(...args):null)
  }
  hook('voice:available',()=>true)
  if(!paid)hook('review:window',(limit,consent)=>consent===true&&limit===5)
  hook('voice:command',cmd=>{
    if(cmd.type==='prepare'&&(starts++>0||cmd.minutes!==1||!cmd.screen))return 0
    const ok=ctl.handle(cmd)
    if(ok&&cmd.type==='share')switches++
    if(ok&&cmd.type==='frame')frames++
    if(ok&&cmd.type==='mic')mic++
    if(ok&&cmd.type==='played')played++
    if(!paid&&cmd.type==='end')socket.event('session.closed',{usage:{audio_duration_ms:5000}})
    return ok
  })
  hook('vision:sources',kind=>[{token:'fixture',name:kind==='screen'?'模拟屏幕 · 仅匿名数字与测试牌面':'独立测试源 · 已遮挡的录像选牌区域'}])
  hook('vision:select',(token,mode)=>{
    assert.equal(token,'fixture')
    scope(mode)
    return true
  })
  try{
    await wc.loadURL(wc.getURL())
    await wait('!scanPage.hidden&&startLive.textContent==="开始通话"')
    const code=String(randomInt(2000,9900))
    const extra=readFileSync('out/window-test/3.jpg').toString('base64')
    const image=readFileSync('out/window-test/0.jpg').toString('base64')
    await js(`(async()=>{
      const canvas=window.sourceCanvas=document.createElement('canvas')
      canvas.width=1920;canvas.height=1080
      const ctx=canvas.getContext('2d')
      const img=await createImageBitmap(new Blob([Uint8Array.from(atob("${image}"),c=>c.charCodeAt(0))],{type:'image/jpeg'}))
      ctx.drawImage(img,0,0,1920,1080)
      const raw=ctx.getImageData(0,0,1920,1080)
      const img4=await createImageBitmap(new Blob([Uint8Array.from(atob("${extra}"),c=>c.charCodeAt(0))],{type:'image/jpeg'}))
      const source=document.createElement('canvas')
      source.width=1920;source.height=1080
      source.getContext('2d').putImageData(raw,0,0)
      window.codeMode='blank'
      window.redraw=()=>{
        if(codeMode==='black'){ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height);return}
        ctx.fillStyle='#14212F'
        ctx.fillRect(0,0,1920,canvas.height)
        if(codeMode===true){
          ctx.font='bold 330px Arial';ctx.fillStyle='#ffffee';ctx.textAlign='center';ctx.fillText('${code}',960,650)
        }else if(codeMode==='four'){
          for(let k=0;k<4;k++){
            const x=[592,1328,1328,960][k]
            ctx.drawImage(k===1?img4:source,x-176,220,352,510,408+k*368-176,220,352,510)
          }
          ctx.putImageData(raw,0,0,492,925,376,155)
        }else if(!codeMode){
          ctx.putImageData(raw,0,(canvas.height-1080)/2,400,220,1120,510)
          ctx.putImageData(raw,0,(canvas.height-1080)/2,492,925,376,155)
        }
        ctx.fillStyle='#64ac94';ctx.fillRect(3,3,(performance.now()%200)+40,14)
      }
      redraw();setInterval(redraw,70)
      navigator.mediaDevices.getDisplayMedia=async()=>window.feed=canvas.captureStream(15)
      window.requests=0
      navigator.mediaDevices.getUserMedia=async()=>{
        requests++
        window.inject=new AudioContext({sampleRate:16000})
        await inject.resume()
        window.dest=inject.createMediaStreamDestination()
        const quiet=inject.createConstantSource()
        quiet.offset.value=0
        quiet.connect(dest);quiet.start()
        return dest.stream
      }
      window.sayTest=async wave=>{
        const s=inject.createBufferSource()
        s.buffer=await inject.decodeAudioData(Uint8Array.from(atob(wave),c=>c.charCodeAt(0)).buffer)
        s.connect(dest)
        return new Promise(r=>{s.onended=()=>r(true);s.start()})
      }
    })()`)
    await shot('home')
    await click(paid?'startTogether':'pickGame')
    await wait('sourceList.querySelector("button")!==null')
    await js('sourceList.querySelector("button").click();sourceConsent.click();beginScan.click()')
    if(!paid){await wait('!fastPanel.hidden');await click('voiceTab')}
    await wait('!voicePage.hidden&&!callSource.hidden&&callPreview.videoWidth>0')
    await wait('boardState.textContent.includes("正在监测")')
    assert.equal(await js('requests'),0)
    assert.equal(starts,0)
    await shot('preview')
    await click('startLive')
    await wait('consent.open&&acceptCall.textContent.includes("共享")')
    await click('recordWithCall')
    assert.ok(await js('!recordWithCall.checked&&!acceptCall.textContent.includes("录制")'))
    await shot('consent')
    await click('acceptCall')
    await wait('shareState.textContent.includes("共享中")',15000)
    appearedAt=Date.now()
    await js(four?'window.codeMode="four";redraw()':'window.codeMode=false;redraw()')
    await wait('lookupState.textContent.includes("讲解")||lines.children.length>0',6500)
    await wait('boardState.textContent.includes("单曲红人")&&boardState.textContent.includes("伊泽瑞尔")')
    await delay(850)
    assert.equal(starts,1)
    assert.ok(frames>1&&mic>5&&auto===1&&slots===1)
    const switchSource=async(full:boolean)=>{
      const count=frames
      await click('callPick')
      await wait('sourceDialog.open&&feed.getVideoTracks()[0].readyState==="ended"&&micState.classList.contains("on")')
      if(full)await click('chooseScreen')
      await wait('sourceList.querySelector("button")!==null')
      assert.ok(await js('beginScan.disabled&&!sourceConsent.checked'))
      if(full){
        assert.ok(await js('!screenNotice.hidden&&sourceList.textContent.includes("模拟屏幕")'))
        await shot('switch')
      }
      await js('sourceList.querySelector("button").click();sourceConsent.click();beginScan.click()')
      await wait('shareState.textContent.includes("共享中")&&micState.classList.contains("on")')
      assert.equal(starts,1)
      assert.ok(frames>count&&switches>0)
      await shot(full?'screen':'switched')
    }
    if(paid){
      const drain=async()=>{
        const end=Date.now()+14000
        while(Date.now()<end){
          if(chunkCount>0&&played===chunkCount&&Date.now()-lastAudio>850)return
          await delay(100)
        }
        assert.fail('Incomplete playback '+played+'/'+chunkCount)
      }
      await wait('lines.textContent.includes("耀光")',11000)
      await drain()
      await shot('guide')
      console.log('Advice',await js('lines.textContent'))
      if(four){
        const wave=readFileSync(out+'av-question-2.wav').toString('base64')
        await js('sayTest("'+wave+'")')
        await wait('lines.textContent.includes("魔宗")||lines.textContent.includes("三相之力")',16000)
        await drain()
        console.log('Build response',await js('lines.textContent'))
        await shot('build')
        console.log('Four evidence',JSON.stringify({frames,mic,lookups,ack,auto,slots,played,chunkCount}))
        assert.ok(ack>=1&&lookups>=1&&slots===1)
      }else{
      await js('window.codeMode="blank";redraw()')
      await wait('!boardState.textContent.includes("单曲红人")')
      await switchSource(true)
      await js('window.codeMode=true;redraw()')
      await delay(2300)
      const ask=async(n:number)=>{
        const wav=readFileSync(out+'av-question-'+n+'.wav').toString('base64')
        await js('sayTest("'+wav+'")')
      }
      await ask(0)
      await wait('lines.querySelectorAll("p b").length>=3 && Array.from(lines.querySelectorAll("p b")).filter(x=>x.textContent==="MOSS-Live").length>=2',9000)
      await delay(700)
      await drain()
      console.log('Challenge',code,await js('lines.textContent'))
      await shot('vision')
      await ask(1)
      await wait('lines.textContent.includes("特效")',14500)
      await drain()
      await shot('tool')
      console.log('Answer',await js('lines.textContent'))
      const written=captions.map(s=>s.replace(/[零〇一二两三四五六七八九]/gu,v=>String('零〇一二两三四五六七八九'.indexOf(v)<2?0:'一二三四五六七八九'.indexOf(v.replace('两','二'))+1)).replace(/\D/g,'')).some(s=>s.includes(code))
      console.log('AV evidence',JSON.stringify({frames,mic,audio,lookups,ack,auto,slots,played,chunkCount,written}))
      assert.ok(audio>48000&&written&&ack>=1&&lookups>=1)
      }
    }else{
      socket.event('response.function_call_arguments.done',{call_id:'local1',name:'lookup_hextech',arguments:'{"names":["虚幻武器"]}'})
      await wait('lookupState.textContent.includes("已查询")')
      socket.event('conversation.item.created',{item:{type:'function_call_output',call_id:'local1'}})
      await wait('lookupState.textContent.includes("已接收")')
      await shot('active')
      await js('codeMode=true;redraw()')
      await switchSource(true)
      await js('sourceCanvas.width=640;sourceCanvas.height=360;redraw()')
      await wait('boardState.textContent.includes("请放大")')
      await js('sourceCanvas.width=1920;sourceCanvas.height=1200;redraw()')
      await wait('boardState.textContent.includes("正在监测")')
      await js('window.codeMode=false;redraw()')
      await wait('boardState.textContent.includes("单曲红人")&&lookupState.textContent.includes("讲解")')
      await js('window.codeMode=true;redraw()')
      await wait('boardState.textContent.includes("正在监测")')
      assert.ok(await js('shareState.textContent.includes("共享中")'))
      await switchSource(false)
      await js('sourceCanvas.width=1920;sourceCanvas.height=1080;codeMode=false;redraw()')
      await wait('boardState.textContent.includes("单曲红人")&&lookupState.textContent.includes("讲解")')
      assert.equal(auto,3)
      await js('window.codeMode="four";redraw()')
      await wait('boardState.textContent.includes("屹立不倒")&&matches.children.length===4&&lookupState.textContent.includes("讲解")')
      await delay(480)
      assert.equal(auto,4)
      assert.ok(await js('lookupState.textContent.includes("第四张")'))
      assert.ok(await js('boardState.textContent.includes("单曲红人")&&progress.textContent==="4 / 4"'))
      await shot('four')
      socket.event('output.transcript.updated',{run_id:'mock-answer',text:'模拟回答 · 这是测试长字幕，核对窄窗口中的完整推荐和最后一行。'})
      await wait('lines.textContent.includes("最后一行")')
      await shot('captions')
      assert.ok(await js('lines.getBoundingClientRect().bottom<=document.querySelector(".privacy").getBoundingClientRect().top'))
      await js('window.codeMode="black";redraw()')
      await delay(360)
      await click('recordToggle')
      await click('beginRecord')
      await wait('saveStatus.textContent.includes("全黑")&&!recordState.classList.contains("on")')
      console.log('Black source refused before file creation')
      assert.equal(starts,1)
      await click('stopShare')
      const before=frames
      await delay(600)
      assert.equal(frames,before)
      assert.ok(await js('feed.getVideoTracks()[0].readyState==="ended"&&micState.classList.contains("on")'))
      assert.ok(socket.sent.some(p=>p.action==='video.state'&&p.enabled===false))
    }
    await click('pauseCall')
    await wait('!setup.hidden&&startLive.textContent==="继续对话"',6500)
    const before=frames
    await delay(400)
    assert.equal(frames,before)
    assert.equal(ctl.busy,false)
    assert.ok(await js('dest.stream.getAudioTracks()[0].readyState==="ended"&&!cloudState.classList.contains("on")'))
    if(paid)await click('stopShare')
    assert.ok(await js('!forget.disabled'))
    await click('forget')
    await wait('forget.disabled')
    console.log('Midcall changes',switches)
    console.log('AV PASS',paid?'MOSS-Live':'mock',{frames,mic,audio,lookups,ack,auto,slots})
  }finally{ctl.abort()}
}
