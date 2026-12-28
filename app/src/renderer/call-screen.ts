import type {Library} from '../shared.js'
import type {VideoConfig} from '../voice.js'

const el=(id:string)=>document.getElementById(id)!
const correction=el('callHero') as HTMLSelectElement
const heroSelect=el('selfHero') as HTMLSelectElement
if(correction)correction.onchange=()=>{
  heroSelect.value=correction.value
  heroSelect.dispatchEvent(new Event('change'))
}
heroSelect?.addEventListener('change',()=>{correction.value=heroSelect.value})
const preview=el('callPreview') as HTMLVideoElement
let selected:HTMLVideoElement|undefined
let detach:(()=>void)|undefined
let library:Library|undefined
let hero=0,ids:number[]=[],session=0,streaming=false
let disposeEncoder:(()=>void)|undefined
let canCue=()=>false
let whole=false,health='',monitor='',serial=0
export const isDisplay=()=>whole&&!!selected
export function monitorState(reason:string){
  if(reason===monitor)return
  monitor=reason
  renderBoard()
}
export const boardCard=(id:number|undefined)=>library?.all.find(card=>card.id===id)?.name??''
export const videoSource=()=>selected
export const observedHero=()=>hero
export const hasSource=()=>!!selected
export const isSharing=()=>streaming
function showStatus(value:string){
  el('shareState').textContent=(whole?'整屏 · ':'窗口 · ')+(health&&streaming&&!health.includes('等待')?'共享中 · '+health:health||value)
  el('shareState').classList.toggle('warn',!!health)
  el('shareState').classList.toggle('sending',streaming&&!health)
  if(selected)el('videoState').querySelector('b')!.textContent=streaming?'共享 开':'本机预览'
}
function updateBoard(){
  if(!correction)return
  if(streaming&&session)void window.voice.command({type:'board',id:session,hero,ids,quick:canCue()}).catch(()=>{})
  renderBoard()
}
function renderBoard(){
  const name=library?.roster.find(h=>h.id===hero)?.name
  const names=ids.map(id=>library?.all.find(c=>c.id===id)?.name)
  el('boardState').classList.toggle('warn',!!monitor)
  el('boardState').textContent=monitor||[name??'等待英雄',names.length?names.join(' / '):'正在监测三选一 / 四选一'].join(' · ')
}
export function observed(current:number,values:number[]){
  if(!selected||current===hero&&ids.join('/')===values.join('/'))return
  hero=current
  ids=values.slice()
  updateBoard()
}
export function linkSource(video:HTMLVideoElement,data:Library|undefined,stop:()=>void,ocr=true,screen=false){
  whole=screen
  monitor=health=''
  selected=video
  library=data
  if(correction&&data&&correction.options.length===1){
    for(const hero of data.roster)correction.add(new Option(hero.name+' · '+hero.title,String(hero.id)))
  }
  if(correction){correction.hidden=!ocr;correction.value=heroSelect.value}
  detach=stop
  preview.srcObject=video.srcObject
  void preview.play().catch(()=>{})
  el('callSource').hidden=false
  el('callPick').textContent='切换画面'
  if(correction){el('talkWindow').hidden=false;el('autoRow').hidden=!ocr}
  showStatus('仅本机预览')
  updateBoard()
  if(!ocr&&correction)el('boardState').textContent='当前尺寸仅看屏 · 可口述牌名查库'
  window.dispatchEvent(new Event('source-change'))
}
export function releaseVideo(){
  ++serial
  health=''
  disposeEncoder?.()
  disposeEncoder=undefined
  canCue=()=>false
  streaming=false
  session=0
  if(selected)showStatus('仅本机预览')
}
export function unlinkSource(){
  if(!selected)return
  if(session)void window.voice.command({type:'unshare',id:session}).catch(()=>{})
  releaseVideo()
  selected=undefined
  detach=undefined
  library=undefined
  hero=0
  ids=[]
  preview.srcObject=null
  el('callSource').hidden=true
  if(correction)el('talkWindow').hidden=true
  el('callPick').textContent='共享画面'
  if(correction)el('autoRow').hidden=true
  window.dispatchEvent(new Event('source-change'))
}
export function stopSource(){detach?.()}
export function shared(frames:number){
  if(!session||!selected)return
  if(!frames){releaseVideo();return}
  const first=!streaming
  streaming=true
  showStatus('共享中 · 已发 '+frames+' 帧')
  if(first)updateBoard()
}
export function beginVideo(id:number,config:VideoConfig|undefined,quick:()=>boolean,origin=performance.now()){
  if(!selected||!config){
    if(selected)showStatus('视频协商失败 · 仅本机预览')
    return
  }
  const video=selected
  const token=++serial
  session=id
  canCue=quick
  showStatus('正在发送首帧…')
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{alpha:false})!
  const probe=document.createElement('canvas')
  probe.width=40;probe.height=24
  const sample=probe.getContext('2d',{willReadFrequently:true})!
  let encoder:VideoEncoder|undefined,timer:number|undefined
  const at=performance.now(),cfg=config
  let keyAt=-Infinity,busy=false,last=at,beat=at,fresh=at,changed=at
  let prior:Uint8ClampedArray|undefined,sent=0,drops=0,changes=0,tries=0,source=0,stale=false
  let seq=video.getVideoPlaybackQuality().totalVideoFrames,shape=0,version=0,blackSince=0
  const current=()=>serial===token&&session===id&&selected===video
  disposeEncoder=()=>{
    window.clearInterval(timer)
    if(encoder&&encoder.state!=='closed')encoder.close()
  }
  function error(){
    if(!current())return
    if(++tries<=3){
      window.diag.event('编码重试',tries)
      version++
      if(encoder&&encoder.state!=='closed')encoder.close()
      encoder=undefined
      last=performance.now()
      return
    }
    window.diag.event('共享编码失败')
    void window.voice.command({type:'unshare',id}).catch(()=>{})
    releaseVideo()
    showStatus('发送失败 · 请重新共享')
  }
  function configure(w:number,h:number){
    const v=++version
    if(encoder&&encoder.state!=='closed')encoder.close()
    shape=w/h
    const ratio=Math.min(1,cfg.side/Math.max(w,h))
    canvas.width=Math.max(2,Math.floor(w*ratio/2)*2)
    canvas.height=Math.max(2,Math.floor(h*ratio/2)*2)
    keyAt=-Infinity
    encoder=new VideoEncoder({error:()=>{if(v===version)error()},output:chunk=>{
      if(!current()||v!==version)return
      const bytes=new Uint8Array(chunk.byteLength)
      chunk.copyTo(bytes)
      busy=true
      void window.voice.command({type:'frame',id,bytes,key:chunk.type==='key',ms:Math.max(0,Math.round(chunk.timestamp/1000))})
        .then(ok=>{
          if(!current())return
          if(ok){last=performance.now();sent++;tries=0}
          else {keyAt=-Infinity;drops++}
        },error).finally(()=>{busy=false})
    }})
    encoder.configure({codec:cfg.codec,width:canvas.width,height:canvas.height,bitrate:cfg.bitrate*1000,
      framerate:cfg.fps,latencyMode:'realtime',hardwareAcceleration:'prefer-software'})
  }
  function tick(){
    if(!current())return
    const now=performance.now(),w=video.videoWidth,h=video.videoHeight
    const count=video.getVideoPlaybackQuality().totalVideoFrames
    const track=(video.srcObject as MediaStream|null)?.getVideoTracks()[0]
    const usable=!!track&&!track.muted&&track.readyState==='live'&&video.readyState>=2&&w>0&&h>0
    if(usable&&count!==seq){source+=Math.max(0,count-seq);fresh=now;seq=count}
    if(now-beat>=5000){
      window.diag.event('画面心跳',w,h,source,changes,sent,drops,Math.round(now-changed))
      beat=now;source=sent=drops=changes=0
    }
    const stalled=!usable||now-fresh>3500
    if(stalled!==stale){
      stale=stalled
      window.diag.event(stale?'采集停帧':'采集续帧')
      keyAt=-Infinity
      last=now
    }
    if(stalled){
      health='等待源恢复 · 可切换画面'
      showStatus('')
      return
    }
    if(now-last>5000)return error()
    if(busy||encoder&&encoder.encodeQueueSize>1)return
    try{
      if(!encoder||Math.abs(w/h-shape)>.01)configure(w,h)
      ctx.drawImage(video,0,0,canvas.width,canvas.height)
      sample.drawImage(canvas,0,0,40,24)
      const px=sample.getImageData(0,0,40,24).data
      let light=0,diff=0
      for(let i=0;i<px.length;i+=4){
        if(px[i]+px[i+1]+px[i+2]>65)light++
        if(prior&&Math.abs(px[i+1]-prior[i+1])>6)diff++
      }
      if(!prior||diff>2){changes++;changed=now;prior=px}
      if(light<3)blackSince||=now
      else blackSince=0
      const status=blackSince&&now-blackSince>1200?'画面全黑':now-changed>6000?'画面静止':''
      if(health!==status){health=status;showStatus('共享中')}
      const frame=new VideoFrame(canvas,{timestamp:Math.round((now-origin)*1000)})
      const keyFrame=now-keyAt>=cfg.keyMs
      try{encoder!.encode(frame,{keyFrame})}finally{frame.close()}
      if(keyFrame)keyAt=now
    }catch{error()}
  }
  timer=window.setInterval(tick,Math.ceil(1000/cfg.fps))
  tick()
}
