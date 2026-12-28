import type {BrowserWindow} from 'electron'
import {nativeTheme} from 'electron'
import {setTimeout as delay} from 'node:timers/promises'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {deniedKey,goodKey,seen} from './gateway-stub.mjs'

// Offline walk through the desktop page: connect, settings, preview, a simulated call.
export async function deskUiCheck(win:BrowserWindow,fixture:BrowserWindow){
  assert.ok(process.argv.includes('--smoke'))
  const path='out/desk-ui/'
  mkdirSync(path,{recursive:true})
  const wc=win.webContents
  wc.setAudioMuted(true)
  const problems:string[]=[]
  wc.on('console-message',e=>{if(e.level==='error'||e.level==='warning')problems.push(e.message)})
  const js=(code:string)=>wc.executeJavaScript(code,true)
  const click=(id:string)=>js('document.getElementById("'+id+'").click()')
  const shot=async(name:string,settle=420)=>{
    await delay(settle);wc.invalidate();await delay(120)
    writeFileSync(path+name+'.png',(await wc.capturePage()).toPNG())
  }
  const wait=async(code:string,ms=6000)=>{
    const end=Date.now()+ms
    while(Date.now()<end){if(await js(code))return;await delay(40)}
    await shot('error')
    assert.fail('Timeout: '+code+' '+JSON.stringify(await js('[document.body.dataset.state,message.textContent,keyResult.textContent]'))+problems.join('\n'))
  }
  const fits=async(name:string)=>{
    const bad=await js(`(()=>{const top=document.querySelector('dialog[open]');const q=top?[...top.querySelectorAll('button,select,.set,.block,.seg,.cards label,#keyForm,#keySaved')]:
      [...document.querySelectorAll('body>header,section,footer,button,.statusbar,#options,.controls,#welcome h2,#welcome p')];
      return q.filter(e=>{const b=e.getBoundingClientRect(),s=getComputedStyle(e);if(!b.width||!b.height)return false;
        const inTabs=e.closest('.tabs')
        return !inTabs&&(b.left<0||b.right>innerWidth+1)||!top&&(b.top<0||b.bottom>innerHeight+1)||s.overflow==='visible'&&e.scrollWidth>e.clientWidth+2}).map(e=>[e.id||e.className||e.textContent.slice(0,16),e.scrollWidth,e.clientWidth])})()`)
    assert.deepEqual(bad,[],name+' '+JSON.stringify(bad))
  }
  const size=async(w:number,h:number)=>{win.setContentSize(w,h);await delay(160)}
  const tab=(name:string)=>js(`document.querySelector('[data-tab=${name}]').click()`)
  // Windows paints three caption buttons over the right end of the title bar.
  if(process.platform!=='win32')await js(`(()=>{const h=document.querySelector('body>header');h.style.paddingRight='146px';h.style.paddingLeft='14px'})()`)
  const sizes=[[380,480],[736,514],[912,581],[1120,740]] as const

  await wait('document.body.dataset.ready==="true"')
  assert.ok(await js('begin.disabled&&!connectRow.hidden&&pickRow.hidden'))
  for(const [w,h] of sizes){await size(w,h);await fits('welcome '+w);await shot('welcome-'+w)}

  // Connect
  await click('connect')
  await wait('prefs.open&&document.activeElement.id==="keyInput"')
  await shot('connect-empty')
  const type=async(id:string,value:string)=>{await js(`${id}.value=${JSON.stringify(value)};${id}.dispatchEvent(new Event('input',{bubbles:true}));true`)}
  await click('keySave')
  await wait('keyResult.dataset.tone==="bad"')
  await type('keyInput','too short')
  await click('keySave')
  await wait('keyResult.textContent.includes("重新复制")')
  assert.equal(seen.length,0)
  await type('keyInput',deniedKey)
  await click('keySave')
  await wait('keyResult.textContent.includes("未保存")')
  assert.ok(await js('begin.disabled&&!keyForm.hidden&&keyInput.value.length===0&&keyInput.type==="password"'))
  await shot('connect-rejected')
  await type('keyInput',' Bearer '+goodKey+' ')
  await click('keySave')
  await wait('!keySaved.hidden&&keyForm.hidden&&keyResult.dataset.tone==="good"')
  assert.ok(await js('keyInput.value===""&&access.classList.contains("ready")'))
  assert.ok(!(await js('document.documentElement.outerHTML') as string).includes(goodKey))
  assert.ok(!(await js('window.settingsApi.read().then(v=>JSON.stringify(v))') as string).includes(goodKey))
  await shot('connect-saved')
  assert.equal(await js('window.settingsApi.open("official")'),true)
  assert.equal(await js('window.settingsApi.open("https://example.com")'),false)

  // Every pane, both window extremes
  for(const name of ['connect','buddy','sound','record','look','keys','data','about']){
    await tab(name)
    for(const [w,h] of [[380,480],[1120,740]] as const){await size(w,h);await fits(name+' '+w);await shot('pane-'+name+'-'+w,260)}
  }
  await tab('buddy')
  await click('voicePick')
  await wait('voiceList.querySelectorAll("[role=option]").length===6')
  await js('voiceList.querySelectorAll("[role=option]")[2].click()')
  await wait('voiceNow.textContent==="沐沐"')
  await js('voicePanel.scrollIntoView({block:"center"})')
  await shot('voices')
  await js('voiceList.querySelector(".hear").click()')
  await wait('[...voiceList.querySelectorAll(".hear")].some(b=>b.textContent==="停止")')
  await js(`document.querySelector('[name=tone][value=coach]').click()`)
  await tab('keys')
  await js(`document.querySelector('[data-key=keyMark]').click()`)
  const press=(code:string,more='')=>js(`document.querySelector('[data-key=keyMark]').dispatchEvent(new KeyboardEvent('keydown',{code:'${code}',key:'x',bubbles:true${more}}));true`)
  await press('KeyM')
  await wait('keyNote.textContent.includes("需要 Ctrl")')
  await press('F8',',ctrlKey:true,shiftKey:true')
  await wait('keyNote.textContent.includes("已经用在")')
  await press('KeyM',',ctrlKey:true,altKey:true')
  await wait('keyNote.textContent.includes("Ctrl + Alt + M")')
  await tab('look')
  await js(`document.querySelector('[name=theme][value=light]').click()`)
  await wait('matchMedia("(prefers-color-scheme:light)").matches')
  await js(`document.querySelector('[name=glow][value=frost]').click()`)
  await wait('document.documentElement.dataset.glow==="frost"')
  await shot('light-look')
  await tab('connect');await shot('light-connect')
  await js('prefs.close()');await shot('light-home')
  const saved=JSON.parse(readFileSync('out/settings-test.json','utf8'))
  assert.equal(saved.voice,'v-mumu');assert.equal(saved.tone,'coach');assert.equal(saved.keyMark,'Control+Alt+M');assert.equal(saved.theme,'light')
  assert.ok(!JSON.stringify(saved).includes('fixture-key'))
  await js('window.settingsApi.write({folder:"/tmp/elsewhere",theme:"nope"})')
  assert.equal(JSON.parse(readFileSync('out/settings-test.json','utf8')).folder,'')
  nativeTheme.themeSource='dark'
  await click('settings');await tab('data')
  await click('resetAll')
  assert.equal(await js('resetAll.textContent'),'确认恢复')
  await click('resetAll')
  await wait('document.documentElement.dataset.glow==="moss"&&access.classList.contains("ready")')

  // Microphone stays shut unless the page armed a test first
  const denied=await js('navigator.mediaDevices.getUserMedia({audio:true}).then(()=>"open",e=>e.name)')
  assert.equal(denied,'NotAllowedError')
  await js(`window.realMic=navigator.mediaDevices.getUserMedia;navigator.mediaDevices.getUserMedia=async()=>{
    const ctx=window.synth=new AudioContext();await ctx.resume();const out=ctx.createMediaStreamDestination(),osc=ctx.createOscillator(),gain=ctx.createGain()
    osc.frequency.value=220;gain.gain.value=.22;osc.connect(gain).connect(out);osc.start();return window.micFixture=out.stream};true`)
  await tab('sound')
  await click('micTest')
  await wait('micMeter.querySelectorAll(".lit").length>2')
  await shot('mic-test',100)
  await js('prefs.close()')
  await wait('micFixture.getAudioTracks()[0].readyState==="ended"')

  // Preview and call
  fixture.setContentSize(1280,720)
  await fixture.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<title>f</title><style>body{margin:0;height:100vh;background:linear-gradient(#27435f,#101b2b 70%);color:#dbe9f5;display:grid;place-items:center;font:600 4vh sans-serif}div{display:flex;gap:3vw}p{width:20vw;height:52vh;margin:0;border:2px solid #b8955a;background:#0b1522;display:grid;place-items:center}i{position:absolute;left:0;bottom:0;height:1vh;background:#b8955a;animation:p 3s linear infinite}@keyframes p{from{width:1vw}to{width:100vw}}</style><div><p>虚幻武器</p><p>弹跳蜜蜂</p><p>亮出你的剑</p></div><i></i>'))
  fixture.showInactive()
  await click('one')
  await wait('picker.open&&sources.querySelectorAll("button").length===1')
  await shot('picker')
  await js('sources.querySelector("button").click()')
  await wait('!callSource.hidden&&callPreview.videoWidth>0&&!begin.disabled',9000)
  assert.ok(await js('!micState.classList.contains("on")&&!cloudState.classList.contains("on")'))
  await shot('preview',900)
  assert.ok(await js('!capture.checked&&!keepText.checked&&!document.querySelector("#autoOffer").checked'))
  await click('capture')
  await wait('capture.checked&&document.querySelector("#pane-record [data-bind=capture]").checked')
  await click('keepText')
  await wait('keepText.checked&&document.querySelector("#pane-record [data-bind=keepText]").checked')
  await click('begin')
  await wait('document.body.dataset.state==="active"&&shareState.textContent.includes("共享中")&&recordState.classList.contains("on")',16000)
  await wait('lines.children.length>=2')
  await wait('document.querySelector("#lookup").textContent.includes("已收到查询结果")',6500)
  await shot('call',900)
  assert.ok(await js('miniOrb.checkVisibility()&&!orb.checkVisibility()'))
  await size(380,480);await fits('call 380');await shot('call-380')
  await size(912,581);await fits('call 912');await shot('call-912')
  await size(1120,740)
  await click('settings');await tab('record')
  assert.ok(await js('!lockNote.hidden&&document.querySelector("[name=quality]").disabled&&keyForget.disabled'))
  await shot('settings-in-call')
  await tab('sound')
  await js(`(()=>{const v=document.querySelector('[data-bind=volume]');v.value=40;v.dispatchEvent(new Event('input',{bubbles:true}));v.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await wait('volumeOut.textContent==="40%"')
  assert.equal(await js('window.settingsApi.forgetKey().then(r=>r.ok)'),false)
  await js('prefs.close()')
  await click('mute');await wait('mute.textContent.includes("开麦")&&miniOrb.dataset.mood==="muted"')
  await shot('muted',200)
  await click('mute')
  await click('stopShare')
  await wait('!welcome.hidden&&headline.textContent==="共享已停止"')
  await shot('unshared')
  await click('hang')
  await wait('document.body.dataset.state==="idle"&&saveStatus.textContent.includes("已保存")',9000)
  await shot('ended')
  await click('bookBtn')
  await wait('matches.children.length>0')
  if(await js('window.settingsApi.read().then(v=>v.hasPack)')){
    assert.ok(await js('matches.children.length===243'))
    await js('search.value="EZ";search.dispatchEvent(new Event("input"));true')
    assert.ok(await js('matches.firstChild.textContent.includes("三相之力")'))
  }else{
    assert.ok(await js('!autoOffer.disabled&&matches.children.length===234'))
    await js('search.value="诺手";search.dispatchEvent(new Event("input"));true')
    assert.ok(await js('matches.firstChild.textContent.includes("诺克萨斯之手")&&matches.firstChild.textContent.includes("避坑提醒")'))
    await js('search.value="珠光护手";search.dispatchEvent(new Event("input"));true')
    assert.ok(await js('matches.firstChild.textContent.includes("选取率")'))
    await js('search.value="让二追三";search.dispatchEvent(new Event("input"));true')
    assert.ok(await js('matches.firstChild.textContent.includes("让二追三")'))
  }
  await shot('library')
  await js('library.close()')

  // Remove the key
  await click('access')
  await click('keyForget');await click('keyForget')
  await wait('!keyForm.hidden&&!access.classList.contains("ready")&&begin.disabled')
  assert.deepEqual(problems,[])
  console.log('DESK UI PASS')
}
