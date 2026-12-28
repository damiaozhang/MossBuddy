import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge, View } from '../shared.js'
import type { VoiceBridge, VoiceEvent } from '../voice.js'
import type { VisionBridge, ExplainBridge, FilmBridge } from '../shared.js'
import type {DiagnosticsBridge} from '../diagnostics.js'
import type {PrefsBridge} from '../settings.js'

const diag:DiagnosticsBridge={
  info:()=>ipcRenderer.invoke('diag:info'),
  mark:()=>ipcRenderer.send('diag:mark'),
  reveal:()=>ipcRenderer.send('diag:reveal'),
  event:(kind,...values)=>ipcRenderer.send('diag:event',kind,values),
  onUpdate:fn=>{ipcRenderer.on('diag:update',(_e,info)=>fn(info))},
  onToggle:fn=>{ipcRenderer.on('diag:toggle',()=>fn())}
}
contextBridge.exposeInMainWorld('diag',diag)
const prefs:PrefsBridge={
  read:()=>ipcRenderer.invoke('prefs:read'),
  write:patch=>ipcRenderer.invoke('prefs:write',patch),
  reset:()=>ipcRenderer.invoke('prefs:reset'),
  folder:action=>ipcRenderer.invoke('prefs:folder',action),
  saveKey:value=>ipcRenderer.invoke('key:save',value),
  checkKey:()=>ipcRenderer.invoke('key:check'),
  forgetKey:()=>ipcRenderer.invoke('key:forget'),
  voices:()=>ipcRenderer.invoke('voices:list'),
  preview:id=>ipcRenderer.invoke('voices:preview',id),
  open:link=>ipcRenderer.invoke('link:open',link),
  armMic:()=>ipcRenderer.invoke('mic:arm')
}
contextBridge.exposeInMainWorld('settingsApi',prefs)
contextBridge.exposeInMainWorld('desk',{
  folder:()=>ipcRenderer.invoke('desk:folder'),
  library:()=>ipcRenderer.invoke('desk:library'),
  heroes:()=>ipcRenderer.invoke('desk:heroes'),
  cues:()=>ipcRenderer.invoke('desk:quick'),
  pick:(fn:()=>void)=>ipcRenderer.on('desk:pick',()=>fn()),
  notes:(keep:boolean)=>ipcRenderer.invoke('desk:notes',keep),
  saved:(fn:(ok:boolean,done:boolean)=>void)=>ipcRenderer.on('desk:saved',(_e,ok,done)=>fn(ok,done))
})

const film:FilmBridge={
  auto:process.argv.includes('--open-replay'),
  open:()=>ipcRenderer.invoke('film:open'),
  begin:id=>ipcRenderer.send('film:begin',id),
  save:(id,notes)=>ipcRenderer.invoke('film:save',id,notes),
  stop:()=>ipcRenderer.send('film:stop'),
  listen:fn=>{ipcRenderer.on('film:event',(_e,id,evt)=>fn(id,evt))}
}
contextBridge.exposeInMainWorld('film',film)

contextBridge.exposeInMainWorld('recording',{
  start:()=>ipcRenderer.invoke('record:start'),
  append:(id:string,chunk:Uint8Array)=>ipcRenderer.invoke('record:append',id,chunk),
  finish:(id:string)=>ipcRenderer.invoke('record:finish',id),
  save:(text:string)=>ipcRenderer.invoke('record:save',text),
  reveal:()=>ipcRenderer.send('record:reveal'),
  onClose:(fn:()=>void)=>ipcRenderer.on('record:close',()=>fn())
})
const vision:VisionBridge={
  chooseGame:process.argv.includes('--choose-game'),
  onPrivacyStop:fn=>{ipcRenderer.on('vision:privacy',()=>fn())},
  sources:(kind='window')=>ipcRenderer.invoke('vision:sources',kind),
  select:(token,replay)=>ipcRenderer.invoke('vision:select',token,replay),
  cues:()=>ipcRenderer.invoke('vision:cues'),
  image:()=>ipcRenderer.invoke('vision:image'),
  scan:(w,h,pixels,columns)=>ipcRenderer.invoke('vision:scan',w,h,pixels,columns),
  stop:keepWindow=>ipcRenderer.send('vision:stop',keepWindow)
}
contextBridge.exposeInMainWorld('vision',vision)
const explain:ExplainBridge={
  authorizeWindow:(limit,consent)=>ipcRenderer.invoke('review:window',limit,consent),
  guide:pick=>ipcRenderer.invoke('review:guide',pick),
  authorize:limit=>ipcRenderer.invoke('review:authorize',limit),
  explain:pick=>ipcRenderer.invoke('review:explain',pick),
  speak:(pick,mode,consent,brief)=>ipcRenderer.invoke('review:speak',pick,mode,consent,brief),
  stop:(reset,revoke)=>ipcRenderer.send('review:stop',reset,revoke),
  listen:callback=>{ipcRenderer.on('review:message',(_e,message:string,id:number)=>callback(message,id))}
}
contextBridge.exposeInMainWorld('reviewVoice',explain)

const bridge: Bridge = {
  send: action => ipcRenderer.invoke('practice:action', action),
  subscribe: listener => {
    ipcRenderer.on('practice:view', (_event, view: View) => listener(view))
  }
}
contextBridge.exposeInMainWorld('practice', bridge)

const voice:VoiceBridge = {
  available:()=>ipcRenderer.invoke('voice:available'),
  diagnose:()=>ipcRenderer.invoke('voice:diagnose'),
  pin:on=>ipcRenderer.invoke('window:pin',on),
  command:cmd=>ipcRenderer.invoke('voice:command',cmd),
  subscribe:listener=>{
    const receive=(_e:Electron.IpcRendererEvent,event:VoiceEvent)=>listener(event)
    ipcRenderer.on('voice:event',receive)
    return ()=>{ipcRenderer.removeListener('voice:event',receive)}
  }
}
contextBridge.exposeInMainWorld('voice',voice)
