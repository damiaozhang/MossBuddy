import {redact} from '../privacy.js'
import type {VoiceEvent} from '../voice.js'
import {boardCard} from './call-screen.js'
const el=(id:string)=>document.getElementById(id)!
const button=(id:string)=>el(id) as HTMLButtonElement
const dialog=el('notesDialog') as HTMLDialogElement
const enabled=el('keepNotes') as HTMLInputElement
const rows=new Map<string,{at:string;text:string}>()
let call=0,advice=0,began='',saved=false
function render(){
  button('saveNotes').disabled=button('clearNotes').disabled=!rows.size
  el('notesPreview').textContent=rows.size?'MOSS-Live  ·  '+began+'\n\n'+[...rows.values()].map(r=>r.at+'  '+r.text).join('\n\n'):'还没有保留的对话。'
}
function reset(){call=advice=0;began='';rows.clear();render()}
export function noteEvent(event:VoiceEvent){
  if(event.type==='state'&&event.phase==='active'){
    if(!enabled.checked)return
    reset()
    call=event.id
    began=new Date().toLocaleString('zh-CN',{hour12:false})
    saved=false
  }
  if(!call||call!==event.id)return
  const now=new Date().toTimeString().slice(0,8)
  if(event.type==='caption'){
    const prior=rows.get(event.turn)
    if(event.text.trim())rows.set(event.turn,{at:prior?.at??now,text:(event.who==='me'?'我':'MOSS-Live')+'　'+redact(event.text.trim())})
    else rows.delete(event.turn)
  }else if(event.type==='knowledge'&&event.kind==='advice'&&event.choice!==undefined){
    const spot=(event.count===4?['第一张','第二张','第三张','第四张']:['左边','中间','右边'])[event.choice]
    rows.set('board'+(++advice),{at:now,text:'本地 101 建议　'+spot+' · '+boardCard(event.card)+(event.basis==='overall'?'（全英雄参考）':'')})
  }else if(event.type==='state'&&event.phase==='idle')finishNotes()
  else return
  if(dialog.open)render()
}
button('showNotes').onclick=()=>{render();dialog.showModal()}
button('closeNotes').onclick=()=>dialog.close()
button('clearNotes').onclick=()=>reset()
function finishNotes(){
  if(!call)return
  call=0
  if(rows.size)void save(true)
}
window.addEventListener('beforeunload',finishNotes)
button('saveNotes').onclick=()=>void save(false)
async function save(auto:boolean){
  render()
  if(!rows.size)return
  saved=await window.recording.save(el('notesPreview').textContent??'').catch(()=>false)
  el('noteStatus').hidden=false
  el('noteStatus').classList.toggle('warn',!saved)
  el('noteStatus').textContent=saved?(auto?'通话文字已自动保存':'通话文字已导出')+' · 视频 / MossBuddy':'文字保存失败，请在对话整理中重试导出。'
  if(saved)el('openSaved').hidden=false
  if(!auto)dialog.close()
}
