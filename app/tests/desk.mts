import type {BrowserWindow} from 'electron'
import {randomInt} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {mkdirSync,readFileSync,writeFileSync,readdirSync,statSync} from 'node:fs'
import assert from 'node:assert/strict'
import {veyra} from '../src/data/match.mjs'
export async function deskCheck(win:BrowserWindow,fixture:BrowserWindow,paid:boolean){
  assert.ok(paid?process.argv.includes('--desk-paid')&&process.argv.includes('--permit-one'):process.argv.includes('--smoke'))
  const pairs=paid&&process.argv.includes('--veyra-proof')
  const replay=process.argv.includes('--replay-offers')
  if(pairs)assert.ok(veyra?.date==='2026-12-25')
  const latency=paid&&process.argv.includes('--latency-proof')
  const proof=pairs||latency||paid&&process.argv.includes('--match-proof')
  const path='out/desk-'+(replay?'replay':latency?'latency':pairs?'veyra':proof?'match':paid?'paid':'test')+'/'
  mkdirSync(path,{recursive:true})
  const wc=win.webContents
  wc.setAudioMuted(true)
  const js=(code:string)=>wc.executeJavaScript(code,true)
  const click=(name:string)=>js('document.getElementById("'+name+'").click()')
  const shot=async(name:string)=>{
    wc.invalidate();await delay(200)
    const png=await wc.capturePage()
    writeFileSync(path+name+'.png',png.toPNG())
  }
  const wait=async(code:string,ms=6000)=>{
    const end=Date.now()+ms
    while(Date.now()<end){
      if(await js(code))return
      await delay(50)
    }
    await shot('error')
    console.log(await js('[document.body.dataset.state, message.textContent, saveStatus.textContent, shareState.textContent, noteState.textContent]'))
    assert.fail('Timeout: '+code)
  }
  await wait('document.body.dataset.ready==="true"')
  const before=Date.now()
  const size=async(w:number,h:number,name:string)=>{
    win.setContentSize(w,h)
    await delay(180)
    await shot(name)
    const bad=await js(`[...document.querySelectorAll('body>header, section, footer,button,.statusbar,#options,.controls, #welcome h2, #welcome p')].filter(e=>{
      const b=e.getBoundingClientRect()
      return b.width&&b.height&&(b.left<0||b.right>innerWidth+1||b.top<0||b.bottom>innerHeight+1||e.scrollWidth>e.clientWidth+1)
    }).map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth])`)
    console.log(name,await js('[innerWidth,innerHeight]'),bad)
    assert.equal(bad.length,0)
  }
  await shot('initial')
  if(!paid){
    await size(380,480,'small')
    await size(736,514,'medium')
    await size(912,581,'laptop')
    await size(1024,660,'home')
    await click('bookBtn')
    await wait('matches.children.length===243')
    await js('search.value="虚幻武器";search.dispatchEvent(new Event("input"));true')
    assert.ok(await js('matches.textContent.includes("攻击特效")'))
    await shot('book')
    await js('search.value="EZ";search.dispatchEvent(new Event("input"));true')
    assert.ok(await js('matches.firstChild.textContent.includes("三相之力")'))
    if(veyra)assert.ok(await js('matches.firstChild.textContent.includes("Veyra · '+veyra.date+'")&&veyraInfo.textContent.includes("已加载")'))
    await shot('routes')
    await js('search.value="让二追三";search.dispatchEvent(new Event("input"));true')
    assert.ok(await js('matches.firstChild.textContent.includes("TES")'))
    assert.ok(await js('!!limit.querySelector("option[value=\\\"60\\\"]")'))
    await js('library.close()')
  }
  const code=String(randomInt(1800,9700))
  const {screen}=await import('electron')
  const scale=screen.getPrimaryDisplay().scaleFactor
  fixture.setContentSize(Math.round(1920/scale),Math.round(1080/scale))
  await fixture.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<title>MOSS · 看屏测试</title><style>body{margin:0;background:#162c45;color:white;display:grid;place-items:center;height:100vh;font:bold 35vh Arial;overflow:hidden}i{position:absolute;left:0;bottom:0;background:#50ddbb;height:2vh;animation:p 4s linear infinite}@keyframes p{from{width:1vw}to{width:100vw}}</style>'+code+'<i></i>'))
  const showOffer=()=>fixture.webContents.executeJavaScript(`document.body.innerHTML='<div style="text-align:center;font: bold 7vh sans-serif">伊泽瑞尔 · 第一轮<br><br><div style="display:flex;gap:3vw;font-size:5vh"><span>虚幻武器</span><span>弹跳蜜蜂</span><span>亮出你的剑</span></div></div><i></i>';true`)
  if(pairs)await fixture.webContents.executeJavaScript(`document.body.innerHTML='<div style="font:bold 7vh sans-serif">伊泽瑞尔 · 已选亮出你的剑<br>查询搭配 · 弹跳蜜蜂</div><i></i>';true`)
  else if(latency)await fixture.webContents.executeJavaScript(`document.body.innerHTML='<div style="text-align:center;font:bold 6vh sans-serif">辛吉德<br><br><div style="display:flex;gap:5vw;font-size:5vh"><span>没法力，没问题</span><span>由心及物</span><span>火狐</span></div></div><i></i>';true`)
  else if(proof)await showOffer()
  if(replay){
    const html='out/auto-check/replay.html'
    fixture.webContents.setAudioMuted(true)
    writeFileSync(html,'<!doctype html><meta charset="utf-8"><title>MossBuddy offline QA</title><body style="margin:0;background:#142333"><canvas width="1920" height="1080" style="width:100vw;height:100vh;display:block"></canvas>')
    await fixture.loadFile(html)
  }
  fixture.showInactive()
  await delay(380)
  await js(`navigator.mediaDevices.getUserMedia=async()=>{
    const ctx=window.synth=new AudioContext({sampleRate:16000})
    await ctx.resume()
    const target=window.inject=ctx.createMediaStreamDestination()
    const gen=ctx.createOscillator(),gain=ctx.createGain()
    gen.frequency.value=997
    gain.gain.value=${paid||replay?0:.04}
    gen.connect(gain);gain.connect(target);gen.start()
    return window.micFixture=target.stream
  };limit.value='1';true`)
  const pick=async()=>{
    await wait('picker.open&&sources.querySelectorAll("button").length===1')
    await shot('picker')
    await js('sources.querySelector("button").click()')
    await wait('!callSource.hidden&&callPreview.videoWidth>0')
  }
  await click('one')
  await pick()
  await wait('!begin.disabled')
  await shot('preview')
  assert.ok(await js('!window.micFixture&&!cloudState.classList.contains("on")'))
  if(!paid){
    await js('window.savedGet=navigator.mediaDevices.getUserMedia;navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException("test","NotAllowedError")};true')
    await click('begin')
    await wait('!begin.disabled&&message.textContent.includes("拒绝")&&!callSource.hidden')
    await js('navigator.mediaDevices.getUserMedia=window.savedGet;true')
  }
  await click('begin')
  const live='document.body.dataset.state==="active"&&shareState.textContent.includes("共享中")&&recordState.classList.contains("on")&&micState.classList.contains("on")&&cloudState.classList.contains("on")'
  await wait(live,16000)
  console.log('Source',await js('[callPreview.videoWidth,callPreview.videoHeight,callPreview.srcObject.getVideoTracks()[0].getSettings().frameRate]'))
  await delay(paid?1300:3800)
  if(replay){
    const count=Number(readFileSync('out/auto-check/count.txt','ascii'))
    assert.equal(count,469)
    await js('window.seen=[];window.voice.subscribe(e=>{if(e.type==="offer"||e.type==="answerTime")seen.push(e)});true')
    await fixture.webContents.executeJavaScript(`(async()=>{
      const ctx=document.querySelector('canvas').getContext('2d')
      const start=performance.now()
      for(let i=0;i<${count};i++){
        const img=new Image()
        img.src='frames/'+i+'.jpg'
        await img.decode()
        await new Promise(r=>setTimeout(r,Math.max(0,start+i*100-performance.now())))
        ctx.drawImage(img,0,0)
      }
      return true
    })()`)
    await delay(2300)
    console.log('Seen',JSON.stringify(await js('seen.filter(e=>e.type==="offer")')))
  }else if(paid){
    await js(`window.probe={};window.voice.subscribe(e=>{
      if(e.type==='speech'&&!e.active){probe.stopped=Date.now();if(probe.audio<probe.stopped)delete probe.audio}
      if(e.type==='audio'&&!probe.audio)probe.audio=Date.now()
      if(e.type==='quick'&&!probe.quick)probe.quick=Date.now()
    });true`)
    for(const n of [0,1]){
      const stem=latency?'latency-'+n:pairs&&!n?'veyra-check':(proof?'match-check-':'av-question-')+n
      const wav=readFileSync('out/kiwi-test/'+stem+'.wav').toString('base64')
      const count=await js('lines.querySelectorAll("article:not(.me)").length')
      await js(`(async()=>{window.probe={};const p=synth.createBufferSource();p.buffer=await synth.decodeAudioData(Uint8Array.from(atob("${wav}"),s=>s.charCodeAt(0)).buffer);p.connect(inject);return new Promise(r=>{p.onended=()=>{probe.end=Date.now();r(true)};p.start()})})()`)
      await wait('lines.querySelectorAll("article:not(.me)").length>'+count,22000)
      await delay(latency?1200:proof?6000:n?2500:1000)
      const until=Date.now()+(n?24000:12000)
      let quiet=0
      while(Date.now()<until){
        if(await js('document.querySelector("#phase").textContent.includes("回答")'))quiet=0
        else if(++quiet>=(proof?23:15))break
        await delay(150)
      }
      const t=await js('probe')
      console.log('LATENCY',n,JSON.stringify({endToAudio:t.audio-t.end,stoppedToAudio:t.audio-t.stopped,endToQuick:t.quick-t.end}))
      console.log('Assistant',await js('Array.from(lines.querySelectorAll("article:not(.me) span"),x=>x.textContent)'))
      await shot(n?'answer':'vision')
      if(proof&&!n)await fixture.webContents.executeJavaScript(`document.body.innerHTML='<div style="font: bold 9vh sans-serif">已购装备 · ${latency?'瑞莱的冰晶节杖':'三相之力'}</div><i></i>';true`)
    }
    if(!proof)console.log('challenge',code)
  }else{
    await wait('lines.children.length>=2&&lines.textContent.includes("中间 · 弹跳蜜蜂")')
    await size(380,480,'active-small')
    await size(1024,660,'active')
    await showOffer()
    await delay(450)
    wc.send('desk:pick')
    await wait('lines.textContent.split("中间 · 弹跳蜜蜂").length>=3',4500)
    await delay(750)
    await shot('quick')
    if(process.argv.includes('--black-transition')){
      await fixture.webContents.executeJavaScript(`document.body.style.background='black';document.body.innerHTML='';true`)
      await delay(6300)
      assert.ok(await js('recordState.classList.contains("on")'))
      await showOffer()
      await delay(1000)
    }
    if(process.argv.includes('--offer-samples')){
      const cases=JSON.parse(readFileSync('out/kiwi-test/film-result.json','utf8')).rows
      const cards=JSON.parse(readFileSync('data/kiwi.json','utf8')).all
      let count=0
      for(let i=0;i<13;i++){
        const raw=readFileSync('out/window-test/'+i+'.jpg').toString('base64')
        const ids:number[]=await js(`(async()=>{
          const {readOffer}=await import('./offer.js')
          const image=await createImageBitmap(new Blob([Uint8Array.from(atob('${raw}'),c=>c.charCodeAt(0))],{type:'image/jpeg'}))
          const c=document.createElement('canvas')
          c.videoWidth=c.width=image.width;c.videoHeight=c.height=image.height
          c.getContext('2d').drawImage(image,0,0)
          return readOffer(c,()=>true)
        })()`)
        const actual=ids.map(id=>cards.find((c:{id:number})=>c.id===id).name)
        if(actual.length){assert.deepEqual(actual,cases[i]?.names);count++}
        else if(i<11)console.log('Missing fixture',i)
      }
      console.log('Replay panels',count,'of 11, no wrong position or HUD hit')
      assert.ok(count>=10)
      const four=['虚幻武器','弹跳蜜蜂','亮出你的剑','巨人杀手']
      await js('window.passive=[];window.voice.subscribe(e=>{if(e.type==="offer")passive.push(e.ids)});true')
      assert.ok(await js('autoOffer.checked'))
      await click('autoOffer')
      await fixture.webContents.executeJavaScript(`(()=>{
        document.body.innerHTML='<canvas width="1920" height="1080" style="width:100vw;height:100vh"></canvas><i></i>'
        const g=document.querySelector('canvas').getContext('2d')
        g.fillStyle='#273954';g.fillRect(0,0,1920,1080)
        g.font='bold 22px "Microsoft YaHei"';g.textAlign='center'
        const names=${JSON.stringify(four)}
        names.forEach((name,i)=>{
          const x=408+i*368
          g.fillStyle='#ffe1bb';g.fillRect(x-162,192,324,530)
          g.fillStyle='#020909';g.fillRect(x-139,215,278,480)
          g.fillStyle='white';g.fillText(name,x,452)
        })
        return true
      })()`)
      await delay(900)
      assert.deepEqual(await js('passive'),[])
      await click('autoOffer')
      await wait('passive.length>0',5500)
      await delay(500)
      assert.deepEqual(await js('passive'),[four.map(n=>cards.find((c:{name:string})=>c.name===n).id)])
      console.log('4-card window, opt-out and single announcement PASS')
      await showOffer()
    }
    await click('mute')
    assert.ok(await js('!micFixture.getAudioTracks()[0].enabled'))
    await click('mute')
    await click('callPick')
    await wait('picker.open&&callSource.hidden&&recordState.classList.contains("on")')
    await delay(550)
    fixture.setContentSize(820,462)
    await pick()
    await wait(live)
    await delay(1100)
  }
  await click(paid?'hang':'pause')
  await wait('document.body.dataset.state==="idle"&&noteState.textContent.includes("已保存")&&saveStatus.textContent.includes("已保存")',8000)
  assert.ok(await js('micFixture.getAudioTracks()[0].readyState==="ended"'))
  await shot('saved')
  const dir='out/record-test/'
  const recent=readdirSync(dir).filter(f=>statSync(dir+f).mtimeMs>=before&&f.endsWith('.webm'))
  assert.equal(recent.length,1)
  const txt=readFileSync(dir+recent[0].replace('.webm','.txt'),'utf8')
  const log=readFileSync(dir+recent[0].replace('.webm','.log'),'utf8')
  assert.match(log,/共享画面/)
  assert.match(log,/录制已保存/)
  if(replay){
    const events=log.trim().split(/\r?\n/).map(s=>JSON.parse(s))
    const picks=events.filter(e=>e.事件==='自动选牌')
    console.log('Replay',recent[0],picks.map(e=>[e.英雄,e.牌面,e.识别毫秒]))
    console.log('Voice',events.filter(e=>e.事件==='海斗直答'&&e.阶段==='首音').map(e=>e.请求后毫秒))
    assert.deepEqual(picks.map(p=>p.牌面),[
      '命运之武器 / 无尽大杀四方 / 奥术公理',
      '最万用的瞄准镜 / 海牛阿福的勇士 / 双刀流','最万用的瞄准镜 / 巨人杀手 / 双刀流','珠光护手 / 巨人杀手 / 双刀流',
      '升级：贪欲九头蛇 / 急速之追求 / 火上浇油','升级：贪欲九头蛇 / 鼓声暴起 低音轰鸣 / 火上浇油','罪恶快感 / 鼓声暴起 低音轰鸣 / 火上浇油',
      '豪猪 / 邦！ / 神圣干预','豪猪 / 邦！ / 面包和奶酪','渴血 / 由心及物 / 终极循环往复'
    ])
    assert.equal(picks[0].英雄,'凯特琳')
    assert.ok(picks.slice(1).every(e=>e.英雄==='德莱厄斯'))
    assert.equal(events.filter(e=>e.事件==='海斗直答'&&e.阶段==='请求').length,10)
    if(paid){
      assert.equal(events.filter(e=>e.事件==='海斗直答'&&e.阶段==='首音').length,10)
      assert.doesNotMatch(txt,/\s我　/)
      assert.match(txt,/巨人杀手/)
    }
    console.log('REPLAY PASS')
    return
  }
  if(process.argv.includes('--black-transition'))assert.match(log,/录制黑屏[\s\S]*录制画面恢复/)
  assert.ok(!log.includes('共享的画面里有什么')&&!log.includes('OCR预热'))
  const b64=readFileSync(dir+recent[0]).toString('base64')
  const levels=await js(`(async()=>{
    const ctx=new AudioContext({sampleRate:48000})
    try{
      const audio=await ctx.decodeAudioData(Uint8Array.from(atob("${b64}"),c=>c.charCodeAt(0)).buffer)
      const data=audio.getChannelData(0)
      const peaks=[]
      for(let i=0;i<data.length;i+=48000)peaks.push(+data.subarray(i,i+48000).reduce((p,s)=>Math.max(p,Math.abs(s)),0).toFixed(3))
      return peaks
    }finally{await ctx.close()}
  })()`)
  console.log('ARCHIVE',recent[0],statSync(dir+recent[0]).size,txt.length,levels)
  assert.ok(Math.max(...levels)>.07)
  assert.ok(txt.includes('  我')&&txt.includes('  MOSS-Live'))
  if(paid){
    if(latency){
      assert.match(log,/选牌核对/)
      assert.match(txt,/偏右边火狐/)
      assert.match(txt,/兰德里的折磨/)
      assert.equal(log.split('"阶段":"首音"').length-1,2)
      assert.doesNotMatch(log,/"阶段":"超时"/)
      assert.equal(txt.split('  MOSS-Live').length-1,2)
    }else if(pairs){
      assert.match(txt,/71[.点]52|七十一点五二/)
      assert.match(txt,/16,?779|一万六千七百七十九/)
      assert.match(txt,/魔宗/)
    }else if(proof){
      assert.match(txt,/弹跳蜜蜂/)
      assert.match(txt,/魔宗/)
      assert.match(log,/快报入队/)
      assert.match(log,/选牌核对/)
    }else{
      assert.ok(txt.includes(code))
      assert.match(log,/confirmed/)
    }
  }
  if(!paid){
    assert.ok(!txt.includes('请问'))
    assert.match(log,/快报入队/)
    assert.match(log,/快报播放结束/)
    assert.match(txt,/中间 · 弹跳蜜蜂/)
    await wait('!begin.disabled')
    await click('begin')
    await wait(live)
    await delay(1450)
    await click('hang')
    await wait('!callPreview.srcObject&&saveStatus.textContent.includes("已保存")&&noteState.textContent.includes("已保存")')
    await click('one')
    await pick()
    await wait('!begin.disabled')
    await click('begin')
    await wait(live)
    await delay(1500)
    const end=new Promise<void>(resolve=>win.once('closed',()=>resolve()))
    win.close()
    await end
    const clips=readdirSync(dir).filter(f=>statSync(dir+f).mtimeMs>=before&&f.endsWith('.webm'))
    assert.equal(clips.length,3)
    for(const clip of clips){
      const log=readFileSync(dir+clip.replace('.webm','.log'),'utf8')
      assert.match(log,/录制已保存/)
      assert.match(log,/文字已保存/)
      assert.match(log,/"阶段":"idle"/)
    }
    console.log('Pause, hangup and close archived',clips.length,'calls')
  }
  console.log('DESK PASS')
}
