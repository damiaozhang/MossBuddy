import {Playback} from './playback.js'
import {readOffer} from './offer.js'
import {watchOffers} from './auto-offer.js'
import type {ReplayHero} from '../shared.js'
import {attachMic,recordCall,recordingBusy,setQuality,tapPlayback} from './recorder.js'
import {account,packAvailable,loadPrefs,lock,onPrefs,openPrefs,settings,shortcutText} from './prefs.js'
import {loudness,micConstraints,routeOutput} from './devices.js'
import {hasSource,videoSource,linkSource,unlinkSource,beginVideo,shared,releaseVideo,isSharing,isDisplay} from './call-screen.js'
import type {Phase,VoiceCommand,Limit,VideoConfig} from '../voice.js'
declare global {
  interface Window {desk:{
    heroes():Promise<ReplayHero[]>
    pick(cb:()=>void):void
    cues():Promise<Uint8Array[]>
    saved(cb:(ok:boolean,done:boolean)=>void):void
    notes(value:boolean):Promise<boolean>
    folder():Promise<boolean>
    library():Promise<{name:string;effect:string;keys?:string[]}[]>
  }}
}
const el=(id:string)=>document.getElementById(id)!
const btn=(id:string)=>el(id) as HTMLButtonElement
const field=(id:string)=>el(id) as HTMLInputElement
const modal=(id:string)=>el(id) as HTMLDialogElement
const set=(id:string,s:string)=>{el(id).textContent=s}
const msg=(s:string,warn=false)=>{set('message',s);el('message').classList.toggle('warn',warn)}
const state=(id:string,label:string,on:boolean)=>{
  el(id).classList.toggle('on',on)
  el(id).querySelector('b')!.textContent=label+(on?' 开':' 关')
}
const send=(c:VoiceCommand)=>window.voice.command(c).catch(()=>0)
const stamp=(s:number)=>String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')
const picker=modal('picker')
let phase:Phase='idle',ready=false,previewOnly=false,paused=false,muted=false,sharing=false,opening=false
let connected=false,deviceFailure='',deviceNote=''
let id=0,started=0,attempt=0,origin=0,sourceTicket=0,minutes:Limit=5
let config:VideoConfig|undefined,stream:MediaStream|undefined,device:MediaStream|undefined
let input:AudioContext|undefined,output:AudioContext|undefined,work:AudioWorkletNode|undefined,player:Playback|undefined,volume:GainNode|undefined
let lastLevel=0,who=false
let scanVersion=0,scanning:Promise<void>|undefined
async function checkOffer(manual:boolean,request=0){
  if(!settings().autoOffer)return
  const v=videoSource(),ticket=sourceTicket,call=id
  if(!v||!isSharing()||phase!=='active'||!v.videoWidth)return
  const began=Date.now(),version=++scanVersion
  const current=()=>version===scanVersion&&ticket===sourceTicket&&id===call&&isSharing()&&phase==='active'&&v===videoSource()&&v.readyState>=2
  // The OS recognizer is single-flight. Only the newest request may consume its result.
  if(scanning)await scanning
  if(!current())return
  const task=readOffer(v,current).catch(()=>[] as number[])
  scanning=task.then(()=>{})
  const ids=await task
  if(!current())return
  window.diag.event('选牌核对',Number(manual),ids.length,Date.now()-began)
  if(!ids.length&&manual)msg('没有读清完整牌名，试试直接说出这几张牌。',true)
  await send({type:'fast',id,ids,manual,ticket:request})
}
window.desk.pick(()=>void checkOffer(true))
let stopOffers:(()=>void)|undefined
let observer=0
function stopWatching(){
  ++observer
  stopOffers?.()
  stopOffers=undefined
}
async function startWatching(){
  stopWatching()
  const v=videoSource(),call=id,token=observer
  const active=()=>token===observer&&settings().autoOffer&&phase==='active'&&id===call&&videoSource()===v&&isSharing()
  if(!v||!active())return
  const heroes=await window.desk.heroes().catch(()=>[])
  if(!heroes.length&&packAvailable())return
  if(!active())return
  set('lookup','录像复盘 · 等待牌面')
  stopOffers=watchOffers(v,heroes,active,(hero,ids,ms,leaving)=>{
    if(!ids.length&&!leaving)player?.stop(0)
    if(id===call&&phase==='active')void send({type:'offer',id:call,hero,ids,ms,...(leaving?{leaving}:{})})
  })
}
let cues:Uint8Array[]=[],cueStart=0

const names:Record<Phase,string>={idle:'看屏通话',permission:'等待麦克风',connecting:'连接中',attaching:'建立会话',setting:'配置通话',media:'准备音视频',active:'已接通',closing:'正在挂断'}
const lines=el('lines')
const labels=new Map<string,HTMLElement>()
// The horizon follows whoever is talking: up with MOSS, down with you.
const orb=el('miniOrb')
function breathe(){
  const live=phase==='active',talking=live&&!!player?.playing
  const mine=Math.min(1,lastLevel*4),theirs=Math.min(1,(player?.level??0)*3)
  orb.dataset.mood=live?muted&&!talking?'muted':'live':phase==='idle'?'':'wait'
  orb.style.setProperty('--h',Math.round(live?talking?46+theirs*34:46-mine*30:46)+'%')
  orb.style.setProperty('--tilt',Math.round(live?172+(theirs-mine)*22:172)+'deg')
  orb.style.setProperty('--ring',(live?Math.round((talking?theirs:mine)*9):0)+'px')
  lastLevel=0
}
function clock(){
  if(phase==='active'){
    const age=Math.max(0,Math.floor((Date.now()-started)/1000))
    set('clock',stamp(age)+' / '+stamp(minutes*60))
    set('phase',muted?'已静音':player?.playing?'MOSS 回答中':who?'正在听你说':'通话中')
  }
  breathe()
  btn('begin').disabled=!hasSource()||!ready||opening||phase!=='idle'||recordingBusy()
}
// Picking a source hands the orb from the stage to the dock.
function stage(){
  const filled=hasSource()
  const apply=()=>{el('welcome').hidden=filled;document.body.toggleAttribute('data-source',filled)}
  if(el('welcome').hidden===filled)return
  if(phase==='idle'&&!settings().calm&&document.visibilityState==='visible'&&!matchMedia('(prefers-reduced-motion:reduce)').matches){
    const t=document.startViewTransition(apply)
    for(const p of [t.ready,t.finished])void p.catch(()=>{})
  }else apply()
}
function refresh(){
  const live=phase==='active',idle=phase==='idle'
  document.body.dataset.state=phase
  el('options').hidden=btn('begin').hidden=!idle
  el('during').hidden=idle
  for(const key of ['mute','pause','cut'])btn(key).disabled=!live
  btn('hang').disabled=phase==='closing'
  btn('hang').querySelector('span')!.textContent=live?'挂断':'取消'
  btn('mute').querySelector('span')!.textContent=muted?'开麦':'静音'
  btn('mute').setAttribute('aria-pressed',String(muted))
  btn('recordToggle').hidden=!live
  stage()
  for(const key of ['screen','one','callPick','stopShare'])btn(key).disabled=opening||(!live&&!idle)
  lock()
  set('action',paused?'继续通话':'开始通话')
  set('stopShare',live?'停止共享':'关闭预览')
  set('phase',idle&&paused?'已暂停':names[phase])
  el('empty').querySelector('strong')!.textContent=live?'已接通':'等待通话'
  el('empty').querySelector('p')!.textContent=live?'直接开口，对话会显示在这里':'接通后可以这样说'
  state('micState','麦克风',live&&!muted)
  state('cloudState','云端',live)
  el('videoState').classList.toggle('on',hasSource())
  el('videoState').querySelector('b')!.textContent=!hasSource()?'画面 关':isSharing()?'共享 开':'本机预览'
  if(!hasSource()){set('shareState',opening?'正在载入':'未选择');el('shareState').className=''}
  const connect=!ready&&idle&&!previewOnly
  el('connectRow').hidden=btn('previewOnly').hidden=!connect
  el('pickRow').hidden=connect
  set('headline',live?'共享已停止':connect?'先连上 MOSS-Live':'想让 MOSS 看哪里？')
  set('hint',live?'选好新画面后立即共享，通话不会断':connect?'填一次 API Key，之后打开就能聊':'先在本机预览，接通后才会共享')
  clock()
}
function intro(){
  if(!ready)msg(hasSource()?'当前只在本机预览。填写 API Key 后就能开始通话。':'')
  else if(!hasSource())msg('录像和文字只保存在这台电脑。')
  else msg((isDisplay()?'整屏包含通知，建议接通后最小化助手。':'')+'点「开始通话」会开麦，并把画面发给 MOSS-Live，可能计费。')
}
function disconnectSource(){
  stopWatching()
  scanVersion++
  ++sourceTicket
  opening=false
  if(device){
    device.getTracks().forEach(t=>t.stop())
    device=undefined
  }
  unlinkSource()
  window.vision.stop()
  sharing=false
  refresh()
}
function endSharing(){
  disconnectSource()
  if(phase==='active')msg('已停止共享，语音仍接通。')
  else intro()
}
btn('stopShare').onclick=endSharing
let kind:'window'|'screen'='window'
async function choose(next:typeof kind){
  if(hasSource())endSharing()
  const ticket=++sourceTicket
  kind=next
  const screen=kind==='screen'
  set('sourceTitle',phase==='active'?'选择后立即共享':'选择本机预览画面')
  set('sourceHint',(screen?'整个屏幕会包含通知及所有可见窗口。':'只采集所选窗口，请保持窗口可见。')+(phase==='active'&&recordingBusy()?'新画面将继续录入本次录像。':''))
  btn('pickScreen').setAttribute('aria-pressed',String(screen))
  btn('pickWindow').setAttribute('aria-pressed',String(!screen))
  set('sources','正在查找…')
  if(!picker.open)picker.showModal()
  const items=await window.vision.sources(kind).catch(()=>[])
  if(ticket!==sourceTicket||!picker.open)return
  set('sources',items.length?'':'未找到可用画面，请切换来源或刷新。')
  for(const item of items){
    const b=document.createElement('button'),title=document.createElement('span'),action=document.createElement('small')
    title.textContent=item.name
    action.textContent=phase==='active'?'共享':'预览'
    b.append(title,action)
    b.onclick=()=>void select(item.token,screen)
    el('sources').append(b)
  }
}
for(const k of ['screen','pickScreen'])btn(k).onclick=()=>void choose('screen')
for(const k of ['one','pickWindow'])btn(k).onclick=()=>void choose('window')
btn('refresh').onclick=()=>void choose(kind)
btn('callPick').onclick=()=>void choose(kind)
btn('callPick').title='先停止当前共享，再选择新画面。通话和录音继续。'
async function select(token:string,screen:boolean){
  picker.close()
  const ticket=++sourceTicket
  opening=true;refresh()
  let source:MediaStream|undefined
  try{
    if(!await window.vision.select(token,false)||ticket!==sourceTicket)throw Error()
    source=await navigator.mediaDevices.getDisplayMedia({audio:false,video:{frameRate:{ideal:30,max:30},width:{ideal:1920,max:3840},height:{ideal:1080,max:2160}}})
    if(ticket!==sourceTicket)throw Error()
    device=source
    const track=source.getVideoTracks()[0]
    track.onended=()=>{if(device===source){endSharing();msg('画面来源已关闭，请重新选择。',true)}}
    const video=document.createElement('video')
    video.muted=true
    video.srcObject=source
    await Promise.race([video.play(),new Promise((_,reject)=>setTimeout(reject,5500))])
    if(ticket!==sourceTicket||!video.videoWidth)throw Error()
    window.diag.event('收到视频轨',video.videoWidth,video.videoHeight)
    set('sourceInfo',(screen?'整个屏幕':'单个窗口')+' · '+video.videoWidth+' × '+video.videoHeight)
    linkSource(video,undefined,endSharing,false,screen)
    opening=false
    refresh()
    if(phase==='active'){
      if(!await send({type:'share',id,screen:'ask'}))throw Error()
      if(ticket===sourceTicket&&phase==='active')transmit()
    }else intro()
  }catch{
    source?.getTracks().forEach(t=>t.stop())
    if(ticket===sourceTicket){disconnectSource();msg('无法打开画面。请确认窗口可见，或改用整个屏幕。',true)}
  }
}
function transmit(){
  if(!config){msg('视频协商失败，当前只有语音。请挂断后重新连接。',true);return}
  beginVideo(id,config,()=>false,origin)
  msg('正在发送画面…')
}
function release(){
  stopWatching()
  ++attempt
  window.dispatchEvent(new Event('call-ended'))
  releaseVideo()
  sharing=false;config=undefined
  attachMic()
  stream?.getTracks().forEach(t=>t.stop())
  stream=undefined
  work?.port.close()
  work?.disconnect()
  player?.dispose()
  void input?.close().catch(()=>{})
  void output?.close().catch(()=>{})
  work=player=input=output=volume=undefined
  who=muted=false
}
function hang(pause=false,failed=false){
  if(phase==='idle'||phase==='closing')return
  paused=pause
  window.diag.event(pause?'暂停对话':failed?'音频设备错误':'手动挂断')
  release()
  phase=id?'closing':'idle'
  if(id)void send({type:failed?'failed':'end',id})
  if(!pause)disconnectSource()
  refresh()
}
async function begin(){
  if(!ready||!hasSource()||phase!=='idle'||opening||recordingBusy())return
  minutes=Number(field('limit').value) as Limit
  const chosen=settings()
  const token=++attempt
  phase='permission';paused=connected=false;deviceFailure=deviceNote=''
  el('saveStatus').hidden=true
  set('clock','00:00')
  refresh()
  msg('正在申请麦克风权限…')
  window.diag.event('通话确认',minutes)
  let acquired=0
  try{
    if(!await window.desk.notes(chosen.keepText)||attempt!==token)throw Error()
    acquired=await send({type:'prepare',consent:true,minutes,screen:'ask',remember:chosen.remember})
    if(!acquired||attempt!==token)throw Error()
    id=acquired
    const mic=await navigator.mediaDevices.getUserMedia(await micConstraints(chosen))
    if(token!==attempt){mic.getTracks().forEach(t=>t.stop());return}
    stream=mic
    const track=mic.getAudioTracks()[0]
    track.enabled=false
    track.onended=()=>{if(token===attempt)hang(false,true)}
    const a=input=new AudioContext({sampleRate:16000,latencyHint:'interactive'})
    const b=output=new AudioContext({sampleRate:48000,latencyHint:'interactive'})
    await Promise.all([a.resume(),b.resume(),a.audioWorklet.addModule(new URL('./microphone.js',import.meta.url))])
    if(token!==attempt)return
    if(a.sampleRate!==16000||b.sampleRate!==48000||track.readyState!=='live')throw Error()
    if(!await routeOutput(b,chosen.speaker))deviceNote='没找到所选扬声器，本次用系统默认设备。'
    if(token!==attempt)return
    volume=b.createGain()
    volume.gain.value=loudness(settings().volume)
    volume.connect(b.destination)
    player=new Playback(b,chunk=>{
      if(chunk)void send({type:'played',id:acquired,chunk})
      else window.diag.event('快报播放结束',Date.now()-cueStart)
    },30,0,tapPlayback,volume)
    work=new AudioWorkletNode(a,'mono-input',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:1,channelCountMode:'explicit'})
    work.onprocessorerror=()=>{if(token===attempt)hang(false,true)}
    work.port.onmessage=(e:MessageEvent<Uint8Array>)=>{
      if(token!==attempt||phase!=='active'||muted)return
      const pcm=new Int16Array(e.data.buffer,e.data.byteOffset,e.data.byteLength/2)
      for(let i=0;i<pcm.length;i+=4)lastLevel=Math.max(lastLevel,Math.abs(pcm[i])/32768)
      void send({type:'mic',id:acquired,pcm:e.data})
    }
    a.createMediaStreamSource(mic).connect(work)
    work.connect(a.destination)
    if(!await send({type:'connect',id}))throw Error()
  }catch(e){
    if(attempt!==token){if(acquired)void send({type:'cancel',id:acquired});return}
    const denied=e instanceof DOMException&&e.name==='NotAllowedError'
    window.diag.event(denied?'麦克风拒绝':'音频设备错误')
    deviceFailure=denied?'麦克风权限被拒绝，请检查 Windows 隐私设置。':'无法开始通话，请检查麦克风、扬声器与连接配置。'
    if(acquired)void send({type:'cancel',id:acquired})
    release();phase='idle';id=0;refresh()
    msg(deviceFailure,true)
  }
}
function caption(turn:string,me:boolean,text:string){
  const key=(me?'u':'m')+turn
  let row=labels.get(key)
  if(!text){row?.remove();labels.delete(key);return}
  const follow=lines.scrollTop+lines.clientHeight>=lines.scrollHeight-42
  if(!row){
    row=document.createElement('article')
    row.classList.toggle('me',me)
    const speaker=document.createElement('b'),at=document.createElement('time')
    speaker.textContent=me?'我':'MOSS-Live'
    at.textContent=new Date().toTimeString().slice(0,8)
    speaker.append(at);row.append(speaker,document.createElement('span'))
    labels.set(key,row);lines.append(row)
  }
  row.lastElementChild!.textContent=text
  if(follow)lines.scrollTop=lines.scrollHeight
}
window.voice.subscribe(e=>{
  if(e.type==='state'&&e.phase==='permission'&&phase==='permission'&&!id)id=e.id
  if(!id||e.id!==id)return
  switch(e.type){
    case 'state':
      phase=e.phase
      if(phase==='active'){
        if(!stream||!hasSource())return hang()
        connected=true
        labels.clear();lines.replaceChildren()
        started=e.started;origin=performance.now()
        stream.getAudioTracks()[0].enabled=true
        attachMic(stream)
        el('saveStatus').hidden=true
        if(settings().capture)recordCall()
        transmit()
      }else if(phase==='idle'||phase==='closing'){
        release()
        if(picker.open)picker.close()
        if(!paused&&connected)disconnectSource()
        if(phase==='idle'){
          id=0
          set('lookup',packAvailable()?'海克斯 · 出装 · 术语':'海克斯 · 装备 · 术语')
        }
        const retry=!connected&&hasSource()
        msg(paused?'已暂停，保留本机预览。继续时将开启新一段通话。':(deviceFailure||e.message||'通话已结束。')+(retry?' 当前仅本机预览。':''),retry||/失败|错误|超时|受限|拒绝|无法|不可用/.test(e.message))
      }else msg(names[phase]+'…')
      refresh()
      break
    case 'features':config=e.video;set('lookup',e.tools?'海斗资料 · 可语音查询':'本地资料 · 关键词匹配');break
    case 'shared':
      shared(e.frames)
      if(e.frames&&!sharing){
        sharing=true
        msg(deviceNote||(isDisplay()?'正在共享整个屏幕，可以把这个窗口最小化。':'MOSS 看得到了，直接说话就行。'),!!deviceNote)
        void startWatching()
      }
      refresh()
      break
    case 'speech':who=e.active;break
    case 'quick':{
      const audio=cues[e.slot+(e.count===4?3:0)]
      cueStart=Date.now()
      if(!audio||!player||player.playing||!isSharing()||phase!=='active'||cueStart-e.requested>900)break
      player.add(0,0,audio)
      window.diag.event('快报入队',e.slot+1,Math.max(0,cueStart-e.requested),e.asked?Math.max(0,cueStart-e.asked):0)
      break
    }
    case 'defaultVoice':deviceNote='所选音色现在用不了，本次改用默认音色。';msg(deviceNote,true);break
    case 'scan':void checkOffer(false,e.ticket);break
    case 'offer':set('lookup','已核对 '+e.ids.length+' 张 · '+e.ms+' ms');break
    case 'caption':
      caption(e.turn,e.who==='me',e.text)
      break
    case 'audio':
      if(phase==='active')try{player?.add(e.run,e.chunk,e.pcm)}catch{hang(false,true)}
      break
    case 'stop':if(phase==='active')void send({type:'stopped',id,run:e.run,partial:player?.stop(e.run)??0});break
    case 'knowledge':
      if(e.kind==='lookup'||e.kind==='missing'||e.kind==='confirmed')set('lookup',e.kind==='missing'?'资料未命中':e.kind==='lookup'?'已查本地资料':'MOSS 已收到查询结果')
      break
  }
})
btn('begin').onclick=()=>void begin()
btn('hang').onclick=()=>hang()
btn('pause').onclick=()=>hang(true)
btn('cut').onclick=()=>{player?.stop(0);window.diag.event('打断回答');void send({type:'cut',id})}
btn('mute').onclick=()=>{
  if(!stream||phase!=='active')return
  muted=!muted
  stream.getAudioTracks()[0].enabled=!muted
  window.diag.event(muted?'麦克风静音':'麦克风恢复')
  void send({type:'mute',id,muted});refresh()
}
window.vision.onPrivacyStop(()=>{paused=false;disconnectSource();if(phase!=='idle')hang()})
window.addEventListener('pagehide',()=>{release();disconnectSource()})
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.repeat&&phase==='active'&&!document.querySelector('dialog[open]'))btn('cut').click()})
for(const close of document.querySelectorAll<HTMLButtonElement>('[data-close]'))close.onclick=()=>close.closest('dialog')!.close()
btn('files').onclick=async()=>{if(!await window.desk.folder())msg('打不开保存位置，请在设置里检查文件夹。',true)}
window.desk.saved((ok,done)=>{
  set('noteState',ok?done?'文字已保存':'正在保存':'文字保存失败')
  el('noteState').className=ok?'ok':'warn'
})
btn('settings').onclick=()=>openPrefs()
btn('access').onclick=btn('connect').onclick=()=>openPrefs('connect')
btn('previewOnly').onclick=()=>{previewOnly=true;refresh();void choose('window')}
btn('forget').onclick=async()=>{if(await send({type:'forget'})){set('forget','已清空');setTimeout(()=>set('forget','清空'),1800)}}
onPrefs((view,before)=>{
  const now=view.settings
  ready=view.account.ready
  set('accessText',ready?'MOSS-Live 已就绪':'未连接')
  el('access').classList.toggle('ready',ready)
  setQuality(now.quality)
  if(volume)volume.gain.value=loudness(now.volume)
  if(before.remember&&!now.remember)void send({type:'forget'})
  if(before.autoOffer!==now.autoOffer){
    if(now.autoOffer)void startWatching()
    else{stopWatching();set('lookup',packAvailable()?'海克斯 · 出装 · 术语':'海克斯 · 装备 · 术语')}
  }
  if(phase==='idle'){
    set('noteState',now.keepText?'':'不保存文字');el('noteState').className=''
    if(!paused)intro()
  }
  void window.diag.info().then(logInfo)
  refresh()
})
btn('mark').onclick=()=>window.diag.mark()
btn('openLog').onclick=()=>window.diag.reveal()
const logInfo=(d:Awaited<ReturnType<typeof window.diag.info>>)=>{
  set('logInfo',d.ok?d.name+'\n本次标记 '+d.count+' 次'+(d.marker?' · '+shortcutText('keyMark'):''):'日志写不进去，检查一下剩余空间。')
  btn('mark').disabled=!d.ok
}
window.diag.onUpdate(logInfo)
window.diag.onToggle(()=>{if(phase==='active')hang(true)})
void window.diag.info().then(logInfo)
window.addEventListener('error',()=>window.diag.event('界面错误'))
window.addEventListener('unhandledrejection',()=>window.diag.event('异步异常'))
let cards:Awaited<ReturnType<typeof window.desk.library>>=[]
function search(){
  const query=field('search').value.trim().toLowerCase()
  const score=(c:typeof cards[number])=>{
    const names=[c.name.split(' · ')[0],...(c.keys??[])].map(x=>x.toLowerCase())
    return names.includes(query)?3:names.some(n=>n.includes(query))?2:(c.name+c.effect).toLowerCase().includes(query)?1:0
  }
  const data=query?cards.filter(c=>score(c)).sort((a,b)=>score(b)-score(a)):packAvailable()?cards.filter(c=>!c.keys):cards.filter(c=>c.name.endsWith(' · 强化'))
  set('matches',data.length?'':'没有匹配的资料，试试英雄全名或关键词。')
  for(const card of data){
    const row=document.createElement('article'),name=document.createElement('strong'),effect=document.createElement('p')
    name.textContent=card.name;effect.textContent=card.effect
    row.append(name,effect);el('matches').append(row)
  }
  el('matches').scrollTop=0
}
field('search').oninput=search
btn('bookBtn').onclick=async()=>{
  if(!cards.length)cards=await window.desk.library()
  set('veyraInfo',!packAvailable()?'内置 26.24 历史资料 · 234 张强化、173 位英雄、201 件装备、423 条搭配。选取率只表示热度。':cards.some(c=>c.effect.includes('Veyra · '))?'Veyra（lolveyra.cn）个人学习缓存已加载。共同持有样本仅供参考。':'未加载 Veyra 数据，使用本地授权资料。')
  field('search').value='';search();modal('library').showModal();field('search').focus()
}
void loadPrefs().then(()=>{
  ready=account().ready
  refresh()
  if(packAvailable()){
    set('lookup','海克斯 · 出装 · 术语')
    void window.desk.cues().then(buffers=>{cues=buffers}).catch(()=>{})
  }
  document.body.dataset.ready='true'
})
setInterval(clock,120)
