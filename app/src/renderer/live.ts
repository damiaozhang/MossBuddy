import {attachMic,tapPlayback,recordingBusy,recordCall} from './recorder.js'
import {noteEvent} from './call-notes.js'
import { Playback } from './playback.js'
import {beginVideo,boardCard,hasSource,isDisplay,isSharing,releaseVideo,shared,stopSource} from './call-screen.js'
import type {ScreenMode,VideoConfig} from '../voice.js'
import type { VoiceBridge, VoiceEvent, VoiceCommand, Phase, Limit } from '../voice.js'
declare global {interface Window {voice: VoiceBridge}}

const el=(id:string)=>document.getElementById(id)!
const button=(id:string)=>el(id) as HTMLButtonElement
const bridge=window.voice
const consent=el('consent') as HTMLDialogElement
const phases:Record<Phase,string>={
  idle:'等待开始',permission:'等待麦克风授权',connecting:'正在连接',attaching:'创建独立会话',
  setting:'配置语音搭子',media:'核对音频格式',active:'已接通',closing:'正在挂断'
}
const bars=Array.from({length:36},()=>el('meter').appendChild(document.createElement('i')))
const mark=document.querySelector<HTMLElement>('.brandMark')!
let captionsHidden=false
let activeId=0, attempt=0, started=0, minutes:Limit=1
let phase:Phase='idle', ready=false, muted=false, speaking=false, preparing=false
let paused=false,videoOrigin=0,sourceChange=0,memoryCount=0
const auto=el('autoTell') as HTMLInputElement
const remember=el('remember') as HTMLInputElement
const screenMode=():ScreenMode=>!el('autoRow').hidden&&auto.checked?'auto':'ask'
function memoryLabel(){
  text('memoryState',memoryCount?'接着聊 · 上次有 '+memoryCount+' 条记录':'挂断后续聊 · 仅本次运行')
  button('forget').disabled=!memoryCount
}
async function forget(){
  if(phase!=='idle'||preparing)return
  if(await send({type:'forget'})){
    memoryCount=0;memoryLabel()
    message('本机续聊记录已清空。')
  }
}
button('forget').onclick=()=>void forget()
remember.onchange=()=>{if(!remember.checked)void forget()}
let offer=false,mode:ScreenMode|undefined,videoConfig:VideoConfig|undefined
let toolReady=false,adviceLabel=''
let cues:Uint8Array[]=[]
let stream:MediaStream|undefined
let input:AudioContext|undefined
let output:AudioContext|undefined
let worklet:AudioWorkletNode|undefined
let playback:Playback|undefined

const text=(id:string,value:string)=>{el(id).textContent=value}
const message=(value:string)=>text('message',value)
const send=(cmd:VoiceCommand)=>bridge.command(cmd).catch(()=>0)
const stamp=(seconds:number)=>String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')
function updateClock(){
  const seconds=started?Math.max(0,Math.floor((Date.now()-started)/1000)):0
  text('clock',stamp(seconds))
  if (phase==='active') {
    const remaining=Math.max(0,minutes*60-seconds)
    const activity=[muted?'已静音':speaking?'你正在说话':'正在听',playback?.playing?'正在回答':''].filter(Boolean).join(' · ')
    text('phase',activity+' / 剩余 '+stamp(remaining))
    if (remaining<=Math.min(120,minutes*10)) message('通话即将自动结束，剩余 '+stamp(remaining)+'。')
  } else text('phase', paused&&phase==='idle'?'已暂停 · 已断开':phases[phase])
}
function display(){
  const connected=phase==='active'
  const busy=phase!=='idle' || preparing
  document.body.dataset.live=connected?'active':busy?'busy':'idle'
  el('setup').hidden=busy
  el('inCall').hidden=!busy
  button('pauseCall').disabled=button('mute').disabled=button('cut').disabled=!connected
  if(ready)text('startLive',paused?'继续对话':hasSource()?'开始看屏通话':'开始通话')
  button('hang').disabled=phase==='closing'
  auto.disabled=busy&&!connected
  text('hang',connected?'挂断':phase==='closing'?'结束中':'取消')
  text('mute',muted?'开麦':'静音')
  text('liveMode',connected?isSharing()?'已共享':'语音中':busy?'处理中':paused?'已暂停':'未连接')
  button('practiceTab').disabled=busy
  button('scanTab').disabled=busy
  const mic=Boolean(stream?.getAudioTracks()[0]?.enabled)
  const cloud=busy && phase!=='permission' && phase!=='idle'
  for (const [id,label,on] of [['micState','麦克风',mic],['cloudState','云端',cloud]] as const) {
    el(id).classList.toggle('on',on)
    el(id).querySelector('b')!.textContent=label+(on?' 开':' 关')
    el(id).querySelector('use')!.setAttribute('href',on?'#wave':id==='micState'?'#mic':'#cloud')
  }
  updateClock()
}
function meter(level:number) {
  bars.push(bars.shift()!)
  el('meter').append(bars.at(-1)!)
  const bar=bars.at(-1)!
  bar.classList.toggle('lit',level>0.015)
  bar.style.height=(4+Math.min(31,Math.round(level*100)))+'px'
}
function release() {
  ++attempt
  ++sourceChange
  window.dispatchEvent(new Event('call-ended'))
  releaseVideo()
  mode=videoConfig=undefined
  cues=[]
  toolReady=false
  adviceLabel=''
  text('lookupState','本地海克斯 · 243 张 · 腾讯 101')
  mark.style.removeProperty('--level')
  attachMic()
  stream?.getTracks().forEach(t=>t.stop())
  stream=undefined
  worklet?.port.close()
  worklet?.disconnect()
  worklet=undefined
  playback?.dispose()
  playback=undefined
  void input?.close().catch(()=>{})
  void output?.close().catch(()=>{})
  input=output=undefined
  muted=speaking=preparing=false
  el('lines').replaceChildren()
  for (const bar of bars) {bar.style.height='4px';bar.className=''}
}

function terminate(failed=false) {
  const id=activeId
  release()
  if (id) void send({type:failed?'failed':'end',id})
  if (id) phase='closing'
  else phase='idle'
  display()
}

async function acquire() {
  if (preparing || phase!=='idle' || !ready) return
  if(offer!==hasSource())return message('窗口状态已改变，请重新确认通话。')
  mode=offer?screenMode():undefined
  paused=false
  window.diag.event('通话确认',minutes)
  preparing=true
  display()
  const token=++attempt
  void window.vision.cues().then(files=>{
    // The local WAVs are 48 kHz mono signed PCM, with a canonical 44-byte header.
    if(attempt===token&&files.length===8&&files.every(f=>{
      if(f.length<48044||f.length%2)return false
      const header=new DataView(f.buffer,f.byteOffset,44)
      return header.getUint16(20,true)===1&&header.getUint16(22,true)===1&&header.getUint32(24,true)===48000&&
        header.getUint16(34,true)===16&&header.getUint32(40,true)===f.length-44
    }))cues=files.map(f=>new Uint8Array(f).slice(44))
  }).catch(()=>{})
  const id=await send({type:'prepare',minutes,consent:true,remember:remember.checked,...(mode?{screen:mode}:{})})
  if (!id || token!==attempt) {
    if (id) void send({type:'cancel',id})
    if(token!==attempt) return
    preparing=false
    message('无法开始通话，请检查本机配置后重试。')
    display()
    return
  }
  activeId=id
  phase='permission'
  display()
  message('仅申请麦克风。未授权前不会连接服务。')
  try {
    const device=await navigator.mediaDevices.getUserMedia({
      audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false
    })
    if (token!==attempt) {device.getTracks().forEach(t=>t.stop());return}
    stream=device
    const track=device.getAudioTracks()[0]
    track.enabled=false
    track.onended=()=>{if (token===attempt) terminate(true)}
    input=new AudioContext({sampleRate:16000,latencyHint:'interactive'})
    output=new AudioContext({sampleRate:48000,latencyHint:'interactive'})
    await Promise.all([input.resume(),output.resume(),input.audioWorklet.addModule(new URL('./microphone.js',import.meta.url))])
    if (token!==attempt) return
    if (input.sampleRate!==16000 || output.sampleRate!==48000 || track.readyState!=='live') throw new Error('Device unavailable')
    playback=new Playback(output,chunk=>{if(chunk)void send({type:'played',id,chunk})},30,0,tapPlayback)
    worklet=new AudioWorkletNode(input,'mono-input',{numberOfInputs:1,numberOfOutputs:1,channelCount:1,channelCountMode:'explicit'})
    worklet.onprocessorerror=()=>{if(token===attempt) terminate(true)}
    let frames=0
    worklet.port.onmessage=(event:MessageEvent<Uint8Array>)=>{
      if (token!==attempt || phase!=='active' || muted) return
      const pcm=event.data
      if (++frames%3===0) {
        let peak=0
        for (const v of new Int16Array(pcm.buffer)) peak=Math.max(peak,Math.abs(v))
        meter(peak/32768)
      }
      void send({type:'mic',id,pcm})
    }
    input.createMediaStreamSource(stream).connect(worklet)
    // The worklet only posts PCM to the port. Its output is always silent.
    worklet.connect(input.destination)
    if (!await send({type:'connect',id}) && token===attempt) terminate(true)
  } catch (error) {
    if (token!==attempt) return
    const notice=error instanceof DOMException && error.name==='NotAllowedError' ?
      '麦克风权限被拒绝，请检查 Windows 隐私设置后重试。' : '麦克风或播放设备不可用，请检查耳机和默认设备。'
    window.diag.event(notice.includes('拒绝')?'麦克风拒绝':'音频设备错误')
    release()
    await send({type:'cancel',id})
    if (activeId===id) {activeId=0;phase='idle';display()}
    if (!activeId || activeId===id) message(notice)
  }
}
function startFrames(){
  window.diag.event('通话选牌监测',mode==='auto'?1:0)
  beginVideo(activeId,videoConfig,()=>cues.length===8&&!!playback&&!playback.playing,videoOrigin)
}
function onEvent(event:VoiceEvent){
  if (event.type==='state' && event.phase==='permission' && preparing) activeId=event.id
  if (event.id!==activeId) return
  noteEvent(event)
  switch(event.type) {
    case 'progress':
      if(event.kind==='queued')text('lookupState','已查 101 · 等你说完再讲')
      if(event.kind==='audio'&&adviceLabel)text('lookupState',adviceLabel+' · 讲解 '+(event.ms/1000).toFixed(1)+' 秒')
      break
    case 'memory':
      memoryCount=event.count
      memoryLabel()
      break
    case 'features':
      videoConfig=event.video
      toolReady=event.tools
      text('lookupState',toolReady?'已接入 · 243 张海克斯 / 腾讯 101':'模型未确认查库工具')
      break
    case 'shared':
      shared(event.frames)
      if(event.frames===1)message((isDisplay()?'正在共享整块屏幕。':'正在共享所选窗口。')+'静音不会停止共享。')
      else if(!event.frames)message('已停止共享，语音通话继续。')
      display()
      break
    case 'knowledge':
      if(event.kind==='board'||event.kind==='advice')playback?.stop(0)
      if(event.kind==='advice'&&event.slot!==undefined&&phase==='active'){
        const offset=event.count===4?4:0
        try{playback?.add(0,0,cues[event.slot+offset]);window.diag.event('位置短报入队')}catch{window.diag.event('音频设备错误')}
      }
      text('lookupState',({lookup:'已查询本地海克斯',missing:'查库未命中，请核对牌名',confirmed:'模型已接收查库结果',
        insufficient:'101 样本不足，本组未推荐',board:event.count+' 张牌及本地资料已发送',advice:'腾讯 101 · 已请求本组讲解',cleared:toolReady?'已接入 · 243 张海克斯 / 腾讯 101':'模型未确认查库工具'})[event.kind])
      if(event.kind==='cleared'||event.kind==='board')adviceLabel=''
      if(event.choice!==undefined){
        adviceLabel='101 '+(event.basis==='overall'?'综合参考':event.basis==='close'?'接近，倾向':'优先')+
          (event.count===4?['第一张','第二张','第三张','第四张']:['左侧','中间','右侧'])[event.choice]+' · '+boardCard(event.card)
        text('lookupState',adviceLabel+' · 已请求讲解')
      }
      break
    case 'state':
      phase=event.phase
      started=event.started
      if (phase==='closing' || phase==='idle') release()
      if (phase==='idle') {activeId=started=0}
      if (phase==='active') {
        if (!stream) return terminate(true)
        stream.getAudioTracks()[0].enabled=true
        attachMic(stream)
        if(mode&&recordRequested)recordCall()
        recordRequested=false
        videoOrigin=performance.now()
        if(mode&&hasSource())startFrames()
      }
      message(phase==='idle'&&paused?'已暂停，麦克风已释放。继续时重新连接。'+event.message:
        event.message || (phase==='active' ? mode?(videoConfig&&hasSource()?'已开麦，正在准备画面。':'共享不可用，当前仅语音。'):'当前仅语音，可直接询问本地海克斯资料。' : phases[phase]))
      display()
      break
    case 'speech': speaking=event.active;if(speaking)playback?.stop(0);updateClock();break
    case 'audio':
      if (phase!=='active') return
      try {playback?.add(event.run,event.chunk,event.pcm)} catch {terminate(true)}
      break
    case 'stop':
      if (phase==='active') void send({type:'stopped',id:activeId,run:event.run,partial:playback?.stop(event.run)??0})
      break
    case 'caption': {
      if (phase!=='active'||captionsHidden) return
      const list=el('lines')
      let line=document.getElementById('line-'+event.turn)
      if (!line) {
        line=document.createElement('p')
        line.id='line-'+event.turn
        list.append(line)
      }
      const speaker=document.createElement('b')
      speaker.textContent=event.who==='me'?'我':'MOSS-Live'
      line.replaceChildren(speaker,document.createTextNode(event.text))
      if (!event.text) line.remove()
      while(list.childElementCount>24) list.firstChild!.remove()
      list.scrollTop=list.scrollHeight
      break
    }
  }
}
function selectPage(page:'scan'|'practice'|'voice') {
  if (phase!=='idle'||preparing) return
  if(page==='voice'&&hasSource()){
    window.dispatchEvent(new Event('watch-call'))
    if(el('toggleGuide').getAttribute('aria-pressed')==='true')button('toggleGuide').click()
  }else if(page!=='scan'&&(!el('scanPage').hidden||hasSource())) window.dispatchEvent(new Event('leave-scan'))
  const voice=page==='voice'
  el('scanPage').hidden=el('scanMode').hidden=page!=='scan'
  el('practicePage').hidden=el('mode').hidden=page!=='practice'
  el('voicePage').hidden=el('liveMode').hidden=!voice
  button('scanTab').setAttribute('aria-pressed',String(page==='scan'))
  button('practiceTab').setAttribute('aria-pressed',String(page==='practice'))
  button('voiceTab').setAttribute('aria-pressed',String(voice))
  if (voice) display()
}
button('scanTab').onclick=()=>selectPage('scan')
button('practiceTab').onclick=()=>selectPage('practice')
button('voiceTab').onclick=()=>selectPage('voice')
button('stopShare').onclick=()=>stopSource()
auto.onchange=()=>{
  if(phase==='active'&&hasSource()){
    mode=screenMode()
    if(mode==='ask'){
      playback?.stop(0)
      adviceLabel=''
      text('lookupState',toolReady?'腾讯 101 · 按需查库':'模型未确认查库工具')
    }
    void send({type:'share',id:activeId,screen:mode})
    message(mode==='auto'?'选牌自动讲解已开启。':'已关闭自动讲解，仍可语音提问。')
  }
}
window.addEventListener('source-change',()=>{
  const ticket=++sourceChange
  if(consent.open)consent.close()
  if(!el('voicePage').hidden){
    if(hasSource()&&phase==='active'){
      mode=screenMode()
      void send({type:'share',id:activeId,screen:mode}).then(ok=>{
        if(ticket!==sourceChange||!hasSource()||phase!=='active')return
        if(ok)startFrames()
        else message('未能发送新画面，当前仅语音。可重新选择。')
      })
    }
    if(!hasSource()&&phase==='active'){
      mode=undefined
      adviceLabel=''
      playback?.stop(0)
      message('画面已断开，通话仍在继续。可点「共享画面」重新选择。')
      text('lookupState',toolReady?'已接入 · 243 张海克斯 / 腾讯 101':'模型未确认查库工具')
    }
    display()
  }
})
button('pin').onclick=async ()=>{
  const pin=button('pin')
  const enabled=await bridge.pin(pin.getAttribute('aria-pressed')!=='true')
  pin.setAttribute('aria-pressed',String(enabled))
  pin.title=enabled?'取消置顶':'窗口置顶'
}
for (const option of document.querySelectorAll<HTMLButtonElement>('#limits button')) {
  option.onclick=()=>{
    minutes=Number(option.dataset.min) as Limit
    for(const b of document.querySelectorAll('#limits button')) b.setAttribute('aria-pressed',String(b===option))
  }
}
const help=el('launchHelp') as HTMLDialogElement
const together=el('recordWithCall') as HTMLInputElement
let recordRequested=false
function callAction(){
  text('acceptCall',!offer?'同意并开麦':!el('recordWithCallRow').hidden&&together.checked?'同意共享、开麦并录制':'同意共享并开麦')
}
together.onchange=callAction
button('closeHelp').onclick=()=>help.close()
button('startLive').onclick=()=>{
  if (!ready) return help.showModal()
  offer=hasSource()
  text('consentMedia',offer?isDisplay()?'将发送所选整块屏幕和麦克风声音，包括通知和切换后的窗口画面，不发送系统音频。':'将把预览的整个窗口和麦克风声音发送给 MOSS-Live。不发送系统声音。':
    '当前仅发送麦克风声音，接通后可点「共享画面」添加窗口或整屏。')
  text('consentHistory',remember.checked?(memoryCount?'将向 MOSS-Live 发送 '+memoryCount+' 条上次记录以续聊。':'')+'保留最近 10 条对话和上一组牌供续聊，退出程序即清除。':'本次不保留续聊记录。')
  el('recordWithCallRow').hidden=!offer||recordingBusy()
  el('ongoingRecording').hidden=!recordingBusy()
  callAction()
  text('minuteCount',String(minutes))
  consent.showModal()
  button('cancelCall').focus()
}
button('cancelCall').onclick=()=>consent.close()
button('acceptCall').onclick=()=>{
  recordRequested=offer&&!el('recordWithCallRow').hidden&&together.checked
  el('noteStatus').hidden=true
  consent.close()
  void acquire()
}
button('checkLive').onclick=async ()=>{
  const ok=await bridge.diagnose()
  if (phase==='idle') message(ok?'离线自检通过 · 模拟握手、音频帧和打断回执已验证。未开麦，未联网。':'离线检查失败，请重新启动应用。')
}
button('clearCaptions').onclick=()=>el('lines').replaceChildren()
button('hideCaptions').onclick=()=>{
  captionsHidden=!captionsHidden
  el('lines').replaceChildren()
  el('lines').classList.toggle('suppressed',captionsHidden)
  button('clearCaptions').disabled=captionsHidden
  button('hideCaptions').setAttribute('aria-pressed',String(captionsHidden))
  button('hideCaptions').title=captionsHidden?'显示此后收到的字幕':'清除字幕并暂停显示，适合拍摄'
  text('hideCaptions',captionsHidden?'恢复字幕':'隐藏字幕')
}
button('pauseCall').onclick=()=>{
  if(phase!=='active')return
  paused=true
  window.diag.event('暂停对话')
  terminate()
}
button('hang').onclick=()=>{window.diag.event('手动挂断');terminate();stopSource()}
button('cut').onclick=()=>{window.diag.event('打断回答');playback?.stop(0);void send({type:'cut',id:activeId})}
button('mute').onclick=()=>{
  if (!stream || phase!=='active') return
  muted=!muted
  window.diag.event(muted?'麦克风静音':'麦克风恢复')
  stream.getAudioTracks()[0].enabled=!muted
  if (muted) {speaking=false;for (const bar of bars) {bar.style.height='4px';bar.className=''}}
  void send({type:'mute',id:activeId,muted})
  display()
}
window.addEventListener('pagehide',()=>{if(activeId) terminate()})
window.addEventListener('keydown',e=>{
  if (!e.repeat && e.key==='Escape' && phase==='active'&&!document.querySelector('dialog[open]')) button('cut').click()
})
bridge.subscribe(onEvent)
void bridge.available().then(value=>{
  ready=value
  text('startLive',ready?hasSource()?'开始看屏通话':'开始通话':'如何连接')
  message(ready?'已检测到本机配置，尚未联网。首次建议试聊 1 分钟。':'当前为离线启动。可先自检或查看「如何连接」。')
})
setInterval(()=>{if(phase!=='idle') updateClock()},200)
const motion=matchMedia('(prefers-reduced-motion: reduce)')
setInterval(()=>{
  if (phase!=='active'||motion.matches) return
  const level=Math.min(1,(playback?.level??0)*2)
  mark.style.setProperty('--level',String(level))
},40)
