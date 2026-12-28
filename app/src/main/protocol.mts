import type { Limit, Phase, ScreenMode,VoiceCommand, VoiceEvent } from '../voice.js'
import type {CallHistory} from './memory.mjs'
import type {CallStyle} from '../settings.js'
import {Companion} from './companion.mjs'
import {validBoard} from './hex-tools.mjs'
import {boardFacts} from '../data/mayhem.mjs'
import {hasPack} from '../data/local.mjs'
const validOffer=(hero:unknown,ids:unknown)=>validBoard(hero,ids)||(!hasPack&&hero===0&&Array.isArray(ids)&&!!boardFacts(ids))

type Fields = Record<string,unknown>
const object = (v:unknown):v is Fields => Boolean(v && typeof v === 'object' && !Array.isArray(v))
const positive = (v:unknown):v is number => typeof v === 'number' && Number.isSafeInteger(v) && v>0
const isId = (v:unknown):v is string => typeof v === 'string' && v.length>0 && v.length<=256
export function validCommand(cmd: unknown):cmd is VoiceCommand {
  if (!object(cmd)) return false
  const count = Object.keys(cmd).length
  if(cmd.type==='forget')return count===1
  const mode=cmd.screen==='auto'||cmd.screen==='ask'
  if(cmd.type==='prepare')return count===3+Number(mode)+Number(typeof cmd.remember==='boolean')&&
    cmd.consent===true&&[1,5,25,60].some(n=>cmd.minutes===n)
  if (!positive(cmd.id)) return false
  switch (cmd.type) {
    case 'offer':return count===5+Number(cmd.leaving===true)&&validOffer(cmd.hero,cmd.ids)&&
      (!cmd.leaving||Array.isArray(cmd.ids)&&!cmd.ids.length)&&typeof cmd.ms==='number'&&Number.isSafeInteger(cmd.ms)&&cmd.ms>=0&&cmd.ms<=10000
    case 'fast': return count===5&&typeof cmd.manual==='boolean'&&validOffer(0,cmd.ids)&&(cmd.manual?cmd.ticket===0:positive(cmd.ticket))
    case 'share': return count===3&&mode
    case 'frame': return count===5&&cmd.bytes instanceof Uint8Array&&cmd.bytes.length>=3&&cmd.bytes.length<=524288&&
      typeof cmd.key==='boolean'&&typeof cmd.ms==='number'&&Number.isSafeInteger(cmd.ms)&&cmd.ms>=0&&cmd.ms<=3601000
    case 'board': return count===5&&typeof cmd.quick==='boolean'&&validBoard(cmd.hero,cmd.ids)
    case 'unshare': return count===2
    case 'connect': case 'cancel': case 'end': case 'failed': case 'cut': return count===2
    case 'mute': return count===3 && typeof cmd.muted==='boolean'
    case 'mic': return count===3 && cmd.pcm instanceof Uint8Array && cmd.pcm.byteLength===640
    case 'played': return count===3 && positive(cmd.chunk)
    case 'stopped': return count===4 && positive(cmd.run) && typeof cmd.partial==='number' &&
      Number.isFinite(cmd.partial) && cmd.partial>=0 && cmd.partial<=10000
    default: return false
  }
}

export interface Port {
  send(message:Fields | Uint8Array):void
  show(event:VoiceEvent):void
  dispose():void
}

type Reply = {
  local:number
  run_id:string
  turn_id:string
  chunks:{id:number; key:string; duration:number}[]
  seen:Set<string>
  done:boolean
  stopping:boolean
}

export function failure(status:number) {
  switch (status) {
    case 401: return '鉴权失败，请核对本机密钥。'
    case 402: return '计费失败，请核对余额和计费设置。'
    case 403: return '服务拒绝访问（403），请核对密钥、模型权限和访问策略。'
    case 429: return 'MOSS 请求受限（429），请稍后重试。'
    case 1013: return '请求受限，请稍后手动重试。'
    default: return '连接中断，请检查网络后重试。'
  }
}

// Never display the raw gateway response, which may contain account information.
export function gatewayFailure(status:number,body:string){
  const fallback=failure(status)
  try{
    const problem=JSON.parse(body)?.error
    if(!object(problem))return fallback
    const code=String(problem.code??'')
    const tag=/^\d{3,12}$/.test(code)?' · '+code:''
    const message=typeof problem.message==='string'?problem.message.toLowerCase():''
    if(status===429){
      if(code==='concurrency_limit_exceeded'||problem.type==='concurrency_limit_exceeded'||/concurr|session.*(active|running)|并发|会话数/.test(message))return 'MOSS 并发通话受限（429），请结束其他通话，等待服务释放会话后再试。'+tag
      if(code==='rate_limit_exceeded'||problem.type==='rate_limit_error')return 'MOSS 请求频率受限（429），请稍后重试。'+tag
      if(/quota|balance|额度|余额/.test(message))return 'MOSS 用量受限（429），请检查服务额度。'+tag
    }
    if(/missing bearer|missing api key/.test(message))return '网关未收到认证信息，请检查本机密钥配置。'+tag
    if(/invalid.*key|key.*(invalid|expired|revoked|not found|disabled|auth failed)|密钥无效|key 无效/.test(message))
      return '密钥未通过验证，请在平台检查是否有效。'+tag
    if(problem.type==='billing_error'||/balance|insufficient.credit/.test(message))return failure(402)+tag
    if(/model.*(denied|not allowed|access|permission)|no access.*model/.test(message))return '账号未获该模型访问权限。'+tag
    if(problem.type==='safety_guardrail_blocked'||/ip.*(whitelist|not allowed)/.test(message))return '平台访问策略阻止了本次请求。'+tag
    return fallback+tag
  }catch{return fallback}
}

const input = {format:'pcm16'}
const output = {format:'pcm16',sample_rate:48000}
function audioFormat(value:unknown,rate:number) {
  return object(value) && value.format==='pcm16' && value.sample_rate===rate &&
    value.channels===1 && (!value.framing || value.framing==='s16le')
}

// No transport or device acquisition in this state machine. A new instance owns
// one call, including its own timers, reply IDs, playback tokens and media gate.
export class LiveSession {
  phase: Phase = 'permission'
  private started = 0
  private muted = false
  private nextToken = 0
  private replies = new Map<string,Reply>()
  private pendingSpeech = new Set<string>()
  private retired = new Set<string>()
  private interrupted = new Set<string>()
  private context?: {reply:Reply; key:string}
  private deadline?: ReturnType<typeof setTimeout>
  private limit?: ReturnType<typeof setTimeout>
  private reason = ''
  private turns = new Map<string,string>()
  private sequence = 0
  private packetWindow = 0
  private packetCount = 0

  private companion?:Companion
  private voiceUntil=0
  constructor(readonly id:number, private minutes:Limit, private port:Port, private instructions:string,private speech='',private generate=false,mode?:ScreenMode,private history?:CallHistory,private style?:CallStyle) {
    if(!speech)this.companion=new Companion(id,port,mode,run=>{
      this.pendingSpeech.delete(run)
      this.interrupted.add(run)
      const reply=this.replies.get(run)
      if(reply)this.stop(reply)
      else this.retired.add(run)
    },instructions,history)
  }
  video(cmd:Extract<VoiceCommand,{type:'frame'}>,backlog:boolean){
    return this.phase==='active'&&!!this.companion?.frame(cmd,backlog)
  }
  share(mode:ScreenMode){return this.phase==='active'&&!!this.companion?.share(mode)}
  unshare(){this.companion?.unshare()}
  get narrating(){return Boolean(this.speech)}

  private transition(phase:Phase, message='', timeout=0) {
    clearTimeout(this.deadline)
    this.phase = phase
    if (timeout) this.deadline = setTimeout(() => this.expire(),timeout)
    this.port.show({id:this.id,type:'state',phase,message,started:this.started})
  }
  expire() {
    if (this.phase==='closing') this.finish(this.reason + ' · 用量回执未收到')
    else this.finish(this.phase==='permission' ? '麦克风授权超时，未连接。' : '等待服务回执超时，请重试。')
  }
  prepare() { this.transition('permission','',30000) }
  connecting() {
    if (this.phase==='permission') this.transition('connecting','',10000)
  }
  opened() {
    if (this.phase!=='connecting') return
    this.transition('attaching','',10000)
    this.port.send({action:'attach_session',memory_scope:'session'})
  }
  finish(message:string) {
    if (this.phase==='idle') return
    this.companion?.close(false)
    clearTimeout(this.limit)
    this.context=undefined
    this.replies.clear()
    this.pendingSpeech.clear()
    this.turns.clear()
    if(this.history)this.port.show({id:this.id,type:'memory',count:this.history.size})
    this.transition('idle',message)
    this.port.dispose()
  }
  close(reason='通话已结束',server=false) {
    if (this.phase==='idle' || this.phase==='closing') return
    if (!this.started) return this.finish('已取消连接。')
    clearTimeout(this.limit)
    this.reason=reason
    this.transition('closing','',5000)
    this.companion?.close(true)
    if (!server) this.port.send({action:'session.close'})
  }

  receive(action:string,p:unknown) {
    if (this.phase==='idle') return
    const d=object(p) ? p : {}
    if (action==='session.closed') {
      const video=object(d.usage)&&d.usage.video_duration_ms
      if(typeof video==='number'&&Number.isFinite(video)&&video>=0)this.port.show({type:'progress',kind:'video',id:this.id,ms:Math.round(video)})
      const ms=object(d.usage) && d.usage.audio_duration_ms
      const receipt=typeof ms==='number' && Number.isFinite(ms) && ms>=0 ?
        '服务端语音用量 ' + Math.ceil(ms/1000) + ' 秒' : '用量未知'
      return this.finish((this.reason || '服务端已结束通话')+' · '+receipt)
    }
    if (this.phase==='closing') return
    if (action==='session.closing') return this.close('服务端已结束通话',true)
    if (action==='voice_changed') {this.voiceUntil=0;return}
    if (action==='error' && Date.now()<this.voiceUntil) {
      // Only the voice request can fail here. Keep the call on the default voice.
      this.voiceUntil=0
      return this.port.show({id:this.id,type:'defaultVoice'})
    }
    if (action==='error') return this.finish('服务未接受请求，请核对账号权限和配置。')
    if (this.phase==='attaching' && action==='session_attached') {
      if (!isId(d.session_id) || d.memory_scope!=='session' || d.delegation!=='none') return this.finish('会话隔离未确认，已停止。')
      this.started=Date.now()
      this.limit=setTimeout(()=>this.close('已达到通话上限'),this.minutes*60000)
      this.transition('setting','',10000)
      const style=this.style
      if(style?.voice){
        this.voiceUntil=Date.now()+8000
        this.port.send({action:'change_voice',voice_name:style.voice})
      }
      return this.port.send({action:'session.update',session:{
        reply_language:'zh',scenario:{preset:'normal'},
        persona:{name:style?.name??'moss',prompt:style?.prompt??'你是陪用户聊游戏的中文语音搭子。语气简洁自然，尊重用户的情绪。'},
        ...(this.companion?this.companion.styled(style):{instructions:this.generate?
          '你是英雄联盟海克斯讲解员。只回答本次请求，严格遵循给定首选和卡牌效果。先说名称，接着用口语解释一个关键理由。':
          '只朗读应用提供的讲解，不主动对话。'})
      }})
    }
    if (this.phase==='setting' && action==='session.updated') {
      if (d.error!=='' || d.reply_language!=='zh') return this.finish('会话设置未生效，已停止。')
      this.transition('media','',10000)
      const extra=this.companion?.configured(d)
      return this.port.send({action:'media.configure',profile:'standard',playback:'client',input_audio:input,output_audio:output,...extra})
    }
    if (this.phase==='media' && action==='media.configured') {
      if (d.error || d.playback!=='client' || !audioFormat(d.input_audio,16000) || !audioFormat(d.output_audio,48000)) {
        return this.finish('音频格式协商失败，已停止。')
      }
      this.port.send({action:'mic_state',enabled:!this.speech})
      if (this.phase==='media') {
        if(this.history){
          this.port.show({id:this.id,type:'memory',count:this.history.size})
          this.history.restore(this.port)
        }
        this.companion?.ready(d.video)
        this.transition('active','',this.speech?55000:0)
        if(this.speech){
          const content=this.generate?{instructions:this.speech}:{speech:this.speech}
          this.port.send({action:'response.create',event_id:'review-'+this.id,response:{...content,interrupt:false}})
        }
      }
      return
    }
    if (this.phase!=='active') return
    this.companion?.receive(action,d)
    if (action==='input.speech.started' || action==='input.speech.stopped') {
      return this.port.show({id:this.id,type:'speech',active:action==='input.speech.started'})
    }
    const {run_id,turn_id,chunk_id} = d
    if (isId(run_id)) {
      if (action==='response.created' && !this.retired.has(run_id)) this.pendingSpeech.add(run_id)
      if (action==='response.ended' || action==='response.interrupted') this.pendingSpeech.delete(run_id)
    }
    if (/^input\.transcript\.(updated|done|revised)$/.test(action)) {
      if(action!=='input.transcript.updated'&&typeof d.text==='string'){
        const key=d.turn??d.turn_id
        this.history?.write(this.id,'user',isId(key)||Number.isSafeInteger(key)?String(key):'current',d.text)
      }
      return this.caption('me',d.turn??d.turn_id,d.text)
    }
    if (action==='response.interrupted') {
      if (isId(run_id)){
        this.interrupted.add(run_id)
        this.history?.write(this.id,'assistant',run_id,'')
      }
      this.caption('model',run_id,d.text ?? '')
    }
    if (action==='output.transcript.updated' || action==='output.transcript.done') {
      if (!isId(run_id) || !this.interrupted.has(run_id)) {
        if(isId(run_id)&&action==='output.transcript.done'&&typeof d.text==='string')this.history?.write(this.id,'assistant',run_id,d.text)
        this.caption('model',run_id,d.text)
      }
      return
    }
    if (action==='response.audio.context') this.context=undefined
    if (!isId(run_id) || this.retired.has(run_id)) return
    let reply=this.replies.get(run_id)
    if (!reply && action==='response.ended' && (d.status==='failed'||d.status==='aborted')) {
      if(this.speech)return this.close('讲解未生成，可改用本机播报。')
      this.retired.add(run_id)
      this.interrupted.add(run_id)
      return
    }
    if (!reply && isId(turn_id) && ['response.audio.started','response.audio.context','response.audio.done','response.audio.stop'].includes(action)) {
      this.pendingSpeech.delete(run_id)
      reply={local:++this.nextToken,run_id,turn_id,chunks:[],seen:new Set(),done:false,stopping:false}
      this.replies.set(run_id,reply)
    }
    if (!reply && action==='response.interrupted') this.retired.add(run_id)
    if (!reply || reply.stopping || (turn_id && turn_id!==reply.turn_id)) return
    if (action==='response.audio.stop' || action==='response.interrupted' ||
        (action==='response.ended' && ['failed','aborted'].includes(String(d.status)))) return this.stop(reply)
    if (action==='response.audio.context' && !reply.done && isId(chunk_id) && !reply.seen.has(chunk_id)) {
      this.context={reply,key:chunk_id}
    }
    if (action==='response.audio.done') {
      if(this.speech&&!reply.seen.size)return this.close('没有收到语音，可改用本机播报。')
      reply.done=true
      this.complete(reply)
    }
  }

  private caption(who:'me'|'model',key:unknown,text:unknown) {
    if (typeof text!=='string') return
    const internal=who+':'+(isId(key)?key:'current')
    if (!this.turns.has(internal)) this.turns.set(internal,String(++this.sequence))
    this.port.show({id:this.id,type:'caption',who,turn:this.turns.get(internal)!,text:text.slice(0,2000)})
  }

  binary(pcm:Uint8Array) {
    const context=this.context
    this.context=undefined
    if (this.phase!=='active' || !context) return
    const {reply:r,key}=context
    if (r.stopping || r.done || !this.replies.has(r.run_id)) return
    if (!pcm.length || pcm.length%2 || pcm.length>960000 || r.chunks.length>=512) {
      return this.finish('音频片段异常或播放积压，已停止。')
    }
    const chunk=++this.nextToken
    if(!r.seen.size)this.companion?.timing('audio',r.run_id)
    r.seen.add(key)
    r.chunks.push({id:chunk,key,duration:pcm.length/96})
    this.port.show({type:'audio',id:this.id,chunk,run:r.local,pcm})
  }
  private report(r:Reply,action:string,fields:Fields={}) {
    this.port.send({action,run_id:r.run_id,turn_id:r.turn_id,...fields})
  }
  private retire(r:Reply) {
    this.companion?.completed(r.run_id)
    this.replies.delete(r.run_id)
    this.retired.add(r.run_id)
  }
  private stop(r:Reply) {
    if (r.stopping) return
    r.stopping=true
    this.interrupted.add(r.run_id)
    this.history?.write(this.id,'assistant',r.run_id,'')
    if (this.context?.reply===r) this.context=undefined
    this.port.show({id:this.id,type:'stop',run:r.local})
  }
  private complete(r:Reply) {
    if (!r.stopping && r.done && !r.chunks.length) {
      this.report(r,'playback.completed')
      this.retire(r)
      if(this.speech)this.close('讲解已播完')
    }
  }
  control(cmd:VoiceCommand) {
    if (cmd.type==='prepare' || cmd.type==='forget'|| cmd.id!==this.id) return
    if (cmd.type==='failed') return this.finish('音频设备不可用，已停止。')
    if (cmd.type==='end' || cmd.type==='cancel') return this.close()
    if (this.phase!=='active') return
    if(this.speech && (cmd.type==='mic'||cmd.type==='mute'))return
    if(cmd.type==='unshare'){this.unshare();return}
    if(cmd.type==='offer'){this.companion?.observeOffer(cmd.hero,cmd.ids,cmd.ms,cmd.leaving);return}
    if(cmd.type==='fast'){this.companion?.fast(cmd.ids,cmd.manual,cmd.ticket);return}
    if(cmd.type==='board'){this.companion?.update({hero:cmd.hero,ids:cmd.ids},cmd.quick);return}
    if (cmd.type==='mic') {
      if (this.muted || cmd.pcm.length!==640) return
      const now=performance.now()
      if (now-this.packetWindow>=1000) {this.packetWindow=now;this.packetCount=0}
      if (++this.packetCount<=60) this.port.send(this.companion?.audio(cmd.pcm)??cmd.pcm)
    } else if (cmd.type==='mute') {
      this.muted=cmd.muted
      this.port.send({action:'mic_state',enabled:!cmd.muted})
    } else if (cmd.type==='cut') {
      this.companion?.clearPending()
      this.port.send({action:'response.cancel'})
      for (const run of this.pendingSpeech) {
        this.retired.add(run)
        this.interrupted.add(run)
      }
      this.pendingSpeech.clear()
      for (const reply of this.replies.values()) this.stop(reply)
    } else if (cmd.type==='played' || cmd.type==='stopped') {
      for (const r of this.replies.values()) {
        const head=r.chunks[0]
        if (cmd.type==='played' && head?.id===cmd.chunk) {
          this.companion?.timing('played',r.run_id)
          r.chunks.shift()
          this.report(r,'playback.chunk.completed',{chunk_id:head.key})
          this.complete(r)
          break
        }
        if (cmd.type==='stopped' && cmd.run===r.local && r.stopping) {
          this.report(r,'playback.stopped',{played_audio_ms:Math.min(cmd.partial,head?.duration ?? 0)})
          this.retire(r)
          if(this.speech)this.close('讲解已中断。')
          break
        }
      }
    }
  }
}
