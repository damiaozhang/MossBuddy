import {isDisplay,videoSource} from './call-screen.js'
import {qualities,type Quality} from '../settings.js'

declare global {
  interface Window {recording:{
    start():Promise<string>
    append(id:string,chunk:Uint8Array):Promise<boolean>
    finish(id:string):Promise<boolean>
    save(text:string):Promise<boolean>
    reveal():void
    onClose(callback:()=>void):void
  }}
}
const api=window.recording
const el=(id:string)=>document.getElementById(id)!
const button=(id:string)=>el(id) as HTMLButtonElement
const dialog=el('recordDialog') as HTMLDialogElement
const audio=el('captureAudio') as HTMLInputElement
const toggle=button('recordToggle')
const desk=document.body.hasAttribute('data-desk')
let mic:MediaStream|undefined
let mix:AudioContext|undefined,bus:MediaStreamAudioDestinationNode|undefined,voice:MediaStreamAudioSourceNode|undefined
const taps=new Map<AudioContext,MediaStreamAudioDestinationNode>()
let stop:((reason?:string)=>void)|undefined
let starting=false,waiting=false,serial=0
let linked=false
let quality:Quality='high'
export const setQuality=(next:Quality)=>{quality=next}
export const recordingBusy=()=>starting||!!stop
export function recordCall(){
  const source=videoSource()
  if(!source||recordingBusy())return
  linked=true
  void start(source,true)
}
window.addEventListener('call-ended',()=>{if(linked)cancel()})

function status(s:string,warn=false){
  el('saveStatus').hidden=!s
  el('saveStatus').classList.toggle('warn',warn)
  el('saveStatus').textContent=s
}
export function attachMic(input?:MediaStream){
  mic=input
  voice?.disconnect()
  voice=undefined
  if(mix&&bus&&mic){
    try{voice=mix.createMediaStreamSource(mic);voice.connect(bus)}
    catch{status('麦克风未加入录像，请检查音频设备。',true)}
  }
}
// Copy only audio that the app actually schedules for playback. Never ask
// for desktop loopback, another microphone grant, or a second display source.
export function tapPlayback(ctx:AudioContext,src:AudioBufferSourceNode){
  if(!mix||!bus)return
  try{
    let sink=taps.get(ctx)
    if(!sink){
      sink=ctx.createMediaStreamDestination()
      mix.createMediaStreamSource(sink.stream).connect(bus)
      taps.set(ctx,sink)
    }
    src.connect(sink)
  }catch{status('助手声音未加入录像，请检查音频设备。',true)}
}
function releaseMix(){
  for(const tap of taps.values())tap.stream.getTracks().forEach(t=>t.stop())
  taps.clear()
  voice?.disconnect()
  voice=bus=undefined
  void mix?.close().catch(()=>{})
  mix=undefined
}
function indicator(active:boolean){
  const footer=el('recordState')
  footer.classList.toggle('on',active)
  footer.querySelector('b')!.textContent=active?'录制 开':'录制 关'
  toggle.setAttribute('aria-pressed',String(active))
  el('recordLabel').textContent=active?(desk?'停止录制 · 00:00':'停止 · 00:00'):desk?'开始录制':'本地录制'
}
function options(){
  const has=!!videoSource()
  el('recordOptions').hidden=!has
  el('recordHint').textContent=!has?'请先选择窗口或整块屏幕。核对预览后再开始录制。':
    isDisplay()?'将录制这块屏幕上的所有可见内容，包括通知。请先关闭敏感窗口。':'只录当前所选窗口。若预览黑屏，请改用无边框模式或切换到整屏。'
  button('beginRecord').textContent=has?'开始录制':document.body.dataset.live==='active'?'选择共享画面':'选择录制画面'
  dialog.showModal()
}
toggle.onclick=()=>{if(stop)stop();else if(!starting){if(desk)recordCall();else options()}}
if(!desk){
button('cancelRecord').onclick=()=>dialog.close()
button('openSaved').onclick=()=>api.reveal()
button('beginRecord').onclick=()=>{
  dialog.close()
  const video=videoSource()
  if(!video){
    waiting=true
    button('callPick').click()
    return
  }
  if(!stop&&!starting)void start(video,audio.checked)
}
}
async function start(video:HTMLVideoElement,includeAudio:boolean){
  starting=toggle.disabled=true
  const ticket=++serial
  const profile=qualities[quality],detail=profile.height+'p30 · 画面和双方声音'
  const canvas=document.createElement('canvas'),probe=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{alpha:false})!
  const check=probe.getContext('2d',{willReadFrequently:true})!
  probe.width=64;probe.height=36
  let stream:MediaStream|undefined,id='',timer=0,ended=false,failed=false
  let writes=Promise.resolve(),queued=0,reason=''
  const cleanup=()=>{
    linked=false
    window.clearInterval(timer)
    stream?.getTracks().forEach(t=>t.stop())
    releaseMix()
    stop=undefined
    starting=toggle.disabled=false
    indicator(false)
  }
  // Reject a black source before creating the file. Hold the last good frame
  // through short transitions instead of filling the recording with black.
  function paint(){
    const w=video.videoWidth,h=video.videoHeight
    if(!w||!h||video.readyState<2||(video.srcObject as MediaStream|null)?.getVideoTracks()[0]?.muted)return false
    check.drawImage(video,0,0,64,36)
    const data=check.getImageData(0,0,64,36).data
    let light=0
    for(let i=0;i<data.length;i+=4)if(data[i]+data[i+1]+data[i+2]>60)light++
    if(light<10)return false
    const k=Math.min(canvas.width/w,canvas.height/h)
    ctx.fillStyle='#000'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(video,(canvas.width-w*k)/2,(canvas.height-h*k)/2,w*k,h*k)
    return true
  }
  try{
    canvas.width=profile.width
    canvas.height=profile.height
    ctx.imageSmoothingQuality='high'
    if(!paint())throw Error('black')
    const mimeType=includeAudio?'video/webm;codecs=vp8,opus':'video/webm;codecs=vp8'
    if(!MediaRecorder.isTypeSupported(mimeType))throw Error()
    // Schedule one frame per tick. Two independent capture/paint timers lose
    // frames whenever the encoder and the screen refresh are out of phase.
    stream=canvas.captureStream(0)
    const track=stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
    if(includeAudio){
      mix=new AudioContext({sampleRate:48000})
      bus=mix.createMediaStreamDestination()
      const silence=mix.createConstantSource()
      silence.offset.value=0;silence.connect(bus);silence.start()
      await mix.resume()
      attachMic(mic)
      stream.addTrack(bus.stream.getAudioTracks()[0])
    }
    const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:profile.video,audioBitsPerSecond:128000})
    if(serial!==ticket)throw Error()
    id=await api.start()
    if(!id||serial!==ticket)throw Error()
    const begin=performance.now()
    let dark=0,warned=false,seq=video.getVideoPlaybackQuality().totalVideoFrames,fresh=begin,submitted=0
    const end=(why='')=>{
      if(ended)return
      ended=true
      const ms=Math.round(performance.now()-begin)
      window.diag.event('录制帧率',submitted,ms,Math.round(submitted*1000/Math.max(ms,1)))
      reason=why
      toggle.disabled=true
      window.clearInterval(timer)
      status('正在保存录像…')
      if(recorder.state!=='inactive')recorder.stop()
    }
    recorder.onerror=()=>{failed=true;end('编码失败')}
    recorder.ondataavailable=e=>{
      if(!e.data.size||failed)return
      if((queued+=e.data.size)>32*1024*1024){failed=true;end('磁盘写入积压');return}
      writes=writes.then(async()=>{
        if(!failed&&!await api.append(id,new Uint8Array(await e.data.arrayBuffer())))throw Error()
      }).catch(()=>{failed=true;end('磁盘写入失败')}).finally(()=>{queued-=e.data.size})
    }
    recorder.onstop=async()=>{
      await writes
      const ok=await api.finish(id).catch(()=>false)
      cleanup()
      if(ok&&!desk)el('openSaved').hidden=false
      status((reason?reason+' · ':'')+(ok&&!failed?desk?'录像已保存':'录像已保存到 视频 / MossBuddy，点「定位」查看。':'录像未完整保存，请检查可用空间与写入权限。'),!!reason||!ok||failed)
    }
    recorder.start(1000)
    stop=end
    starting=toggle.disabled=false
    indicator(true)
    status(includeAudio?desk?detail:'正在录制画面与助手、通话声音':'正在录制画面 · 无声')
    let gap=false
    const slate=(text:string)=>{
      ctx.fillStyle='#10161e';ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.fillStyle='#c3d6dc';ctx.textAlign='center';ctx.font=Math.round(canvas.height*.04)+'px sans-serif'
      ctx.fillText(text,canvas.width/2,canvas.height/2)
    }
    const draw=()=>{
      const now=performance.now(),seconds=Math.floor((now-begin)/1000)
      el('recordLabel').textContent=(desk?'停止录制 · ':'停止 · ')+String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')
      if(desk&&!videoSource()){
        if(!gap)status('共享已停 · 双方声音仍在录制')
        gap=true;fresh=now;dark=0
        slate('MOSS-Live   ·   暂停共享')
        return
      }
      if(gap||desk&&videoSource()!==video){
        video=videoSource()!
        fresh=now;gap=false;warned=false;dark=0
        status(detail)
      }
      const count=video.getVideoPlaybackQuality().totalVideoFrames
      if(count!==seq){seq=count;fresh=now}
      const stalled=now-fresh>6000
      if(stalled&&!desk){window.diag.event('录制停帧');end('视频源停帧，请重新选源');return}
      try{
        if(!stalled&&paint()){
          if(warned){window.diag.event('录制画面恢复');status('已恢复录制');warned=false}
          dark=0
        }else{
          dark||=now
          if(now-dark>800&&!warned){
            warned=true
            window.diag.event(stalled?'录制停帧':'录制黑屏')
            status(desk?'画面中断，声音继续录制。等待恢复或切换来源。':'画面全黑或中断，等待恢复…',true)
          }
          if(desk&&warned)slate('MOSS-Live   ·   等待画面恢复')
          if(!desk&&now-dark>5000)end('画面持续全黑，已停止。尝试无边框或整屏')
        }
      }catch{end('读取画面失败')}
    }
    let next=begin
    const tick=()=>{
      if(ended)return
      draw()
      if(ended)return
      track.requestFrame()
      submitted++
      const now=performance.now()
      next+=1000/30
      if(next<now)next=now+1000/30
      timer=window.setTimeout(tick,Math.max(1,Math.round(next-now)))
    }
    tick()
  }catch(e){
    window.diag.event(e instanceof Error&&e.message==='black'?'录制拒绝黑屏':'录制未启动')
    if(id)await api.finish(id).catch(()=>false)
    cleanup()
    status(e instanceof Error&&e.message==='black'?'未开始录制。源画面全黑或未就绪，请核对预览，改选整屏或切换无边框。':'录制未能启动，请检查来源、视频目录及剩余空间。',true)
  }
}
function cancel(){++serial;stop?.()}
window.addEventListener('source-change',()=>{
  if(desk)return
  if(!videoSource()){cancel();if(dialog.open)dialog.close();return}
  if(waiting){waiting=false;queueMicrotask(()=>{if(videoSource()&&!dialog.open)options()})}
})
window.addEventListener('picker-cancel',()=>{waiting=false})
window.addEventListener('pagehide',cancel)
window.vision.onPrivacyStop(cancel)
api.onClose(cancel)
