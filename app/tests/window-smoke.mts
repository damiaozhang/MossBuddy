import {ipcMain,type BrowserWindow} from 'electron'
import {readFileSync,writeFileSync,readdirSync,statSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'

export async function windowSmoke(win:BrowserWindow,scope:(value:unknown)=>void,fixture?:BrowserWindow,paid=false){
  assert.ok(process.argv.includes('--smoke')||paid&&!!fixture)
  const mock=process.argv.includes('--mock-guide')&&!paid
  const proof=paid||mock
  const wc=win.webContents
  wc.setAudioMuted(true)
  const path='out/kiwi-test/'
  const motion=!!fixture&&process.argv.includes('--motion')
  const kind=paid?'live-guide':mock?'mock-guide':motion?'motion':fixture?'window':'stream'
  const rows=JSON.parse(readFileSync(path+'film-result.json','utf8')).rows
  assert.equal(rows.length,11)
  const script=(s:string)=>wc.executeJavaScript(s,true)
  const click=(id:string)=>script('document.querySelector("#'+id+'").click()')
  const state='[scanTip.textContent,heroSource.textContent,fastText.textContent,fastTime.textContent,frame.width,frame.height,Array.from(matches.querySelectorAll("b"),b=>b.textContent),played.length,sourceTag.textContent]'
  const capture=async (name:string)=>{
    if(proof)wc.invalidate()
    await delay(proof?240:80)
    const shot=await wc.capturePage()
    if(!shot.isEmpty())writeFileSync(path+kind+'-'+name+'.png',shot.toPNG())
  }
  async function wait(test:string,limit=4500){
    const end=performance.now()+limit
    while(performance.now()<end){
      if(await script(test))return true
      await delay(20)
    }
    return false
  }
  assert.ok(await wait('!document.querySelector("#scanPage").hidden'))
  if(mock){
    const {mockGuide}=await import('./window-guide.mjs')
    mockGuide(wc,scope)
  }
  await script(`(()=>{
    window.played=[]
    const start=AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start=function(...a){
      const result=start.apply(this,a)
      const mark=[Date.now(),this.buffer.duration,titles(),Array.from(matches.children).findIndex(el=>el.classList.contains("highlight")),heroSource.textContent,fastTime.textContent]
      played.push(mark)
      const samples=this.buffer.getChannelData(0)
      const onset=samples.findIndex(s=>Math.abs(s)>.012)
      const target=this.context.currentTime+Math.max(0,onset)/this.buffer.sampleRate
      const check=()=>{
        if(this.context.getOutputTimestamp().contextTime>=target)mark[6]=Date.now()
        else if(Date.now()-mark[0]<800)setTimeout(check,5)
      }
      check()
      return result
    }
    window.titles=()=>Array.from(matches.querySelectorAll("b"),b=>b.textContent).join(',')
  })()`)
  if(fixture&&motion){
    const file=resolve('out/window-test/loop.html')
    writeFileSync(file,'<!doctype html><meta charset="utf-8"><title>MOSS 本地回放 · 原速验证</title><style>body{margin:0;overflow:hidden;background:black}video{width:100vw;height:100vh;object-fit:fill}</style><video muted preload="auto" src="clips.webm" id="clip"></video>')
    await fixture.loadFile(file)
  }else if(fixture){
    await fixture.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><title>MOSS 窗口采集测试 · 本地回放</title><style>body{margin:0;overflow:hidden;background:black}canvas{width:100vw;height:100vh}</style>'))
  }else{
    ipcMain.removeHandler('vision:sources')
    ipcMain.removeHandler('vision:select')
    ipcMain.handle('vision:sources',()=>[{token:'stream',name:'合成窗口 · 本地回放'}])
    ipcMain.handle('vision:select',(_e,token,mode)=>{
      assert.equal(token,'stream');assert.equal(mode,'compare')
      scope(mode)
      return true
    })
  }
  const display=fixture?.webContents??wc
  await display.executeJavaScript(`(()=>{
    window.board=document.createElement('canvas')
    board.width=1920;board.height=1080
    if(${!!fixture})document.body.append(board)
    const ctx=board.getContext('2d')
    window.pics=[]
    window.paint=i=>{
      const time=Date.now()
      ctx.drawImage(pics[i],0,0,board.width,board.height)
      window.feed?.getVideoTracks()[0].requestFrame()
      return time
    }
    if(!${!!fixture})navigator.mediaDevices.getDisplayMedia=async opts=>{
      if(opts.audio!==false)throw Error('audio')
      window.feed=board.captureStream(15)
      paint(11)
      return feed
    }
  })()`)
  for(let i=0;i<13;i++){
    const raw=readFileSync('out/window-test/'+i+'.jpg').toString('base64')
    await display.executeJavaScript(`(async()=>{pics.push(await createImageBitmap(new Blob([Uint8Array.from(atob("${raw}"),x=>x.charCodeAt(0))],{type:'image/jpeg'})))})()`)
  }
  const paint=(i:number)=>display.executeJavaScript('paint('+i+')')
  await paint(11)
  if(motion)await display.executeJavaScript('board.remove();clip.muted=true')
  if(fixture){
    fixture.showInactive()
    await delay(350)
    console.log('Test window DIP',fixture.getContentSize(),await display.executeJavaScript('[innerWidth,innerHeight,devicePixelRatio]'))
  }
  await capture('home')
  await click('pickGame')
  if(!await wait('sourceList.querySelectorAll("button").length===1')){
    await capture('no-source')
    assert.fail('The owned window was not available')
  }
  await script('sourceList.querySelector("button").click()')
  assert.equal(await script('beginScan.disabled'),true)
  await click('sourceConsent')
  if(proof){
    assert.ok(await script('useGuide.checked&&!guideLimit.disabled&&beginScan.textContent.includes("付费")'))
    await script('guideLimit.value="3"')
  }
  await capture('consent')
  const bridge=!!fixture&&!paid&&process.argv.includes('--av-bridge')
  if(bridge)await script('if(useGuide.checked)useGuide.click()')
  await click('beginScan')
  assert.ok(await wait('!fastPanel.hidden&&!toggleGuide.disabled&&toggleGuide.textContent==="开启讲解"'))
  if(!motion){
    await paint(0)
    if(!await wait('fastTime.textContent.includes("比较")')){
      await capture('first-miss')
      console.log(await script(state))
      if(fixture)writeFileSync(path+'first-miss.png',Buffer.from(await script('frame.toDataURL().split(",")[1]'),'base64'))
      assert.fail('no initial recognition')
    }
    assert.equal(await script('played.length'),0)
    assert.ok(await script('!cloudState.classList.contains("on")'))
    await capture('manual')
    if(bridge){
      await click('pauseScan')
      assert.ok(await script('callSource.hidden&&fastPanel.hidden'))
      await click('pauseScan')
      assert.ok(await wait('boardState.textContent.includes("伊泽瑞尔")'))
      await script(`navigator.mediaDevices.getUserMedia=async()=>{
        const audio=window.micTest=new AudioContext({sampleRate:16000})
        const dest=audio.createMediaStreamDestination()
        const source=audio.createOscillator(),gain=audio.createGain()
        source.frequency.value=997;gain.gain.value=.045
        source.connect(gain);gain.connect(dest);source.start();await audio.resume()
        return window.syntheticMic=dest.stream
      };true`)
      await click('voiceTab')
      assert.ok(await wait('!callSource.hidden&&callPreview.videoWidth>0&&boardState.textContent.includes("伊泽瑞尔")'))
      const begin=async()=>{
        await click('startLive')
        assert.ok(await script('consent.open&&acceptCall.textContent.includes("共享")'))
        assert.ok(await script('!recordWithCallRow.hidden&&recordWithCall.checked&&acceptCall.textContent.includes("录制")'))
        await capture('joint-consent')
        await click('acceptCall')
        if(!await wait('shareState.textContent.includes("共享中")&&lookupState.textContent.includes("讲解")')){
          await capture('call-error')
          assert.fail(await script('document.querySelector("#message").textContent'))
        }
      }
      await click('showBuild')
      assert.ok(await script('buildHero.value==="81"&&buildResults.textContent.includes("三相之力")&&buildResults.textContent.includes("魔宗")'))
      await capture('build')
      await click('closeBuild')
      await begin()
      if(!await wait('recordState.classList.contains("on")&&micState.classList.contains("on")&&cloudState.classList.contains("on")&&shareState.textContent.includes("共享中")'))assert.fail(await script('saveStatus.textContent'))
      await delay(680)
      await paint(3)
      assert.ok(await wait('boardState.textContent.includes("屹立不倒")&&lookupState.textContent.includes("讲解")'))
      await capture('shared')
      await delay(1550)
      await click('recordToggle')
      if(!await wait('!recordState.classList.contains("on")&&saveStatus.textContent.includes("已保存")'))assert.fail(await script('saveStatus.textContent'))
      const dir='out/record-test/'
      const file=readdirSync(dir).filter(f=>f.endsWith('.webm')).sort().at(-1)
      assert.ok(file&&statSync(dir+file).size>12000)
      const wave=readFileSync(dir+file).toString('base64')
      const peak=await script(`(async()=>{
        const ctx=new AudioContext()
        try{
          const b=await ctx.decodeAudioData(Uint8Array.from(atob("${wave}"),c=>c.charCodeAt(0)).buffer)
          const data=b.getChannelData(0)
          let re=0,im=0
          for(let i=0;i<data.length;i++){
            const x=2*Math.PI*997*i/b.sampleRate
            re+=data[i]*Math.cos(x);im+=data[i]*Math.sin(x)
          }
          return [data.reduce((a,n)=>Math.max(a,Math.abs(n)),0),2*Math.hypot(re,im)/data.length]
        }finally{await ctx.close()}
      })()`)
      console.log('LOCAL WEBM',file,statSync(dir+file).size,'audio peak',peak)
      assert.ok(peak[0]>.09&&peak[1]>.01)
      wc.send('diag:toggle')
      assert.ok(await wait('startLive.textContent==="继续对话"&&!setup.hidden&&syntheticMic.getAudioTracks()[0].readyState==="ended"'))
      assert.ok(await script('shareState.textContent.includes("本机预览")&&!cloudState.classList.contains("on")'))
      await begin()
      assert.ok(await wait('recordState.classList.contains("on")'))
      await delay(1300)
      await click('pauseCall')
      assert.ok(await wait('!recordState.classList.contains("on")&&saveStatus.textContent.includes("已保存")&&noteStatus.textContent.includes("已自动保存")&&!setup.hidden'))
      console.log('JOINT CALL AND RECORD PASS · pause saved video and captions')
      await begin()
      assert.ok(await wait('recordState.classList.contains("on")'))
      await delay(700)
      await click('stopShare')
      assert.ok(await wait('callSource.hidden&&micState.classList.contains("on")&&cloudState.classList.contains("on")'))
      await click('hang')
      assert.ok(await wait('!setup.hidden&&!document.querySelector(".privacy .on")'))
      assert.equal(await script('window.voice.command({type:"prepare",minutes:1,consent:true,screen:"auto"})'),0)
      // Begin without a source, grant the owned replay window during the call, then re-grant.
      await click('startLive')
      await click('acceptCall')
      assert.ok(await wait('document.body.dataset.live==="active"&&callSource.hidden'))
      assert.equal(await script('window.voice.command({type:"share",screen:"auto",id:3})'),0)
      await script('window.firstMic=syntheticMic;true')
      for(let i=0;i<2;i++){
        await click('callPick')
        assert.ok(await wait('sourceDialog.open&&sourceList.querySelectorAll("button").length===1'))
        assert.ok(await script('!sourceConsent.checked&&beginScan.disabled&&micState.classList.contains("on")'))
        await script('sourceList.querySelector("button").click();sourceConsent.click();beginScan.click()')
        assert.ok(await wait('shareState.textContent.includes("共享中")&&lookupState.textContent.includes("讲解")&&boardState.textContent.includes("伊泽瑞尔")'))
        assert.ok(await script('syntheticMic===firstMic&&firstMic.getAudioTracks()[0].readyState==="live"'))
      }
      await capture('switched')
      await click('callPick')
      await click('cancelSource')
      assert.ok(await wait('callSource.hidden&&micState.classList.contains("on")&&!sourceDialog.open'))
      await click('hang')
      assert.ok(await wait('!setup.hidden&&!document.querySelector(".privacy .on")'))
      await click('recordToggle')
      assert.ok(await script('recordDialog.open&&recordOptions.hidden'))
      await click('beginRecord')
      assert.ok(await wait('sourceDialog.open&&sourceList.querySelectorAll("button").length===1'))
      await script('sourceList.querySelector("button").click();sourceConsent.click();beginScan.click()')
      assert.ok(await wait('recordDialog.open&&!recordOptions.hidden'))
      await script('captureAudio.checked=false;beginRecord.click()')
      assert.ok(await wait('recordState.classList.contains("on")&&!micState.classList.contains("on")&&!cloudState.classList.contains("on")'))
      await delay(1250)
      await capture('recording')
      const blank=()=>display.executeJavaScript('board.getContext("2d").fillRect(0,0,1920,1080)')
      await blank()
      assert.ok(await wait('saveStatus.textContent.includes("画面全黑")'))
      await paint(3)
      assert.ok(await wait('saveStatus.textContent.includes("已恢复录制")'))
      await click('stopShare')
      if(!await wait('!recordState.classList.contains("on")&&saveStatus.textContent.includes("已保存")'))assert.fail(await script('saveStatus.textContent'))
      const silent=readdirSync(dir).filter(f=>f.endsWith('.webm')).sort().at(-1)
      assert.ok(silent&&silent!==file&&statSync(dir+silent).size>12000)
      console.log('OFFLINE RECORD PASS',silent,statSync(dir+silent).size)
      await click('recordToggle')
      await click('beginRecord')
      assert.ok(await wait('sourceDialog.open&&sourceList.querySelectorAll("button").length===1'))
      await script('sourceList.querySelector("button").click();sourceConsent.click();beginScan.click()')
      assert.ok(await wait('recordDialog.open&&!recordOptions.hidden'))
      await click('beginRecord')
      assert.ok(await wait('recordState.classList.contains("on")'))
      await delay(850)
      await blank()
      assert.ok(await wait('!recordState.classList.contains("on")&&saveStatus.textContent.includes("持续全黑")&&saveStatus.textContent.includes("已保存")',8000))
      await click('stopShare')
      console.log('BLACK RECOVERY + AUTO STOP PASS')
      console.log('WINDOW AV BRIDGE PASS · source retained, reroll, pause, resume, revoke, hangup, voice-only, midcall switch, cancel')
      return
    }
    await paint(11)
    assert.ok(await wait('fastTime.textContent===""'))
  }
  wc.send('diag:toggle')
  if(!await wait('!fastPanel.hidden&&sourceTag.textContent.includes("'+(proof?'动态讲解':'短报已开')+'")')){
    await capture('error')
    console.log(await script(state))
    assert.fail('Window or audio initialization failed')
  }
  if(proof){
    const {verifyGuide}=await import('./window-guide.mjs')
    await verifyGuide(wc,paint,capture,paid)
    return
  }
  if(motion){
    const trace:unknown[]=[]
    const start=await display.executeJavaScript('(async()=>{await clip.play();return Date.now()})()',true)
    ipcMain.on('diag:event',(_,kind,values)=>trace.push([Date.now()-start,kind,values]))
    let ended=false,last=0
    for(let n=0;n<210;n++){
      await delay(200)
      const count=await script('played.length')
      if(count!==last){
        last=count
        console.log('Voice',count,await script('played.at(-1).slice(2)'))
        if(count===1||count===8||count===11)await capture(String(count))
      }
      if(await display.executeJavaScript('clip.ended')){ended=true;break}
      if(await script('frame.hidden'))break
    }
    const list=await script('played')
    writeFileSync(path+'motion-trace.json',JSON.stringify(trace))
    console.log('Finished',ended,'events',list.length,'last frame',await script(state))
    await click('endScan')
    writeFileSync(path+'motion-results.json',JSON.stringify(list.map(([t,seconds,names,slot,hero,elapsed,output]:any[])=>({at:t-start,names,slot,hero,seconds,elapsed,outputDelay:output?output-t:null})),null,2))
    assert.ok(ended)
    assert.deepEqual(list.map((entry:any[])=>[entry[2],entry[3]]),rows.map((r:{names:string[];slot:number})=>[r.names.join(','),r.slot]))
    assert.ok(list.every((entry:any[])=>entry[4].includes('伊泽瑞尔')))
    console.log('MOTION PASS')
    return
  }
  await delay(1150)
  await paint(12)
  await delay(300)
  assert.equal(await script('played.length'),0)
  const stats=[]
  let bad=0
  for(let i=0;i<rows.length;i++){
    const expected=rows[i]
    const count=await script('played.length')
    const first=await paint(i)
    const ok=await wait('played.length>'+count,2200)
    const [status,hero,text,elapsed,width,height,names,n]=await script(state)
    const result=await script('Array.from(matches.children).findIndex(el=>el.classList.contains("highlight"))')
    const cost=ok?(await script('played.at(-1)[0]'))-first:null
    if(!ok||n!==count+1||!hero.includes('伊泽瑞尔')||expected.slot!==result||names.join(',')!==expected.names.join(',')){
      console.log('MISS',i,status,hero,text,names,result,expected.names,expected.slot)
      if(fixture)writeFileSync(path+'miss-frame-'+i+'.png',Buffer.from(await script('frame.toDataURL().split(",")[1]'),'base64'))
      await capture('miss-'+i)
      bad++
    }else console.log(i,hero,names.join(' / '),result,elapsed,cost+'ms')
    if(i===0||i===7||i===10)await capture(String(i))
    await delay(180)
    const heard=ok?await script('played.at(-1)[6]'):null
    stats.push({index:i,hero,names,result,cost,output:heard?heard-first:null,elapsed,width,height})
    if(await script('frame.hidden'))break
  }
  console.log('Observed',stats.length,'misses',bad,'voice count',await script('played.length'))
  writeFileSync(path+kind+'-latency.json',JSON.stringify(stats,null,2))
  await click('cueMute')
  const count=await script('played.length')
  await paint(0)
  await delay(700)
  assert.equal(await script('played.length'),count)
  if(!fixture){
    await click('pauseScan')
    await paint(2)
    await delay(250)
    assert.equal(await script('played.length'),count)
    await click('pauseScan')
    assert.ok(await wait('sourceTag.textContent.includes("等待手动开启")&&titles().includes("暴击律动")'))
    assert.equal(await script('played.length'),count)
    await click('toggleGuide')
    assert.ok(await wait('played.length==='+String(count+1)))
    await click('toggleGuide')
    await paint(0)
    assert.ok(await wait('toggleGuide.textContent==="继续讲解"&&titles().includes("单曲红人")'))
    await delay(420)
    assert.equal(await script('played.length'),count+1)
    wc.send('diag:toggle')
    assert.ok(await wait('played.length==='+String(count+2)))
    wc.send('vision:privacy')
    assert.ok(await wait('frame.hidden&&fastPanel.hidden&&feed.getVideoTracks()[0].readyState==="ended"'))
    await delay(200)
    assert.equal(await script('played.length'),count+2)
  }
  await click('endScan')
  assert.ok(await wait('frame.hidden&&fastPanel.hidden'))
  if(!fixture)assert.ok(await script('feed.getVideoTracks()[0].readyState==="ended"'))
  assert.equal(bad,0)
  assert.equal(count,11)
  console.log(kind,'PASS')
}
