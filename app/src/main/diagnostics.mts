import {redact} from '../privacy.js'
import {appendFileSync, mkdirSync, readdirSync, unlinkSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {fields} from '../diagnostics.js'
import {heroStat} from '../data/hero101.mjs'
import {byId,library} from '../data/augments.mjs'
import type {VoiceEvent} from '../voice.js'

function local(date:Date){
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,-1).replace('T',' ')
}
const ownLog=/^MossBuddy-\d{8}-\d{9}-[a-f0-9]{8}\.log$/
export function reason(message:string){
  const known=['鉴权失败','计费失败','403','请求受限','网关未收到认证信息','密钥未通过验证','模型访问权限','访问策略',
    '并发通话受限','请求频率受限','用量受限','麦克风授权超时','超时','连接中断','已断开','格式协商失败','讲解已中断','讲解已播完','用量回执未收到','音频片段异常',
    '讲解未生成','没有收到语音','音频设备不可用','已停止','通话已结束','用量未知','服务端已结束','已取消连接']
  return known.find(label=>message.includes(label))??'其他'
}
export class RunLog{
  readonly started=Date.now()
  readonly name='MossBuddy-'+local(new Date(this.started)).replace(/[-:.]/g,'').replace(' ','-')+'-'+randomUUID().slice(0,8)+'.log'
  readonly path:string
  count=0
  lastMark=0
  ok=false
  private bytes=0
  private connectedAt=0
  private firstAudio=false
  private stopped=0
  private callFile=''
  beginArchive(folder:string,base:string){
    this.callFile=''
    try{
      mkdirSync(folder,{recursive:true})
      const path=join(folder,base+'.log')
      writeFileSync(path,'',{flag:'wx'})
      this.callFile=path
    }catch{this.record('同名通话日志创建失败')}
  }
  endArchive(){this.callFile=''}
  constructor(dir:string,private onFailure:()=>void=()=>{}){
    this.path=join(dir,this.name)
    try{
      mkdirSync(dir,{recursive:true})
      writeFileSync(this.path,'',{flag:'wx'})
      this.ok=true
      const old=readdirSync(dir).filter(f=>f!==this.name&&ownLog.test(f)).sort().reverse().slice(19)
      for(const name of old)try{unlinkSync(join(dir,name))}catch{/* Another instance may have it open. */}
    }catch{/* A logging failure must never block the app. */}
  }
  // Main-process constants and whitelisted scalar metadata only. Never pass
  // raw renderer objects, exception strings, file names or protocol bodies.
  record(event:string,metadata:Record<string,string|number|boolean>={}){
    if(!this.ok)return
    const now=new Date()
    const line=redact(JSON.stringify({时间:local(now),启动后毫秒:now.getTime()-this.started,事件:event,...metadata}))+'\r\n'
    try{
      if((this.bytes+=Buffer.byteLength(line))>4*1024*1024)throw Error()
      appendFileSync(this.path,line)
      if(this.callFile)try{appendFileSync(this.callFile,line)}catch{this.callFile=''}
    }catch{this.ok=false;this.onFailure()}
  }
  mark(){
    if(!this.ok)return
    this.lastMark=Date.now()-this.started
    this.record('手动标记',{编号:++this.count})
  }
  renderer(kind:unknown,values:unknown){
    if(typeof kind!=='string'||!Object.hasOwn(fields,kind)||!Array.isArray(values))return
    const labels=fields[kind as keyof typeof fields]
    if(values.length!==labels.length||!values.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=86400000))return
    if(kind==='四选一结果'){
      const id=values[0]
      const hero=library.roster.find(h=>h.id===id)
      const names=values.slice(1,5).map(n=>byId.get(n)?.name)
      if(!hero||names.some(x=>!x)||values[5]>4)return
      values=[hero.name,...names,['第一张','第二张','第三张','第四张','无明确位置'][values[5]],values[6],values[7]]
    }else if(kind==='识别结果'){
      const id=values[0]
      const hero=library.roster.find(h=>h.id===id)
      const names=values.slice(1,4).map(n=>byId.get(n)?.name)
      if(!hero||names.some(x=>!x)||values[4]>3)return
      values=[hero.name,...names,['左','中','右','无明确位置'][values[4]],values[5],values[6]]
    }
    const safe=values as Array<string|number>
    this.record(kind,Object.fromEntries(labels.map((label,i)=>[label,safe[i]])))
  }
  voice(evt:VoiceEvent){
    if(evt.type==='offer')this.record('自动选牌',{会话:evt.id,英雄:library.roster.find(h=>h.id===evt.hero)?.name??'待确认',
      牌面:evt.ids.map(n=>byId.get(n)?.name).join(' / '),张数:evt.ids.length,识别毫秒:evt.ms})
    if(evt.type==='answerTime')this.record('海斗直答',{会话:evt.id,问题:evt.kind,阶段:evt.step,请求后毫秒:evt.ms,说完后毫秒:evt.sinceStop})
    if(evt.type==='speech')this.stopped=evt.active?0:Date.now()
    if(evt.type==='audio'&&this.stopped){
      this.record('本轮首音',{会话:evt.id,说完后毫秒:Date.now()-this.stopped})
      this.stopped=0
    }
    if(evt.type==='features')this.record('通话能力',{本地工具:evt.tools,申请共享:evt.requested,视频:!!evt.video,帧率:evt.video?.fps??0})
    if(evt.type==='shared'&&(evt.frames<=1||evt.frames%180===0))this.record('共享画面',{已发帧数:evt.frames})
    if(evt.type==='memory')this.record('续聊上下文',{会话:evt.id,条数:evt.count})
    if(evt.type==='progress')this.record(({confirmed:'云端接收本地识别',queued:'等用户说完再报',audio:'主动讲解首音',played:'主动讲解首段播放完成',video:'服务端视频用量'})[evt.kind],{会话:evt.id,毫秒:evt.ms})
    if(evt.type==='knowledge'){
      const positions=evt.count===4?['第一张','第二张','第三张','第四张']:['左','中','右']
      const card=evt.card===undefined?undefined:byId.get(evt.card)
      const hero=library.roster.find(h=>h.id===evt.hero)
      const stat=evt.basis==='overall'?card?.qq&&{样本:card.qq.sample,可靠收益:card.qq.reliable}:
        hero&&card&&heroStat(hero.id,card.id)
      this.record('海克斯资料',{操作:evt.kind,数量:evt.count,会话:evt.id,
        ...(evt.choice!==undefined?{推荐:positions[evt.choice],依据:evt.basis??''}:{}),
        ...(card?{版本:library.qq.version,英雄:hero?.name??'未确认',卡名:card.name,...stat}:{}),
        ...(evt.slot!==undefined?{短报:positions[evt.slot]}:{})})
    }
    if(evt.type==='state'){
      if(evt.phase==='connecting'){this.firstAudio=false;this.stopped=0;this.connectedAt=Date.now()}
      const secs=evt.message.match(/服务端语音用量 (\d{1,5}) 秒/)
      this.record('语音状态',{会话:evt.id,阶段:evt.phase,...(evt.phase==='idle'?{结果:reason(evt.message)}:{}),
        ...(secs?{服务端秒数:Number(secs[1])}:{})})
    }else if(evt.type==='audio'&&!this.firstAudio){
      this.firstAudio=true
      this.record('收到首段音频',{会话:evt.id,连接至首音毫秒:Date.now()-this.connectedAt})
    }
  }
}
