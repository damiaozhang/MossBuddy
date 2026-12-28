import {defaults,gigabytesPerHour,qualities,shortcutNames,validShortcut,
  type KeyResult,type LinkName,type PrefsBridge,type PrefsView,type Quality,type Settings,type ShortcutName,type VoiceChoice} from '../settings.js'
import {devices,loudness,micConstraints,routeOutput} from './devices.js'

declare global {interface Window {settingsApi:PrefsBridge}}
const el=(id:string)=>document.getElementById(id)!
const btn=(id:string)=>el(id) as HTMLButtonElement
const field=(id:string)=>el(id) as HTMLInputElement
const all=<T extends HTMLElement>(q:string,root:ParentNode=document)=>[...root.querySelectorAll<T>(q)]
const panel=el('prefs') as HTMLDialogElement
const text=(id:string,s:string)=>{el(id).textContent=s}

let view:PrefsView={settings:{...defaults},account:{ready:false,source:'none',checked:false},folder:'',version:'',
  shortcuts:{keyPause:false,keyMark:false,keyPick:false}}
export const settings=()=>view.settings
export const packAvailable=()=>view.hasPack===true
export const account=()=>view.account
type Listener=(view:PrefsView,before:Settings)=>void
const listeners=new Set<Listener>()
export const onPrefs=(fn:Listener)=>{listeners.add(fn)}
const inCall=()=>document.body.dataset.state!=='idle'

// Every control that names a setting is filled from, and saved to, one place.
type Bound=HTMLElement&{dataset:{bind:keyof Settings}}
const bound=all<Bound>('[data-bind]')
function show(node:Bound,value:Settings[keyof Settings]){
  if(node instanceof HTMLInputElement&&node.type==='checkbox')node.checked=value===true
  else if(node instanceof HTMLInputElement||node instanceof HTMLSelectElement||node instanceof HTMLTextAreaElement){
    if(document.activeElement!==node||node.value==='')node.value=String(value)
  }else for(const radio of all<HTMLInputElement>('input[type=radio]',node))radio.checked=radio.value===String(value)
}
const parse=(key:keyof Settings,raw:string)=>typeof defaults[key]==='number'?Number(raw):raw
for(const node of bound){
  const key=node.dataset.bind
  node.addEventListener('change',e=>{
    const t=e.target as HTMLInputElement
    void save({[key]:t.type==='checkbox'?t.checked:parse(key,t.value)})
  })
}
function accept(next:PrefsView|null){
  if(!next)return
  const before=view.settings
  view=next
  render()
  for(const fn of listeners)fn(view,before)
}
export async function save(patch:Partial<Settings>){
  accept(await window.settingsApi.write(patch).catch(()=>null))
}

const shortcutLabel=(s:string)=>s.replace('Control','Ctrl').split('+').join(' + ')
export const shortcutText=(name:ShortcutName)=>shortcutLabel(view.settings[name])
const places:Record<string,string>={vault:'保存在这台电脑的 Windows 凭据管理器',environment:'来自环境变量 MOSS_API_KEY',session:'仅本次运行有效，关闭后需要重新填写',none:''}
let replacing=false
function render(){
  const s=view.settings,root=document.documentElement
  for(const node of bound)show(node,s[node.dataset.bind])
  root.dataset.glow=s.glow
  root.dataset.captions=s.captions
  document.body.classList.toggle('calm',s.calm)
  const slider=document.querySelector<HTMLInputElement>('[data-bind=volume]')!
  slider.style.setProperty('--fill',s.volume/1.5+'%')
  text('volumeOut',s.volume+'%')
  text('version',view.version)
  text('folderPath',view.folder)
  btn('folderReset').hidden=!s.folder
  text('voiceNow',s.voice?s.voiceName||'已选音色':'平台默认音色')
  for(const node of all('[data-size]')){
    const q=node.dataset.size as Quality
    node.textContent=qualities[q].height+'p · 每小时约 '+gigabytesPerHour(q).toFixed(1)+' GB'
  }
  for(const node of all<HTMLButtonElement>('[data-key]'))if(!('listening' in node.dataset))node.textContent=shortcutLabel(s[node.dataset.key as ShortcutName])
  for(const node of all('[data-taken]'))node.hidden=view.shortcuts[node.dataset.taken as ShortcutName]
  const {ready,source,checked}=view.account
  panel.toggleAttribute('data-ready',ready)
  el('keySaved').hidden=!ready
  el('keySaved').dataset.tone=checked?'good':'plain'
  el('keyForm').hidden=ready&&!replacing
  el('keyHelp').hidden=ready&&!replacing
  btn('keyCancel').hidden=!ready
  text('connection',checked?'已连接 MOSS-Live':'API Key 已就绪')
  text('keySource',places[source])
  lock()
}
// Devices, identity and storage are fixed once a call starts.
const fixed=['minutes','folder','model','quality','remember']
export function lock(){
  const busy=inCall()
  el('lockNote').hidden=!busy
  for(const node of bound)if(fixed.includes(node.dataset.bind)&&panel.contains(node)){
    for(const input of node.matches('input,select')?[node as HTMLElement as HTMLInputElement]:all<HTMLInputElement>('input',node))input.disabled=busy
  }
  for(const id of ['keyCheck','keyChange','keyForget','keySave','folderPick','folderReset','resetAll','micTest','speakerTest','forget'])btn(id).disabled=busy||working&&id.startsWith('key')
  field('keyInput').disabled=busy||working
  field('autoOffer').disabled=busy||!packAvailable()
  text('reviewHint',packAvailable()?'仅限已结束的录像或自制题卡，重启后关闭。':'仅提供术语。加载有权使用的本地资料包后，才可复盘牌面。')
  const pick=document.querySelector<HTMLButtonElement>('[data-key=keyPick]')!
  pick.disabled=!view.settings.autoOffer
  if(pick.disabled)panel.querySelector<HTMLElement>('[data-taken=keyPick]')!.hidden=true
  btn('keyEye').disabled=busy||working
  if(busy){stopMic();reveal(false)}
}

// Navigation
const tabs=all<HTMLButtonElement>('[data-tab]')
function select(name:string){
  if(name!=='connect'){reveal(false);field('keyInput').value=''}
  for(const tab of tabs){
    const on=tab.dataset.tab===name
    tab.setAttribute('aria-selected',String(on))
    tab.tabIndex=on?0:-1
    el('pane-'+tab.dataset.tab).hidden=!on
    if(on)tab.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  document.querySelector('.panes')!.scrollTop=0
  if(name==='sound')void fillDevices()
  else stopMic()
  if(name!=='buddy')stopSample()
}
for(const [i,tab] of tabs.entries()){
  tab.onclick=()=>select(tab.dataset.tab!)
  tab.onkeydown=e=>{
    const step=['ArrowDown','ArrowRight'].includes(e.key)?1:['ArrowUp','ArrowLeft'].includes(e.key)?-1:0
    if(!step)return
    e.preventDefault()
    const next=tabs[(i+step+tabs.length)%tabs.length]
    next.focus();select(next.dataset.tab!)
  }
}
let last='connect'
export function openPrefs(name=last){
  select(name)
  lock()
  if(!panel.open)panel.showModal()
  if(name==='connect'&&!view.account.ready)field('keyInput').focus()
  else tabs.find(t=>t.dataset.tab===name)!.focus()
}
panel.addEventListener('close',()=>{
  last=tabs.find(t=>t.getAttribute('aria-selected')==='true')?.dataset.tab??'connect'
  stopMic();stopSample();stopListening()
  field('keyInput').value='';reveal(false)
  if(replacing){replacing=false;render()}
})
// A press that begins inside, such as a text selection, must not close the panel.
let outside=false
panel.addEventListener('pointerdown',e=>{outside=e.target===panel})
panel.addEventListener('click',e=>{if(outside&&e.target===panel)panel.close()})
for(const node of all<HTMLButtonElement>('[data-link]'))node.onclick=()=>void window.settingsApi.open(node.dataset.link as LinkName)

// Destructive buttons ask once, in place.
function confirmThen(id:string,question:string,run:()=>void){
  const b=btn(id),label=b.textContent!
  let timer:number|undefined
  const disarm=()=>{clearTimeout(timer);delete b.dataset.armed;b.textContent=label}
  b.onclick=()=>{
    if('armed' in b.dataset){disarm();run();return}
    b.dataset.armed='';b.textContent=question
    timer=window.setTimeout(disarm,4000)
  }
  b.onblur=disarm
}

// API key
let working=false
const result=(tone:KeyResult['tone']|'',message:string)=>{text('keyResult',message);el('keyResult').dataset.tone=tone}
let hideKey:number|undefined
function reveal(on:boolean){
  clearTimeout(hideKey)
  if(on)hideKey=window.setTimeout(()=>reveal(false),8000)
  field('keyInput').type=on?'text':'password'
  btn('keyEye').setAttribute('aria-pressed',String(on))
  btn('keyEye').setAttribute('aria-label',on?'隐藏 Key':'显示 Key')
}
window.addEventListener('blur',()=>reveal(false))
btn('keyEye').onclick=()=>reveal(field('keyInput').type==='password')
async function keyWork(waiting:string,task:()=>Promise<KeyResult>){
  if(working)return
  reveal(false);working=true;lock();result('',waiting)
  const r=await task().catch(():KeyResult=>({ok:false,tone:'bad',message:'操作没有完成，请重试。',account:view.account}))
  working=false
  field('keyInput').value=''
  if(r.ok)replacing=false
  accept({...view,account:r.account})
  result(r.tone,r.message)
  return r
}
;(el('keyForm') as HTMLFormElement).onsubmit=e=>{
  e.preventDefault()
  const value=field('keyInput').value
  if(!value.trim()){result('bad','先把 API Key 粘贴到上面。');field('keyInput').focus();return}
  void keyWork('正在向 MOSS 平台验证…',()=>window.settingsApi.saveKey(value)).then(r=>{if(!r?.ok)field('keyInput').focus()})
}
field('keyInput').oninput=()=>result('','')
btn('keyCheck').onclick=()=>void keyWork('正在向 MOSS 平台验证…',()=>window.settingsApi.checkKey())
btn('keyChange').onclick=()=>{replacing=true;result('','');render();field('keyInput').focus()}
btn('keyCancel').onclick=()=>{reveal(false);replacing=false;field('keyInput').value='';result('','');render()}
confirmThen('keyForget','确认移除',()=>void keyWork('正在移除…',()=>window.settingsApi.forgetKey()))

// Voices
let voices:VoiceChoice[]=[],loadedFor=false,sample:{ctx:AudioContext;button:HTMLButtonElement}|undefined,sampleTurn=0
function stopSample(){
  ++sampleTurn
  if(!sample)return
  sample.button.textContent='试听'
  void sample.ctx.close().catch(()=>{})
  sample=undefined
}
async function hear(id:string,button:HTMLButtonElement){
  const again=sample?.button===button
  stopSample()
  if(again)return
  const turn=sampleTurn
  button.textContent='载入中'
  const ctx=new AudioContext()
  sample={ctx,button}
  try{
    const bytes=await window.settingsApi.preview(id)
    if(turn!==sampleTurn)return
    if(!bytes)throw Error()
    const source=ctx.createBufferSource()
    source.buffer=await ctx.decodeAudioData(new Uint8Array(bytes).buffer)
    await routeOutput(ctx,view.settings.speaker)
    if(turn!==sampleTurn)return
    source.connect(ctx.destination)
    source.onended=()=>{if(turn===sampleTurn)stopSample()}
    source.start()
    button.textContent='停止'
  }catch{if(turn===sampleTurn){stopSample();text('voiceState','这个音色暂时不能试听。')}}
}
function listVoices(){
  const q=field('voiceSearch').value.trim().toLowerCase()
  const rows:VoiceChoice[]=[{id:'',name:'平台默认音色',detail:'由 MOSS-Live 决定',preview:false},...voices]
    .filter(v=>(v.name+v.detail).toLowerCase().includes(q))
  el('voiceList').replaceChildren(...rows.map(v=>{
    const row=document.createElement('div'),pick=document.createElement('button'),name=document.createElement('span'),detail=document.createElement('small')
    pick.type='button'
    pick.setAttribute('role','option')
    pick.setAttribute('aria-selected',String(v.id===view.settings.voice))
    name.textContent=v.name;detail.textContent=v.detail
    pick.append(name,detail)
    pick.onclick=()=>void save({voice:v.id,voiceName:v.id?v.name:''}).then(listVoices)
    row.append(pick)
    if(v.preview){
      const play=document.createElement('button')
      play.type='button';play.className='hear';play.textContent='试听'
      play.setAttribute('aria-label','试听 '+v.name)
      play.onclick=()=>void hear(v.id,play)
      row.append(play)
    }
    return row
  }))
  if(loadedFor)text('voiceState',rows.length?'':'没有匹配的音色，换个词试试。')
}
field('voiceSearch').oninput=listVoices
btn('voicePick').onclick=async()=>{
  const open=el('voicePanel').hidden
  el('voicePanel').hidden=!open
  btn('voicePick').setAttribute('aria-expanded',String(open))
  text('voicePick',open?'收起':'选择音色')
  if(!open){stopSample();return}
  listVoices()
  if(loadedFor)return
  text('voiceState','正在从 MOSS 平台载入…')
  const r=await window.settingsApi.voices().catch(()=>({ok:false,message:'音色列表加载失败，请重试。',list:[]}))
  loadedFor=r.ok
  voices=r.list
  listVoices()
  text('voiceState',r.message)
}

// Sound
async function fillDevices(){
  for(const [id,kind,key] of [['micSelect','audioinput','mic'],['speakerSelect','audiooutput','speaker']] as const){
    const box=el(id) as HTMLSelectElement,current=view.settings[key]
    const names=[...new Set((await devices(kind)).map(d=>d.label))]
    const options=[new Option('系统默认',''),...names.map(n=>new Option(n,n))]
    if(current&&!names.includes(current))options.push(new Option(current+'（未连接）',current))
    box.replaceChildren(...options)
    box.value=current
    box.onchange=()=>{stopMic();void save({[key]:box.value})}
  }
}
navigator.mediaDevices.addEventListener('devicechange',()=>{if(panel.open&&!el('pane-sound').hidden)void fillDevices()})
const cells=Array.from({length:14},()=>el('micMeter').appendChild(document.createElement('i')))
let endMic:(()=>void)|undefined,micTurn=0
const micHint=el('micHint').textContent!
function stopMic(){
  ++micTurn
  endMic?.()
  endMic=undefined
  for(const cell of cells)cell.classList.remove('lit')
  text('micTest','开始测试')
  btn('micTest').setAttribute('aria-pressed','false')
}
btn('micTest').onclick=async()=>{
  if(endMic){stopMic();text('micHint',micHint);return}
  stopMic()
  const turn=micTurn
  text('micHint','说句话，看看音量条有没有动。')
  try{
    if(!await window.settingsApi.armMic())throw Error()
    const stream=await navigator.mediaDevices.getUserMedia(await micConstraints(view.settings))
    if(turn!==micTurn){stream.getTracks().forEach(t=>t.stop());return}
    const ctx=new AudioContext(),meter=ctx.createAnalyser(),data=new Float32Array(1024)
    ctx.createMediaStreamSource(stream).connect(meter)
    let heard=false
    const started=performance.now()
    const timer=window.setInterval(()=>{
      meter.getFloatTimeDomainData(data)
      const peak=data.reduce((m,x)=>Math.max(m,Math.abs(x)),0)
      heard||=peak>.03
      const lit=Math.round(Math.min(1,Math.sqrt(peak)*1.15)*cells.length)
      cells.forEach((cell,i)=>cell.classList.toggle('lit',i<lit))
      if(performance.now()-started>15000){stopMic();text('micHint',heard?'麦克风工作正常。':'没有听到声音，检查一下设备和系统输入音量。')}
    },60)
    endMic=()=>{clearInterval(timer);stream.getTracks().forEach(t=>t.stop());void ctx.close().catch(()=>{})}
    text('micTest','停止测试')
    btn('micTest').setAttribute('aria-pressed','true')
  }catch{
    if(turn===micTurn){stopMic();text('micHint','打不开麦克风。请在 Windows 设置的「隐私和安全性 → 麦克风」里允许桌面应用。')}
  }
}
btn('speakerTest').onclick=async()=>{
  const [cue]=await window.desk.cues().catch(()=>[])
  if(!cue)return
  const ctx=new AudioContext({sampleRate:48000}),source=ctx.createBufferSource(),volume=ctx.createGain()
  const pcm=new Int16Array(cue.buffer,cue.byteOffset,cue.byteLength>>1),buffer=ctx.createBuffer(1,pcm.length,48000)
  buffer.getChannelData(0).set(Float32Array.from(pcm,x=>x/32768))
  source.buffer=buffer
  volume.gain.value=loudness(view.settings.volume)
  source.connect(volume).connect(ctx.destination)
  await routeOutput(ctx,view.settings.speaker)
  source.onended=()=>void ctx.close()
  source.start()
}
const volume=document.querySelector<HTMLInputElement>('[data-bind=volume]')!
volume.addEventListener('input',()=>{
  volume.style.setProperty('--fill',Number(volume.value)/1.5+'%')
  text('volumeOut',volume.value+'%')
})

// Shortcuts
let listening:HTMLButtonElement|undefined
function stopListening(){
  if(!listening)return
  delete listening.dataset.listening
  listening=undefined
  render()
}
for(const node of all<HTMLButtonElement>('[data-key]')){
  const name=node.dataset.key as ShortcutName
  node.onclick=()=>{
    if(listening===node){stopListening();return}
    stopListening()
    listening=node
    node.dataset.listening='';node.textContent='按下组合键'
    text('keyNote','按 Esc 取消')
  }
  node.onblur=()=>{if(listening===node)stopListening()}
  node.addEventListener('keydown',e=>{
    if(listening!==node)return
    e.preventDefault();e.stopPropagation()
    if(e.key==='Escape'){text('keyNote','');stopListening();return}
    const main=/^Key([A-Z])$/.exec(e.code)?.[1]??/^Digit(\d)$/.exec(e.code)?.[1]??(/^F\d{1,2}$/.test(e.code)?e.code:'')
    const held=[e.ctrlKey&&'Control',e.altKey&&'Alt',e.shiftKey&&'Shift'].filter(Boolean)
    if(!main){node.textContent=held.length?shortcutLabel(held.join('+'))+' + …':'按下组合键';return}
    const next=[...held,main].join('+')
    if(!validShortcut(next)){text('keyNote','需要 Ctrl 或 Alt，加上一个字母、数字或 F1 到 F12。');return}
    if(shortcutNames.some(k=>k!==name&&view.settings[k]===next)){text('keyNote',shortcutLabel(next)+' 已经用在别的操作上了。');return}
    text('keyNote','')
    stopListening()
    void save({[name]:next}).then(()=>text('keyNote',view.shortcuts[name]?'已改为 '+shortcutLabel(next):shortcutLabel(next)+' 被其他程序占用，换一个试试。'))
  })
}

btn('folderPick').onclick=async()=>accept(await window.settingsApi.folder('choose').catch(()=>null))
btn('folderReset').onclick=async()=>accept(await window.settingsApi.folder('reset').catch(()=>null))
confirmThen('resetAll','确认恢复',async()=>accept(await window.settingsApi.reset().catch(()=>null)))
addEventListener('blur',()=>document.body.classList.add('away'))
addEventListener('focus',()=>document.body.classList.remove('away'))
export const loadPrefs=async()=>accept(await window.settingsApi.read())
