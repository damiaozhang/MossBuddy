import type { ExplainBridge, ReplayHero, ReplayPick, BoardIDs, Explanation } from '../shared.js'
import {createPortraitReader} from './portrait.js'
import {Playback} from './playback.js'
import {gainLabel} from '../rounds.js'
declare global {interface Window { reviewVoice:ExplainBridge }}
const el=(id:string)=>document.getElementById(id)!
const set=(id:string,text:string)=>{el(id).textContent=text}
const select=el('selfHero') as HTMLSelectElement
const confirm=el('narrationConsent') as HTMLDialogElement
const api=window.reviewVoice
const voice=window.voice
type Mode='local'|'moss'

export function mountReview(roster:ReplayHero[],onDone:()=>void,cancelAdvance:(off?:boolean)=>void,correct:(id?:number)=>void){
  const locate=createPortraitReader(roster)
  const heroes=new Map(roster.map(h=>[h.id,h]))
  for(const h of [...roster].sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'))){
    select.add(new Option(h.name+' · '+h.title,String(h.id)))
  }
  let mode:Mode|undefined,available=false,permission=false,streaming=false
  let detected:number|undefined,ids:BoardIDs=[null,null,null]
  let current:ReplayPick|undefined,decision:Explanation|undefined
  let key='',stable=0,revision=0,remaining=0
  let recent=false,localId=0
  const spoken=new Set<string>()
  let cloudId=0,context:AudioContext|undefined,audio:Playback|undefined
  const status=(s:string)=>set('talkState',s)
  void voice.available().then(value=>{available=value})
  function resetStyle(){
    el('matches').querySelectorAll('div').forEach(d=>{
      d.classList.remove('highlight')
      d.querySelector('small')?.remove()
    })
    if(permission)set('scanData','腾讯 101 · 等待核对')
  }

  function cloud(on:boolean){
    el('cloudState').classList.toggle('on',on)
    el('cloudState').querySelector('b')!.textContent=on?'云端 开':'云端 关'
    el('cloudState').querySelector('use')!.setAttribute('href',on?'#wave':'#cloud')
    document.body.dataset.live=on?'active':'idle'
  }
  function release(){
    audio?.dispose()
    audio=undefined
    void context?.close().catch(()=>{})
    context=undefined
    if(cloudId)cloud(false)
    cloudId=0
  }
  function silence(revoke=false){
    revision++
    cancelAdvance(revoke)
    if(localId)spoken.delete(key)
    localId=0
    release()
    api.stop(false,revoke)
    status(mode?'播报已开启，等候稳定画面。':'')
  }
  function off(){
    mode=undefined
    spoken.clear()
    silence(true)
    el('speakControls').hidden=false
    el('stopNarration').hidden=true
  }
  function reset(){
    off()
    api.stop(true)
    permission=false
    key=''
    current=decision=detected=undefined
    ids=[null,null,null]
    stable=0
    select.value=''
    resetStyle()
    el('selfRow').hidden=el('narration').hidden=true
    if(confirm.open)confirm.close()
  }
  function show(allowed:boolean){
    permission=allowed
    el('selfRow').hidden=false
    el('narration').hidden=!permission
    set('heroSource','正在识别我的英雄')
    set('why','等待识别英雄和全部海克斯…')
    set('evidence','')
    status('仅用于已结束的回放和测试题卡。')
  }
  function suspend(){
    silence()
    current=decision=undefined
    stable=0
    key=''
    resetStyle()
    set('why','已暂停讲解，等待新画面。')
    set('evidence','')
  }
  async function say(){
    if(!mode||!permission||!current||!decision||(decision.slot===undefined&&!decision.close)||spoken.has(key))return
    const ticket=revision
    const chosen=mode
    if(chosen==='moss'&&!remaining){off();status('已达到 5 次播报上限。');return}
    spoken.add(key)
    try{
      if(chosen==='moss'){
        context=new AudioContext({sampleRate:48000,latencyHint:'interactive'})
        await context.resume()
        if(ticket!==revision)return
        status('正在连接 MOSS-Live…')
      }
      const id=await api.speak(current,chosen,true,(el('briefSpeech') as HTMLInputElement).checked)
      if(ticket!==revision)return
      if(!id)throw Error()
      if(chosen==='moss'){
        cloudId=id
        remaining--
        cloud(true)
        // Narration can arrive in a burst, faster than real-time conversation.
        audio=new Playback(context!,chunk=>{void voice.command({type:'played',id,chunk})},55)
      }else {localId=id;status('本机正在播报…')}
    }catch{
      if(ticket===revision){off();status('播报未能开始，请检查音频设备或连接配置。')}
    }
  }
  api.listen((message,id)=>{
    if(mode!=='local'||id!==localId)return
    localId=0
    if(message.includes('失败'))off()
    status(message)
    if(mode)onDone()
  })
  voice.subscribe(event=>{
    if(!cloudId||event.id!==cloudId)return
    if(event.type==='state'){
      if(event.phase==='idle'){
        release()
        if(!event.message.startsWith('讲解已播完')||!remaining)off()
        status(event.message+(mode?' · 还可播报 '+remaining+' 次':''))
        if(mode)onDone()
      }else if(event.phase==='active')status('MOSS-Live 正在播报…')
      else if(event.phase==='closing')status('讲解结束，正在断开。')
    }else if(event.type==='audio'){
      try{audio?.add(event.run,event.chunk,event.pcm)}
      catch{off();status('播放设备不可用。')}
    }else if(event.type==='stop'){
      void voice.command({type:'stopped',id:cloudId,run:event.run,partial:audio?.stop(event.run)??0})
    }
  })

  async function update(){
    if(el('selfRow').hidden)return
    const h=heroes.get(Number(select.value)||detected||0)
    set('heroSource',select.value?'手动指定':h?(recent?'近期头像 · ':'识别到 ')+h.name:'未认出英雄，可手选')
    if(!permission)return
    const nextKey=[h?.id??0,...ids].join('/')
    if(nextKey!==key){
      silence()
      resetStyle()
      stable=0
      key=nextKey
      current=decision=undefined
      set('evidence','')
    }
    if(!h||ids.some(id=>id===null)){
      set('why',!h?'请保留底部英雄头像，或手动指定本次英雄。':'还未读全候选牌，暂不判断。')
      return
    }
    if(streaming&&++stable<2){set('why','正在核对英雄与候选牌…');return}
    if(current)return
    const ticket=revision
    current={hero:h.id,ids:[...ids]}
    const result=await api.explain(current).catch(()=>null)
    if(ticket!==revision)return
    if(!result){set('why','当前画面无法复盘。');return}
    decision=result
    set('scanData',h.name+' · 可靠收益')
    result.gains?.forEach((value,i)=>{
      const label=document.createElement('small')
      label.textContent=gainLabel(value)
      el('matches').children[i].append(label)
    })
    set('why',result.text)
    set('evidence',result.evidence)
    if(result.slot!==undefined)el('matches').children[result.slot].classList.add('highlight')
    else if(mode&&!result.close)status('依据不足，本轮不播报。')
    if(mode && ((result.slot===undefined&&!result.close) || spoken.has(key)))onDone()
    else void say()
  }
  function observe(frame:HTMLCanvasElement,self:number|undefined,cards:BoardIDs,moving:boolean,allowed:boolean,prior?:number){
    if(el('selfRow').hidden||allowed!==permission)return
    streaming=moving
    ids=cards
    const portrait=locate(frame)
    detected=portrait&&self&&self!==portrait?undefined:portrait??self
    recent=!detected&&!!prior&&!portrait&&!self
    if(recent)detected=prior
    void update()
  }
  function filmFrame(hero:number|undefined,prior:number|undefined,manual:number|undefined,cards:BoardIDs){
    streaming=false
    ids=cards
    detected=hero??prior
    recent=!hero&&!!prior
    select.value=manual?String(manual):''
    void update()
  }
  function enable(choice:Mode,limit=0){
    if(!permission)return
    cancelAdvance()
    mode=choice
    remaining=limit
    el('speakControls').hidden=true
    el('stopNarration').hidden=false
    status((mode==='local'?'本机':'MOSS-Live')+'自动播报已开启，同一组合只读一次。')
    if(decision && decision.slot===undefined && !decision.close)onDone()
    else void say()
  }
  select.onchange=()=>{
    correct(Number(select.value)||undefined)
    void update()
  }
  el('localRead').onclick=()=>enable('local')
  el('mossRead').onclick=()=>{
    if(!available){status('当前为离线启动。请使用 Live.cmd，或选本机播报。');return}
    ;(el('readLimit') as HTMLSelectElement).value='1'
    confirm.showModal()
    el('cancelNarration').focus()
  }
  el('acceptNarration').onclick=async()=>{
    if(!permission||!confirm.open)return
    const limit=Number((el('readLimit') as HTMLSelectElement).value)
    if(limit!==1&&limit!==3&&limit!==5)return
    confirm.close()
    const ticket=revision
    const ok=await api.authorize(limit).catch(()=>false)
    if(ticket!==revision||mode)return
    if(!ok){status('无法开启云端播报，请检查连接状态。');return}
    enable('moss',limit)
  }
  el('cancelNarration').onclick=()=>confirm.close()
  el('stopNarration').onclick=()=>{off();status('自动播报已关闭。')}
  function privacyStop(){
    if(confirm.open)confirm.close()
    off()
    status('锁屏或休眠已关闭播报，复盘内容保留。')
  }
  function endSequence(){
    const receipt=mode==='moss'?el('talkState').textContent?.split(' · 还可')[0]:''
    off()
    status((receipt?receipt+' · ':'')+'已到录像末组，自动播报已关闭。')
  }
  return {reset,show,suspend,observe,locate,filmFrame,privacyStop,off,endSequence,local:()=>enable('local'),enabled:()=>!!mode,hero:()=>heroes.get(Number(select.value)||detected||0)}
}
