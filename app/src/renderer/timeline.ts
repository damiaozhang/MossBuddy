import type {FilmBridge,FilmEvent,Library} from '../shared.js'
import {groupMoments,priorHero,stamp} from '../rounds.js'
import {mountSummary,type Shot} from './summary.js'
declare global { interface Window {film:FilmBridge} }
const el=(id:string)=>document.getElementById(id)!
const menu=el('moments') as HTMLSelectElement
const progress=el('filmProgress') as HTMLProgressElement
const back=el('earlier') as HTMLButtonElement
const next=el('later') as HTMLButtonElement
const openSummary=el('openSummary') as HTMLButtonElement
async function bitmap(data:string){
  const bytes=Uint8Array.from(atob(data),char=>char.charCodeAt(0))
  return createImageBitmap(new Blob([bytes],{type:'image/jpeg'}))
}

export function mountTimeline(data:Library,ui:{
  locate:(canvas:HTMLCanvasElement)=>number|undefined
  enabled:()=>boolean
  suspend:()=>void
  off:()=>void
  endSequence:()=>void
  local:()=>void
  wait:()=>void
  render:(image:ImageBitmap,shot:Shot)=>void
  stop:(msg:string)=>void
}){
  const film=window.film
  const hud=document.createElement('canvas')
  hud.width=1920;hud.height=1080
  const ctx=hud.getContext('2d')!
  const shotCanvas=document.createElement('canvas')
  const pixels=shotCanvas.getContext('2d')!
  let source=0,revision=0,cursor=-1,complete=false,advance=false,partial=false,problem=''
  let total=0,at=0,lastOnly=false,loading=false
  let timer:ReturnType<typeof setTimeout>|undefined
  let history:{id:number;at:number}[]=[]
  let shots:Shot[]=[]
  let serial=Promise.resolve()
  const summary=mountSummary(data,()=>({id:source,shots,cursor,complete,partial}),move)

  function update(){
    back.disabled=cursor<1
    next.disabled=cursor+1>=shots.length
    menu.disabled=!shots.length
    menu.selectedIndex=cursor
    openSummary.hidden=!shots.length
    openSummary.disabled=loading
    progress.value=total?Math.min(1,at/total):0
    progress.hidden=complete
    el('sourceTag').textContent=partial?'已中止 · '+stamp(at):complete?'录像 · '+stamp(total):'分析中 · '+stamp(at)+' / '+stamp(total)
    el('scanTip').textContent=problem||(!shots.length?'本机分析中 · 正在查找海克斯':
      (groupMoments(shots).at(-1)?.round??0)+' 轮 · '+shots.length+' 组 · '+
      (lastOnly?'只听末组':ui.enabled()?'顺序讲解':'← → 切组'))
  }
  function cancelAdvance(off=false){
    clearTimeout(timer)
    advance=false
    if(off)lastOnly=false
    if(source&&!loading)update()
  }
  function reset(){
    cancelAdvance()
    if(source)film.stop()
    source=0
    revision++
    total=at=0
    cursor=-1
    complete=lastOnly=partial=loading=false
    problem=''
    shots=[]
    history=[]
    ctx.clearRect(0,0,hud.width,hud.height)
    shotCanvas.width=1
    menu.replaceChildren()
    summary.reset()
    el('filmTools').hidden=progress.hidden=openSummary.hidden=true
    el('fullRegion').hidden=false
    el('filmTools').removeAttribute('data-frames')
  }
  async function display(i:number,only=false,auto=false){
    if(!source||!shots[i])return
    cancelAdvance()
    const ticket=++revision
    loading=true
    lastOnly=only
    ui.suspend()
    cursor=i
    update()
    const entry=shots[i]
    try{
      // Coalesce synchronous bursts of selection changes before decoding.
      await Promise.resolve()
      if(ticket!==revision)return
      const frame=await bitmap(entry.image)
      try{
        if(ticket!==revision)return
        ui.render(frame,entry)
        if(only&&!auto)ui.local()
        loading=false
        update()
      }finally{frame.close()}
    }catch{if(ticket===revision)ui.stop('无法显示录像片段。')}
  }
  function move(i:number,only=false){void display(i,only)}
  back.onclick=()=>move(cursor-1)
  next.onclick=()=>move(cursor+1)
  menu.onchange=()=>move(menu.selectedIndex)
  openSummary.onclick=()=>{
    if(!source||!shots.length||loading)return
    ui.off()
    lastOnly=false
    update()
    summary.open()
  }
  window.addEventListener('keydown',event=>{
    if(!source||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||
      document.querySelector('dialog[open]')||(event.target as Element)?.matches?.('input,textarea,select'))return
    if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
      event.preventDefault()
      move(cursor+(event.key==='ArrowLeft'?-1:1))
    }
  })
  function finished(){
    if(!source||cursor<0||!ui.enabled())return
    cancelAdvance()
    const ticket=revision
    timer=setTimeout(()=>{
      if(!ui.enabled()||ticket!==revision)return
      let i=cursor+1
      if(lastOnly){
        const groups=groupMoments(shots)
        while(i<groups.length&&groups[i].round===groups[i+1]?.round)i++
      }
      if(i<shots.length)void display(i,lastOnly,true)
      else if(!complete)advance=true
      else ui.endSequence()
    },1100)
  }
  async function analyse(s:Shot){
    const hero=s.note.hero
    const info=hero?await window.reviewVoice.explain({hero,ids:s.ids}).catch(()=>null):null
    if(s.note.hero===hero)s.info=info??undefined
  }
  function correct(id?:number){
    const s=shots[cursor]
    if(!s||loading)return
    s.note.hero=id??s.portrait??s.prior??null
    s.note.via=id?'manual':s.portrait?'direct':s.prior?'recent':'unknown'
    void analyse(s).then(summary.render)
  }
  function interrupted(reason:string){
    if(!shots.length)return ui.stop(reason)
    partial=complete=true
    problem=reason+' 已保留 '+shots.length+' 组。'
    ui.off()
    update()
    summary.render()
  }
  async function handle(id:number,event:FilmEvent){
    if(id!==source||complete)return
    if(event.kind==='error')return interrupted(event.message)
    if(event.kind==='start')total=event.total
    if(event.kind==='progress')at=event.at
    if(event.kind==='hud'){
      const area=await bitmap(event.image)
      try{if(source!==id)return;ctx.drawImage(area,384,821)}finally{area.close()}
      const hero=ui.locate(hud)
      if(hero){
        history.push({id:hero,at:event.at})
        history=history.slice(-40)
      }
      return
    }
    if(event.kind==='shot'){
      const prior=priorHero(history,event.at)
      const frame=await bitmap(event.image)
      try{
        if(id!==source)return
        shotCanvas.width=frame.width
        shotCanvas.height=frame.height
        pixels.drawImage(frame,0,0)
      }finally{frame.close()}
      const portrait=ui.locate(shotCanvas)
      const shot:Shot={...event,portrait,prior,note:{hero:portrait??prior??null,mine:null,star:false,
        via:portrait?'direct':prior?'recent':'unknown'}}
      await analyse(shot)
      if(source!==id)return
      shots.push(shot)
      const label=stamp(event.at)+' · 第 '+shots.length+' 组'
      menu.add(new Option(label,String(event.at)))
      if(cursor<0||(advance&&ui.enabled()))await display(shots.length-1)
      if(source!==id)return
      summary.render()
    }
    if(event.kind==='done'){
      complete=true
      at=event.at
      if(!shots.length)return ui.stop('已读完录像，未找到稳定的三选一或四选一。可用清晰截图复盘。')
      if(advance&&ui.enabled())ui.endSequence()
      el('filmTools').dataset.frames=String(event.frames)
      summary.render()
    }
    update()
  }
  film.listen((id,event)=>{
    serial=serial.then(()=>handle(id,event)).catch(()=>{
      if(source===id){film.stop();interrupted('录像读取失败，请重新选择。')}
    })
  })
  function start(id:number){
    source=id
    ui.wait()
    el('filmTools').hidden=false
    el('fullRegion').hidden=true
    el('endScan').textContent='关闭录像'
    update()
    film.begin(id)
  }
  return {start,reset,finished,cancelAdvance,correct,open:()=>!!source}
}
