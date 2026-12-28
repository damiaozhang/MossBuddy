import type {DiagnosticsBridge,DiagInfo} from '../diagnostics.js'
declare global{interface Window{diag:DiagnosticsBridge}}
const diag=window.diag
const el=(id:string)=>document.getElementById(id)!
const btn=(id:string)=>el(id) as HTMLButtonElement
const logDialog=el('logDialog') as HTMLDialogElement
let started=Date.now(),last=-1,flash:ReturnType<typeof setTimeout>
function duration(ms:number){
  const seconds=Math.max(0,Math.floor(ms/1000))
  return String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')
}
function clock(){el('elapsed').textContent=duration(Date.now()-started)}
function show(info:DiagInfo){
  started=info.started
  clock()
  if(last>=0&&info.count>last){
    clearTimeout(flash)
    el('markTime').classList.add('flash')
    flash=setTimeout(()=>el('markTime').classList.remove('flash'),1400)
  }
  last=info.count
  el('markCount').textContent=!info.ok?'写入失败':info.count?'标记 '+info.count:'标记'
  const marks=info.count?'最近标记 #'+info.count+' · 启动后 '+duration(info.lastMark):'本次还没有标记'
  el('logInfo').textContent=info.ok?info.name+'\n'+marks:'日志不可写或已到 4 MB 上限，请检查磁盘空间后重启。'
  btn('markTime').disabled=!info.ok
  el('logKeys').textContent=(info.marker?'Ctrl + Shift + F9  标记当前时刻':'标记快捷键不可用，请点右上角时间')+'\n'+
    (info.toggle?'Ctrl + Shift + F8  开关窗口讲解，通话中仅暂停对话':'语音快捷键不可用，请使用界面按钮')
  if(info.marker)el('markTime').title='标记当前时刻 · Ctrl + Shift + F9'
  if(info.toggle)el('toggleGuide').title=el('pauseCall').title='Ctrl + Shift + F8'
}
btn('logs').onclick=()=>logDialog.showModal()
btn('closeLogs').onclick=()=>logDialog.close()
btn('showLog').onclick=()=>diag.reveal()
btn('markTime').onclick=()=>diag.mark()
diag.onUpdate(show)
diag.onToggle(()=>{
  if(!el('voicePage').hidden&&!el('inCall').hidden)btn('pauseCall').click()
  else if(!el('scanPage').hidden&&!el('fastPanel').hidden&&
    (!document.querySelector('dialog[open]')||btn('toggleGuide').getAttribute('aria-pressed')==='true'))btn('toggleGuide').click()
})
window.addEventListener('error',()=>diag.event('界面错误'))
window.addEventListener('unhandledrejection',()=>diag.event('异步异常'))
void diag.info().then(show)
setInterval(clock,500)
