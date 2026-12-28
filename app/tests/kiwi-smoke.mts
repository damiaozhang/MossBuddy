import { ipcMain, type BrowserWindow } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'

export async function run(win:BrowserWindow,setWindowScope:(replay:unknown)=>void) {
  const wc = win.webContents
  const script = (expression:string) => wc.executeJavaScript(expression)
  const check = async (expression:string) => {
    for (let i=0; i<180; i++) {
      if (await script(expression)) return
      await delay(50)
    }
    console.log(await script('["sourceTag","scanTip","heroSource","why","talkState","matches"].map(id=>document.getElementById(id)?.textContent?.trim())'))
    assert.fail('Timed out: ' + expression)
  }
  const click = (selector:string) => script('document.querySelector(' + JSON.stringify(selector) + ').click()')
  const write = (selector:string, text:string) => script('(()=>{const el=document.querySelector(' + JSON.stringify(selector) +
    ');el.value=' + JSON.stringify(text) + ';el.dispatchEvent(new Event("input"))})()')
  const capture = async (name:string) => {
    if (!process.argv.includes('--preview')) return
    mkdirSync('out/kiwi-test',{recursive:true})
    wc.invalidate()
    await delay(350)
    const image = await wc.capturePage()
    assert.ok(!image.isEmpty())
    writeFileSync('out/kiwi-test/'+name+'.png',image.toPNG())
  }
  const cards = 'Array.from(document.querySelectorAll(".name"),el=>el.textContent).join(",")'
  await check(cards + '==="虚幻武器,钢化你心,神射法师"')
  await check('typeof require==="undefined" && typeof process==="undefined"')
  await check('!document.querySelector("#scanPage").hidden')
  if(process.argv.includes('--game-window')){
    await check('sourceDialog.open&&!gameIntro.hidden&&beginScan.disabled&&!sourceConsent.checked')
    assert.ok(await script('!document.body.classList.contains("capturing")'))
    assert.equal(await script('window.voice.available()'),false)
    await click('#cancelSource')
    await check('!sourceDialog.open&&frame.hidden')
    assert.ok(!(await wc.capturePage()).isEmpty())
    console.log('GAME START PASS · no source preselected, no capture before consent')
    return
  }
  if(process.argv.includes('--guide-report')){
    wc.setAudioMuted(true)
    win.setContentSize(840,800)
    await wc.loadFile(resolve('out/kiwi-test/dynamic-check.html'))
    await script('window.tracks=[...document.querySelectorAll("audio")];tracks.forEach(a=>a.muted=true)')
    await check('tracks.length===3&&tracks.every(a=>a.duration>1)')
    await wc.executeJavaScript('document.querySelector("button").click()',true)
    for(let i=0;i<3;i++){
      await check('tracks['+i+'].currentTime>.05&&!tracks['+i+'].paused')
      if(!i)await capture('guide-report')
      await script('tracks['+i+'].currentTime=tracks['+i+'].duration-.1')
    }
    await check('tracks.every(a=>a.paused)&&document.querySelector("button").textContent.includes("三组")')
    console.log('DYNAMIC REPORT PASS · all three tracks')
    return
  }
  if(process.argv.includes('--window-report')){
    wc.setAudioMuted(true)
    win.setContentSize(1150,760)
    await wc.loadFile(resolve('out/kiwi-test/window-check.html'))
    await script('window.v=document.querySelector("video");window.a=document.querySelector("audio");a.muted=true')
    await check('v.duration>33&&a.duration===34&&document.querySelectorAll("nav button").length===11')
    await wc.executeJavaScript('document.querySelector("#play").click()',true)
    await check('v.currentTime>.2&&a.currentTime>.2')
    await wc.executeJavaScript('document.querySelector("nav button").click()',true)
    await check('v.currentTime>3.3 && document.querySelector("nav button.active")?.textContent.includes("耀光")')
    await click('#play')
    await check('a.paused&&v.paused')
    assert.ok(await script('Math.abs(a.currentTime-v.currentTime)<.2'))
    await capture('window-report')
    await wc.executeJavaScript('document.querySelector("nav button:last-child").click()',true)
    await check('v.currentTime>30.6 && document.querySelector("nav button.active")?.textContent.includes("循环往复") && !a.paused')
    assert.ok(await script('Math.abs(a.currentTime-v.currentTime)<.2'))
    console.log('WINDOW REPORT PASS · first + last cue, seek, pause, sync')
    return
  }
  if(process.argv.includes('--report-check')){
    wc.setAudioMuted(true)
    wc.on('console-message',event=>{if(event.level==='error')console.log(event.message.slice(0,120))})
    await wc.loadFile(resolve('out/kiwi-test/film-report.html'))
    await script('document.querySelector("audio").muted=true')
    const tracks=await script('Array.from(document.querySelectorAll("[data-track]"),b=>b.dataset.track)')
    assert.deepEqual(tracks.slice(0,2),['film-voice.wav','film-brief.wav'])
    const counts=await script(`[document.querySelectorAll('article').length,
      document.querySelectorAll('article[data-brief]:not([data-brief=""])').length]`)
    assert.ok(counts[1]>0 && counts[1]<=counts[0])
    for(const track of tracks){
      const selector='button[data-track="'+track+'"]'
      await wc.executeJavaScript('document.querySelector('+JSON.stringify(selector)+').click()',true)
      await delay(250)
      await check('document.querySelector("audio").currentTime>0.1 && !document.querySelector("audio").paused')
      const result=await script(`(()=>{
        const a=document.querySelector('audio')
        const list=Array.from(document.querySelectorAll('article:not([hidden])'))
        a.pause()
        return {track:a.getAttribute('src'),duration:a.duration,visible:list.length}
      })()`)
      assert.equal(result.track,track)
      assert.ok(result.duration>1)
      if(track==='film-brief.wav')await capture('acceptance')
      assert.equal(result.visible,track==='moss-opening.wav'?1:counts[track==='film-brief.wav'?1:0])
      console.log('REPORT AUDIO',result)
    }
    return
  }
  if(process.argv.includes('--recap')){
    const {recapSmoke}=await import('./recap-smoke.mjs')
    return recapSmoke(wc,script,click,check,capture,setWindowScope)
  }
  if(process.argv.includes('--moss-playback')){
    const wav=readFileSync('out/kiwi-test/moss-opening.wav')
    assert.equal(wav.toString('ascii',0,4),'RIFF')
    assert.equal(wav.readUInt32LE(24),48000)
    const pcm=wav.subarray(44)
    await script(`window.audioBytes=new Uint8Array(${pcm.length});void 0`)
    for(let offset=0;offset<pcm.length;offset+=96000){
      await script(`audioBytes.set(Uint8Array.from(atob("${pcm.subarray(offset,offset+96000).toString('base64')}"),c=>c.charCodeAt(0)),${offset})`)
    }
    const output=await script(`(async()=>{
      const {Playback}=await import('./playback.js')
      const samples=new Int16Array(audioBytes.buffer)
      const start=384
      const graph=new OfflineAudioContext(1,samples.length+start+512,48000)
      graph.getOutputTimestamp=()=>({contextTime:graph.currentTime})
      const played=[]
      const speaker=new Playback(graph,c=>played.push(c),55)
      for(let pos=0;pos<audioBytes.length;pos+=9600){
        speaker.add(1,1+pos/9600,audioBytes.subarray(pos,pos+9600))
      }
      const data=(await graph.startRendering()).getChannelData(0)
      await new Promise(r=>setTimeout(r,100))
      let first=-1,peak=0,different=0
      for(let i=0;i<samples.length;i++){
        // Compare in the original signed PCM16 format after Web Audio mixing.
        const delta=Math.abs(samples[i]-Math.round(data[start+i]*32768))
        if(delta){if(first<0)first=i;different++;peak=Math.max(peak,delta)}
      }
      const idle=!speaker.playing
      speaker.dispose()
      return {first,different,peak,idle,total:played.length,ordered:played.every((x,i)=>x===i+1)}
    })()`)
    assert.deepEqual(output,{first:-1,different:0,peak:0,idle:true,total:Math.ceil(pcm.length/9600),ordered:true})
    // Verify the renderer can still present a complete frame after the audio burst.
    assert.ok(!(await wc.capturePage()).isEmpty())
    console.log('MOSS PCM PASS',pcm.length/96000,'seconds',output)
    return
  }
  if(process.argv.some(x=>x.startsWith('--recording='))){
    await script(`(()=>{
      window.spokenRows=[]
      window.reviewVoice.listen(message=>{
        if(!message.includes('播完'))return
        const el=id=>document.getElementById(id)
        spokenRows.push({at:Number(el("moments").value),hero:el('heroSource').textContent,
          slot:Array.from(el("matches").children).findIndex(x=>x.classList.contains("highlight")),
          names:Array.from(document.querySelectorAll('#matches b'),e=>e.textContent),
          gains:Array.from(document.querySelectorAll('#matches small'),e=>e.textContent),
          text:el('why').textContent,evidence:el('evidence').textContent})
      })
    })()`)
    await click('#pickFilm')
    await check('!document.querySelector("#filmTools").hidden')
    let seen=0,enabled=false
    for(let i=0;i<2400;i++){
      const state=await script(`(()=>{
        const el=id=>document.getElementById(id)
        return {frames:el('filmTools').dataset.frames,hidden:el('filmTools').hidden,count:el('moments').length,
          tip:el('scanTip').textContent,title:el('sourceTag').textContent,voice:el('talkState').textContent,
          hero:el('heroSource').textContent,ready:!!el('evidence').textContent,rows:spokenRows.length}
      })()`)
      if(state.hidden)assert.fail(state.tip)
      if(!enabled&&state.ready){await click('#localRead');enabled=true}
      if(i%120===0)console.log(state.title,state.count,state.hero,state.voice)
      if(state.voice.includes('失败'))assert.fail(state.voice)
      if(state.rows>seen){
        seen=state.rows
        console.log('Local narration',seen,state.hero)
        if(seen===1||seen===4)await capture('film-'+seen)
      }
      if(state.frames && state.rows===state.count && seen>0){
        const rows=await script('spokenRows')
        await capture('film-done')
        mkdirSync('out/kiwi-test',{recursive:true})
        writeFileSync('out/kiwi-test/film-result.json',JSON.stringify({frames:+state.frames,rows},null,2))
        if(process.argv.includes('--ezreal-fixture')){
          assert.equal(+state.frames,137648)
          assert.equal(rows.length,11)
          assert.ok(rows.every((r:any)=>r.hero.includes('伊泽瑞尔')))
          assert.equal(rows[0].names.join(','),'深红钴蓝闪光,升级：耀光,单曲红人')
          assert.match(rows[0].text,/中间的升级：耀光/)
          assert.equal(rows.at(-1).names.join(','),'缩小射线,循环往复,灵魂虹吸')
          await click('#openSummary')
          await check('document.querySelector("#summaryStats").textContent.includes("4 轮 / 11 组")')
          await click('[data-filter-shot=last]')
          assert.equal(await script('document.querySelectorAll(".moment").length'),4)
          await click('[data-filter-shot=all]')
          await click('[data-row="0"] .star')
          await click('[data-row="0"] .momentCard')
          await click('[data-filter-shot=diff]')
          assert.equal(await script('document.querySelectorAll(".moment").length'),1)
          await click('[data-filter-shot=star]')
          assert.equal(await script('document.querySelectorAll(".moment").length'),1)
          await click('[data-row="0"] .momentCard')
          await click('[data-row="0"] .star')
          await click('[data-filter-shot=all]')
          await capture('review-list')
          await click('#saveReport')
          await check('document.querySelector("#summaryNotice").textContent.includes("已保存")')
          const html=readFileSync('out/kiwi-test/review-export.html','utf8')
          assert.equal(html.split('<article>').length-1,11)
          assert.ok(!/data:image|Downloads|<script/.test(html))
          const [width,height]=win.getContentSize()
          win.setContentSize(380,650)
          await check('innerWidth<385')
          await capture('review-list-small')
          assert.ok(await script('document.querySelector("#summaryRows").scrollWidth<=document.querySelector("#summaryRows").clientWidth+1'))
          win.setContentSize(width,height)
          await click('#playLast')
          for(let j=0;j<4;j++)await check('spokenRows.length>='+String(12+j))
          assert.deepEqual(await script('spokenRows.slice(-4).map(r=>r.at)'),[0,3,6,10].map(i=>rows[i].at))
          await click('#stopNarration')
          await script('document.querySelector("#selfHero").value="887";document.querySelector("#selfHero").dispatchEvent(new Event("change"))')
          await check('document.querySelector("#heroSource").textContent.includes("手动")')
          await click('#earlier')
          await check('document.querySelector("#heroSource").textContent.includes("伊泽瑞尔")')
          await click('#later')
          await check('document.querySelector("#heroSource").textContent.includes("手动")')
          console.log('REPORT PASS · last per round, stars, selections, HTML export, isolated manual hero')
        }
        if(seen>1){
          await click('#earlier')
          await check('document.querySelector("#moments").selectedIndex===document.querySelector("#moments").length-2')
        }
        await click('#endScan')
        await check('document.querySelector("#filmTools").hidden && document.querySelector("#moments").length===0')
        console.log('FILM PASS',state.frames,seen)
        return
      }
      await delay(250)
    }
    assert.fail('Timed out waiting for recording and local audio')
  }
  if(process.argv.includes('--portraits')){
    const {roster}=await import('../src/data/hero101.mjs')
    const misses:number[]=[]
    const wrong:number[]=[]
    await script(`(async()=>{
      const {createPortraitReader}=await import('./portrait.js')
      window.locatePortrait=createPortraitReader(${JSON.stringify(roster)})
      window.boardTest=document.createElement('canvas')
      boardTest.width=1600;boardTest.height=900
    })()`)
    for(const hero of roster){
      const src=readFileSync('out/portraits/'+hero.id+'.png').toString('base64')
      const id=await script(`(async()=>{
        const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob("${src}"),x=>x.charCodeAt(0))]))
        const g=boardTest.getContext('2d')
        g.fillStyle='#19312c';g.fillRect(0,0,1600,900)
        const d=54+${hero.id%36},x=535+${hero.id%123},y=850
        g.save();g.beginPath();g.arc(x,y,d*.48,0,Math.PI*2);g.clip()
        g.drawImage(bitmap,x-d/2,y-d/2,d,d)
        bitmap.close();g.restore()
        return locatePortrait(boardTest)
      })()`)
      if(!id)misses.push(hero.id)
      else if(id!==hero.id)wrong.push(hero.id)
    }
    console.log('Synthetic portrait set',roster.length,'abstained',misses.length,'incorrect',wrong.length)
    assert.equal(wrong.length,0)
    assert.ok(misses.length<roster.length*.15)
    return
  }
  await capture('recognition')
  await click('#open101')
  await check('document.querySelector("#library").open && document.querySelectorAll(".result").length===235')
  assert.equal(await script('document.querySelector(".result").dataset.id'),'1134')
  await capture('qq101')
  assert.ok(await script('!document.querySelector("button[data-order=winRate]")'))
  await click('button[data-order=pickRate]')
  assert.equal(await script('document.querySelector(".result").dataset.id'),'1238')
  await click('button[data-filter=gold]')
  assert.equal(await script('document.querySelectorAll(".result").length'),92)
  await write('#search','赛恩')
  await check('Array.from(document.querySelectorAll(".result")).some(el=>el.dataset.id==="1152")')
  await write('#search','钢化你心')
  await click('.result summary')
  await check('document.querySelector(".stats101")?.textContent.includes("2.89%")')
  await capture('qq101-steel')
  await write('#search','双发快射')
  await click('.result summary')
  await check('document.querySelector(".tierDiff")?.textContent.includes("棱彩")')
  await click('#closeBook')
  await click('#scanTab')
  console.log('101 PASS · 235 entries, 3 sorts, tier conflict, hero search')
  if (process.argv.includes('--preview')) {
    const [w,h]=win.getContentSize()
    win.setContentSize(380,650)
    await check('innerWidth<385')
    await capture('scan-small')
    assert.ok(await script('document.documentElement.scrollWidth<=innerWidth'))
    win.setContentSize(w,h)
    await check('Math.abs(innerWidth-'+w+')<3')
  }
  await click('#pickWindow')
  await check('document.querySelector("#sourceDialog").open && document.querySelector("#beginScan").disabled')
  await click('#cancelSource')
  await delay(100)
  await script(`(async()=>{
    window.paintCards=function(words,c=document.createElement('canvas')){
      if(c.width!==1500){c.width=1500;c.height=750}
      const g=c.getContext('2d')
      g.fillStyle='#101b27';g.fillRect(0,0,1500,750)
      g.textAlign='center';g.fillStyle='#92b9bf';g.font='28px "Microsoft YaHei"'
      g.fillText('离线测试题卡',750,102)
      for(let i=0;i<3;i++){
        const x=320+i*430
        g.strokeStyle='#b69556';g.lineWidth=4
        g.strokeRect(x-188,180,376,420)
        g.fillStyle='#b69556';g.fillRect(x-38,241,76,76)
        g.fillStyle='#ffe4a3';g.font='bold 40px "Microsoft YaHei"'
        g.fillText(words[i],x,430)
        g.fillStyle='#a8c2d2';g.font='24px "Microsoft YaHei"'
        g.fillText('测试效果说明',x,515)
      }
      return c
    }
    window.testImage=async function(words,src){
      const c=paintCards(words)
      if(src){
        const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(src),x=>x.charCodeAt(0))]))
        const g=c.getContext('2d')
        g.beginPath();g.arc(561,703,35,0,Math.PI*2);g.clip()
        g.drawImage(bitmap,525,667,72,72)
        bitmap.close()
      }
      const file=new File([await new Promise(r=>c.toBlob(r))],'test.png',{type:'image/png'})
      const d=new DataTransfer();d.items.add(file)
      window.dispatchEvent(new DragEvent('drop',{dataTransfer:d}))
    }
    await testImage(['珠光护手','钢化你心','神射法师'])
  })()`)
  const detected='Array.from(document.querySelectorAll("#matches b"),b=>b.textContent).join(",")'
  await check(detected+'==="珠光护手,钢化你心,神射法师"')
  await capture('recognized')
  assert.equal(await script(detected),'珠光护手,钢化你心,神射法师')
  assert.equal(await script('document.querySelectorAll("#matches small").length'),0)
  if(existsSync('out/portraits/887.png')){
    const src=readFileSync('out/portraits/887.png').toString('base64')
    await script('testImage(["虚幻武器","钢化你心","神射法师"],"'+src+'")')
    await check(detected+'==="虚幻武器,钢化你心,神射法师"')
    await check('document.querySelector("#heroSource").textContent.includes("格温")')
    console.log('PORTRAIT PASS · synthetic HUD with Gwen reference')
  }else{
    await script('testImage(["虚幻武器","钢化你心","神射法师"])')
    await check(detected+'==="虚幻武器,钢化你心,神射法师"')
    await script('document.querySelector("#selfHero").value="887";document.querySelector("#selfHero").dispatchEvent(new Event("change"))')
  }
  await check('document.querySelector("#why").textContent.includes("左边的虚幻武器")')
  await click('#localRead')
  await check('document.querySelector("#talkState").textContent.includes("已播完")||document.querySelector("#talkState").textContent.includes("失败")')
  assert.ok(await script('document.querySelector("#talkState").textContent.includes("已播完")'))
  console.log('LOCAL SPEECH PASS · synthesized Mandarin to memory without device playback')
  await click('#stopNarration')
  assert.ok(await script('document.querySelector("#matches").textContent.includes("+4.91%")'))
  await capture('replay-coach')
  await script('testImage(["虚幻武器","","神射法师"])')
  await check('document.querySelector("#scanTip").textContent.includes("拖框") || document.querySelector("#scanTip").textContent.includes("不可用")')
  assert.equal(await script(detected),'虚幻武器,未读清,神射法师')
  await click('#review')
  await check(cards+'==="虚幻武器,—,神射法师"')
  await click('#reset')
  await check(cards+'==="—,—,—"')
  await click('#connection')
  await check('document.querySelector("#mode").textContent==="模拟已断开"')
  await click('#connection')
  await check(cards + '==="虚幻武器,钢化你心,神射法师"')
  console.log('WINDOWS OCR PASS · synthetic pixels, three names, missing middle, import')
  // The simulated window supplies only locally drawn test cards. No display
  // request reaches the OS and the production capture handler remains blocked.
  ipcMain.removeHandler('vision:sources')
  ipcMain.removeHandler('vision:select')
  ipcMain.handle('vision:sources',()=>[{token:'fixture',name:'合成测试窗口'}])
  ipcMain.handle('vision:select',(_e,token,replay)=>{
    if(token!=='fixture')return false
    setWindowScope(replay)
    return true
  })
  await script(`(()=>{
    window.board=paintCards(['珠光护手','钢化你心','神射法师'])
    navigator.mediaDevices.getDisplayMedia=async opts=>{
      if(opts.audio!==false)throw new Error('audio')
      window.feed=board.captureStream(0)
      paintCards(['珠光护手','钢化你心','神射法师'],board)
      feed.getVideoTracks()[0].requestFrame()
      return feed
    }
  })()`)
  await click('#scanTab')
  await click('#pickWindow')
  await check('!!document.querySelector("#sourceList button")')
  await click('#sourceList button')
  assert.equal(await script('document.querySelector("#beginScan").disabled'),true)
  await click('#sourceConsent')
  await click('#beginScan')
  await check(detected+'==="珠光护手,钢化你心,神射法师"')
  assert.equal(await script('document.querySelector("#review").disabled'),true)
  assert.equal(await script('document.querySelectorAll("#matches small").length'),0)
  assert.ok(await script('document.querySelector("#narration").hidden'))
  await script('paintCards(["虚幻武器","","神射法师"],board);feed.getVideoTracks()[0].requestFrame()')
  await check(detected+'==="虚幻武器,未读清,神射法师"')
  await capture('scan-change')
  await click('#pauseScan')
  await script('paintCards(["珠光护手","钢化你心","神射法师"],board);feed.getVideoTracks()[0].requestFrame()')
  await click('#pauseScan')
  await check(detected+'==="珠光护手,钢化你心,神射法师"')
  await click('#endScan')
  await check('feed.getVideoTracks()[0].readyState==="ended" && document.querySelector("#frame").hidden')
  assert.equal(await script(detected),'待识别,待识别,待识别')
  if(existsSync('out/portraits/887.png')){
    const src=readFileSync('out/portraits/887.png').toString('base64')
    await click('#pickWindow')
    await check('!!document.querySelector("#sourceList button")')
    await click('#sourceList button')
    await click('#sourceConsent')
    await click('#isReplay')
    await click('#beginScan')
    await check('!document.querySelector("#narration").hidden')
    await click('#localRead')
    await script(`(async()=>{
      const icon=await createImageBitmap(new Blob([Uint8Array.from(atob("${src}"),x=>x.charCodeAt(0))]))
      window.reroll=(words)=>{
        const g=paintCards(words,board).getContext('2d')
        g.save();g.beginPath();g.arc(561,703,35,0,Math.PI*2);g.clip()
        g.drawImage(icon,525,667,72,72);g.restore()
        feed.getVideoTracks()[0].requestFrame()
      }
      reroll(["虚幻武器","钢化你心","神射法师"])
    })()`)
    await check('document.querySelector("#why").textContent.includes("左边的虚幻武器")')
    await check('document.querySelector("#talkState").textContent.includes("已播完")')
    await script('reroll(["神射法师","钢化你心","虚幻武器"])')
    await check('document.querySelector("#why").textContent.includes("右边的虚幻武器")')
    await script('reroll(["神射法师","","虚幻武器"])')
    await check('document.querySelector("#why").textContent.includes("还未读全")')
    assert.equal(await script('document.querySelectorAll("#matches small, #matches .highlight").length'),0)
    await click('#endScan')
    await check('feed.getVideoTracks()[0].readyState==="ended" && document.querySelector("#narration").hidden')
    console.log('REPLAY PASS · automatic hero, three cards, narration, reroll and occlusion')
  }
  await click('#practiceTab')
  console.log('VIDEO PASS · synthetic stream, reroll, occlusion, pause, resume, stop')
  await capture('start')
  if (process.argv.includes('--preview')) {
    const initial=win.getContentSize()
    for(const [width,height,name] of [[380,650,'narrow'],[900,620,'wide']] as const) {
      win.setContentSize(width,height)
      await check('Math.abs(innerWidth-'+width+')<3')
      await capture(name)
      assert.ok(await script('document.documentElement.scrollWidth<=innerWidth'))
      assert.ok(await script('document.querySelector(".privacy").getBoundingClientRect().bottom<=innerHeight'))
    }
    win.setContentSize(initial[0],initial[1])
    await check('Math.abs(innerWidth-'+initial[0]+')<3')
  }
  await click('#voiceTab')
  await check('document.querySelector("#startLive").textContent==="如何连接"')
  await capture('voice')
  await click('#checkLive')
  await check('document.querySelector("#message").textContent.includes("自检通过")')
  await capture('diagnosis')
  await click('#startLive')
  await check('!document.querySelector("#consent").open && document.querySelector("#launchHelp").open')
  await capture('help')
  await click('#closeHelp')
  await click('#practiceTab')
  const frame = await script(`(async () => {
    const ctx = new OfflineAudioContext(1,1600,16000)
    await ctx.audioWorklet.addModule(new URL('./microphone.js',location.href))
    const proc = new AudioWorkletNode(ctx,'mono-input')
    const frames=[]
    proc.port.onmessage=e=>frames.push([e.data.byteLength,new Int16Array(e.data.buffer)[0]])
    const test=ctx.createConstantSource()
    test.offset.value=0.125
    test.connect(proc).connect(ctx.destination)
    test.start()
    await ctx.startRendering()
    await new Promise(r=>setTimeout(r,120))
    proc.port.close()
    return frames
  })()`)
  assert.equal(frame.length,5)
  assert.deepEqual(frame[0],[640,4096])
  console.log('OFFLINE AUDIO PASS · 16 kHz / 20 ms / 640 bytes')
  await click('.slot:nth-child(2) .card')
  await check('document.querySelector("#detail").textContent.includes("300")')
  await capture('detail')
  await click('#query')
  await check('document.querySelector("#comparison").open')
  await check('document.querySelector("#analysis").textContent.includes("社区搭配 · 虚幻武器")')
  assert.equal(await script('document.querySelectorAll("#analysis .compare101 tbody tr").length'),3)
  assert.ok(await script('document.querySelector(".compare101 tbody tr:nth-child(2)").textContent.includes("2.89%")'))
  await capture('comparison')
  if(process.argv.includes('--preview')){
    const [w,h]=win.getContentSize()
    win.setContentSize(380,650)
    await check('innerWidth<385')
    await capture('compare101-small')
    assert.ok(await script('document.querySelector("#analysis").scrollWidth<=document.querySelector("#analysis").clientWidth'))
    win.setContentSize(w,h)
    await check('Math.abs(innerWidth-'+w+')<3')
  }
  await click('#closeCompare')
  await click('#hero')
  await write('#entry','龙女')
  await click('button[value=save]')
  await check('document.querySelector("#hero").textContent==="龙血武姬"')
  await click('#query')
  await check('document.querySelector(".warning")?.textContent.includes("神射法师")')
  await capture('warning')
  await click('#closeCompare')
  await script('window.dispatchEvent(new KeyboardEvent("keydown",{key:"k",ctrlKey:true}))')
  await check('document.querySelector("#library").open')
  await check('document.querySelectorAll(".result").length === 243')
  await capture('library')
  await click('button[data-filter=prismatic]')
  await check('document.querySelectorAll(".result").length === 73')
  await write('#search','珠光')
  await check('document.querySelectorAll(".result").length === 1')
  await click('.result summary')
  await capture('search')
  await click('.result .options button:nth-child(2)')
  await check(cards + '==="虚幻武器,珠光护手,神射法师"')
  await check('!document.querySelector("#picked").textContent && document.querySelector("#detail").hidden')
  await click('#browse')
  await write('#search','钢化你心')
  await check('document.querySelectorAll(".result").length === 1 && document.querySelector(".extraName").textContent.includes("任务：钢化你心")')
  await click('.result summary')
  await capture('separate')
  await click('#closeBook')
  await click('.slot:nth-child(2) .reroll')
  await check(cards + '==="虚幻武器,换牌中,神射法师"')
  await check('document.querySelectorAll(".badge")[1].textContent==="棱彩"')
  await capture('reroll')
  await click('.slot .card')
  await click('#confirm')
  await check('document.querySelector("#picked").textContent==="虚幻武器"')
  await click('#undo')
  await check('document.querySelector("#picked").textContent===""')
  await click('#confirm')
  await check(cards + ' !== "—,—,—"')
  await click('#reset')
  await check(cards + '==="—,—,—"')
  await click('#browse')
  await write('#search','1152')
  await click('.result summary')
  await click('.result .options button')
  await check(cards + '==="钢化你心,—,—"')
  await click('#query')
  await check('document.querySelector("#status").textContent.includes("补齐")')
  await click('#connection')
  await check('document.querySelector("#mode").textContent==="模拟已断开"')
  console.log('KIWI DESKTOP PASS · 243 searchable · hero/compare/warning/place/reroll/reset')
  const { testVoiceUI }=await import('./voice-smoke.mjs')
  await testVoiceUI(wc,script,click,check,capture)
}
