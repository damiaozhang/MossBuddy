import {CallHistory} from './memory.mjs'
import WebSocket from 'ws'
import { readFileSync } from 'node:fs'
import { failure, gatewayFailure, LiveSession, validCommand } from './protocol.mjs'
import type { VoiceEvent } from '../voice.js'
import {defaults,type CallStyle} from '../settings.js'

const endpoint='wss://api.moss.cn/v1/realtime?model='
const persona=readFileSync(new URL('../../data/persona.txt',import.meta.url),'utf8')

function dial(key:string,model:string) {
  return new WebSocket(endpoint+encodeURIComponent(model),{
    headers:{Authorization:'Bearer '+key},maxPayload:1048576,handshakeTimeout:10000,
    perMessageDeflate:false,followRedirects:false
  })
}

export class LiveController {
  private call?: LiveSession
  private socket?: WebSocket
  private index=0
  private history=new CallHistory()
  // Read when a call is prepared, so edits apply to the next call.
  model:string=defaults.model
  style?:CallStyle
  constructor(private key:string,private show:(event:VoiceEvent)=>void,private open=dial,
    private onHttp?:(status:number)=>void){}
  get available(){return Boolean(this.key)}
  setKey(key:string){
    if(this.busy)return false
    this.key=key
    return true
  }
  get canRequestMic(){return !this.narrating && this.call?.phase==='permission'}
  get narrating(){return !!this.call?.narrating}
  get busy(){return Boolean(this.call)}
  hangup(){this.call?.close()}
  abort(){this.call?.finish('已停止通话。')}
  unshare(){this.call?.unshare()}

  narrate(text:string,generate=false):number{
    if(!text||text.length>(generate?1200:400)||this.busy)return 0
    const id=this.handle({type:'prepare',minutes:1,consent:true},text,generate)
    if(!id)return 0
    this.handle({type:'connect',id})
    return this.busy?id:0
  }
  handle(command:unknown,speech='',generate=false) {
    if (!validCommand(command)) return 0
    if(command.type==='forget'){
      if(this.busy)return 0
      this.history.clear()
      return 1
    }
    if (command.type==='prepare') {
      if (this.call || !this.available) return 0
      if(!speech&&command.remember===false)this.history.clear()
      const id=++this.index
      this.call=new LiveSession(id,command.minutes,{
        show:this.show,
        send:packet=>{
          const socket=this.socket
          if (!socket || socket.readyState!==WebSocket.OPEN || socket.bufferedAmount>768000) {
            return this.call?.finish('连接无法继续传输，已断开。')
          }
          try { socket.send(packet instanceof Uint8Array ? packet : JSON.stringify(packet)) }
          catch { this.call?.finish(failure(0)) }
        },
        dispose:()=>{
          const socket=this.socket
          this.call=undefined
          this.socket=undefined
          socket?.terminate()
        }
      },persona,speech,generate,command.screen,!speech&&command.remember===true?this.history:undefined,speech?undefined:this.style)
      this.call.prepare()
      return id
    }
    const session=this.call
    if (!session || session.id!==command.id) return 0
    if(command.type==='share')return session.share(command.screen)?session.id:0
    if(command.type==='frame')return session.video(command,(this.socket?.bufferedAmount??0)>96000)?session.id:0
    if (command.type==='connect') {
      if (session.phase!=='permission') return 0
      session.connecting()
      try {
        const socket=this.open(this.key,this.model)
        this.socket=socket
        socket.on('open',()=>session.opened())
        socket.on('unexpected-response',(_req,response)=>{
          const status=response.statusCode??0
          const retry=Number(response.headers?.['retry-after'])
          const hint=status===429&&Number.isSafeInteger(retry)&&retry>0&&retry<=86400?
            'MOSS 请求受限（429），请在 '+retry+' 秒后重试。':''
          if(Number.isInteger(status))this.onHttp?.(status)
          if(!response.headers?.['content-type']?.includes('application/json')){
            session.finish(hint||failure(status))
            response.destroy()
            return
          }
          let body=''
          response.setEncoding('utf8')
          response.on('data',(part:string)=>{
            if(body.length+part.length>8192){session.finish(failure(status));response.destroy()}
            else body+=part
          })
          response.on('error',()=>session.finish(failure(status)))
          response.on('end',()=>session.finish(hint||gatewayFailure(status,body)))
        })
        socket.on('error',()=>session.finish(failure(0)))
        socket.on('close',code=>session.finish(session.phase==='closing' ? '连接已关闭，用量未知。' : failure(code)))
        socket.on('message',(bytes,binary)=>{
          if (session!==this.call || !Buffer.isBuffer(bytes)) return
          if (binary) return session.binary(new Uint8Array(bytes))
          try {
            const {action,data}=JSON.parse(bytes.toString('utf8'))
            if (typeof action==='string') session.receive(action,data)
          } catch { session.finish('收到无法识别的消息，已停止。') }
        })
      } catch { session.finish(failure(0)) }
    } else session.control(command)
    return session.id
  }
}

// In-memory loopback only. Nothing is sent to WebSocket or a physical device.
export function diagnostic() {
  const sent:string[]=[]
  const events:VoiceEvent[]=[]
  const session=new LiveSession(1,1,{
    show:event=>events.push(event),dispose:()=>{},
    send:p=>sent.push(p instanceof Uint8Array ? 'pcm' : String(p.action))
  },persona)
  try {
    session.prepare()
    session.connecting()
    session.opened()
    session.receive('session_attached',{session_id:'test',memory_scope:'session',delegation:'none'})
    session.receive('session.updated',{error:'',reply_language:'zh'})
    session.receive('media.configured',{error:'',playback:'client',input_audio:{format:'pcm16',sample_rate:16000,channels:1},output_audio:{format:'pcm16',sample_rate:48000,channels:1}})
    session.control({type:'mic',id:1,pcm:new Uint8Array(640)})
    const id={run_id:'test',turn_id:'turn'}
    session.receive('response.audio.context',{...id,chunk_id:'a'})
    session.binary(new Uint8Array(9600))
    session.receive('response.audio.stop',id)
    const stop=events.find(e=>e.type==='stop')
    if (!stop) return false
    session.control({type:'stopped',id:1,run:stop.run,partial:80})
    session.close()
    session.receive('session.closed',{usage:{audio_duration_ms:0}})
    return sent.join(',')==='attach_session,session.update,media.mode,media.configure,mic_state,pcm,playback.stopped,session.close'
  } finally { session.finish('') }
}
