import {tapPlayback} from './recorder.js'
import {Playback} from './playback.js'
import type {ReplayPick} from '../shared.js'

// One scoped, interruptible explanation. The local position and streaming
// continuation share the same 48 kHz clock, even if the network wins the race.
export function windowVoice(ctx:AudioContext,limit:number){
  const api=window.reviewVoice,voice=window.voice
  const status=document.getElementById('guideState')!
  const caption=document.getElementById('guideCaption')!
  const lamp=document.getElementById('cloudState')!
  let remaining=limit,revision=0,id=0,pending=false,received=false
  let requested=0,enabled=false
  let playback:Playback|undefined,timer:ReturnType<typeof setTimeout>|undefined
  function show(message:string){
    status.textContent=message+' · '+(remaining?'剩余 '+remaining+' 次':'额度已用完')
  }
  function cloud(on:boolean){
    lamp.classList.toggle('on',on)
    lamp.querySelector('b')!.textContent=on?'云端 开':'云端 关'
    lamp.querySelector('use')!.setAttribute('href',on?'#wave':'#cloud')
  }
  function release(cancel:boolean){
    ++revision
    clearTimeout(timer)
    playback?.dispose()
    playback=undefined
    if(cancel&&(pending||id))api.stop()
    pending=received=false
    id=0
    cloud(false)
  }
  function stop(){
    release(true)
    caption.textContent=''
    show(!enabled?'讲解未开启':remaining?'等待新组合':'已切换为本地短报')
  }
  const unsubscribe=voice.subscribe(event=>{
    if(!id||event.id!==id)return
    const current=id
    if(event.type==='audio'){
      try{
        playback!.add(event.run,event.chunk,event.pcm)
        if(!received){
          received=true
          window.diag.event('讲解首音入队',Math.round(performance.now()-requested))
          clearTimeout(timer)
          show('MOSS-Live 正在讲解')
        }
      }catch{window.diag.event('音频设备错误');release(true);show('语音输出失败，保留文字')}
    }else if(event.type==='caption'&&event.who==='model'){
      caption.textContent=event.text.slice(0,150)
    }else if(event.type==='stop'){
      void voice.command({type:'stopped',id:current,run:event.run,partial:playback?.stop(event.run)??0})
    }else if(event.type==='state'&&event.phase==='idle'){
      release(false)
      show(event.message)
    }
  })
  stop()
  async function start(pick:ReplayPick,after:number){
    if(!remaining){show('本地短报');return}
    const ticket=revision
    pending=true
    remaining--
    requested=performance.now()
    window.diag.event('请求讲解',remaining)
    cloud(true)
    show('正在生成牌名和理由')
    const reply=await api.guide(pick).catch(()=>null)
    if(ticket!==revision)return
    pending=false
    if(reply)remaining=reply.remaining
    if(!reply?.id){window.diag.event('讲解启动失败');release(false);show('云端未能启动，保留本地短报');return}
    const current=id=reply.id
    playback=new Playback(ctx,chunk=>{void voice.command({type:'played',id:current,chunk})},55,after,tapPlayback)
    timer=setTimeout(()=>{
      if(ticket!==revision||received)return
      window.diag.event('讲解首音超时')
      release(true)
      show('等待语音超时，保留本地短报')
    },6500)
  }
  return {
    start,stop,
    setEnabled(value:boolean){
      enabled=value
      show(!enabled?'讲解已暂停':remaining?'等待新组合':'已切换为本地短报')
    },
    get busy(){return pending||!!id},
    get remaining(){return remaining},
    close(){
      release(true)
      api.stop(false,true)
      unsubscribe()
      status.textContent=caption.textContent=''
    }
  }
}
