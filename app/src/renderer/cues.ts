import {tapPlayback} from './recorder.js'
import type {ReplayPick} from '../shared.js'
import {windowVoice} from './window-voice.js'

export function openCues(){
  let guide:ReturnType<typeof windowVoice>|undefined
  let context:AudioContext|undefined
  let buffers:AudioBuffer[]=[]
  let playing:AudioBufferSourceNode|undefined
  let muted=false,enabled=false
  let closed=false
  async function load(){
    try{
      const ctx=context=new AudioContext({latencyHint:'interactive',sampleRate:48000})
      await ctx.resume()
      const files=await window.vision.cues()
      if(closed||files.length!==8)return false
      const decoded=await Promise.all(files.map(file=>ctx.decodeAudioData(new Uint8Array(file).buffer)))
      if(closed||decoded.some(b=>b.duration<.25||b.duration>8))return false
      buffers=decoded
      return true
    }catch{return false}
  }
  const ready=load()
  function stop(){
    if(playing){playing.stop();playing.disconnect();playing=undefined}
    guide?.stop()
  }
  return {
    ready,stop,
    async enable(limit:number){
      if(!await ready||closed||!context||!await window.reviewVoice.authorizeWindow(limit,true)||closed)return false
      guide=windowVoice(context,limit)
      return true
    },
    get dynamic(){return !!guide},
    setEnabled(value:boolean){
      enabled=value
      if(!enabled)stop()
      guide?.setEnabled(value)
    },
    get explaining(){return !!guide?.busy},
    get muted(){return muted},
    mute(value:boolean){muted=value;if(muted)stop();else void context?.resume().catch(()=>{})},
    play(slot:number,pick:ReplayPick){
      if(pick.ids.length===4)slot=slot===4?3:slot+4
      stop()
      if(!enabled||muted||!context||context.state!=='running'||!buffers[slot])return false
      const source=playing=context.createBufferSource()
      source.buffer=buffers[slot]
      source.connect(context.destination)
      tapPlayback(context,source)
      source.onended=()=>{source.disconnect();if(playing===source)playing=undefined}
      const begin=context.currentTime
      source.start(begin)
      if(guide)void guide.start(pick,begin+source.buffer.duration+.02)
      return true
    },
    close(){
      closed=true
      stop()
      guide?.close()
      guide=undefined
      buffers=[]
      void context?.close().catch(()=>{})
    }
  }
}
export type Cues=ReturnType<typeof openCues>
