import {spawn,type ChildProcess} from 'node:child_process'
import {join} from 'node:path'
import {byId} from '../data/augments.mjs'
import {explain,windowComparison,windowRequest} from '../data/hero101.mjs'
import type {LiveController} from './live.mjs'

// Text never becomes PowerShell source. Smoke mode renders to a memory stream.
const synthesis=`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$s=[System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
  $v=$s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'zh-CN' } | Select-Object -First 1
  if (!$v) {exit 2}
  $s.SelectVoice($v.VoiceInfo.Name)
  $s.Rate=2
  if ($env:MOSS_LOCAL_DRY_RUN -eq '1') {
    $buffer=[IO.MemoryStream]::new()
    $s.SetOutputToWaveStream($buffer)
  } else { $s.SetOutputToDefaultAudioDevice() }
  $line=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()))
  $s.Speak($line)
  if ($buffer -and $buffer.Length -le 44) {exit 3}
} finally { $s.Dispose() }
`

export class Narrator{
  private child?:ChildProcess
  private timeout?:ReturnType<typeof setTimeout>
  private source:'image'|'replay'|'compare'|null=null
  private remaining=0
  private seq=0
  get scope(){return this.source}
  set scope(value:'image'|'replay'|'compare'|null){
    this.remaining=0
    this.stop()
    this.source=value
  }
  authorize(limit:unknown){
    if(!this.scope||this.scope==='compare'||!this.voice.available||this.voice.busy||this.child||!(limit===1||limit===3||limit===5))return false
    this.remaining=limit
    return true
  }
  authorizeWindow(limit:unknown,consent:unknown){
    if(this.scope!=='compare'||consent!==true||!this.voice.available||this.voice.busy||this.child||
      !(limit===1||limit===3||limit===5||limit===12))return false
    this.remaining=limit
    return true
  }
  guide(pick:unknown){
    if(this.scope!=='compare'||!this.remaining||this.voice.busy||this.child)return null
    const request=windowRequest(pick,byId)
    if(!request)return null
    this.remaining--
    return {id:this.voice.narrate(request.text,request.generate),remaining:this.remaining}
  }
  constructor(private voice:LiveController,private notice:(s:string,id:number)=>void,private smoke:boolean){}
  stop(revoke=false){
    if(revoke)this.remaining=0
    clearTimeout(this.timeout)
    const child=this.child
    this.child=undefined
    child?.kill()
    if(this.voice.narrating)this.voice.abort()
  }
  explain(pick:unknown){
    if(this.scope==='compare')return windowComparison(pick,byId)
    return this.scope?explain(pick,byId):null
  }
  say(pick:unknown,mode:unknown,consent:unknown,brief=false){
    if(this.scope==='compare')return 0
    const result=this.explain(pick)
    if(consent!==true||!result||(result.slot===undefined&&!result.close)||this.voice.busy||this.child)return 0
    const text=brief&&result.brief?result.brief:result.text
    if(mode==='moss'){
      if(!this.remaining)return 0
      this.remaining--
      return this.voice.narrate(text)
    }
    if(mode!=='local')return 0
    const child=spawn(join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',synthesis],{
        env:{...process.env,MOSS_LOCAL_DRY_RUN:this.smoke?'1':'0'},windowsHide:true,stdio:['pipe','ignore','ignore']
      })
    const id=--this.seq
    this.child=child
    const finish=(ok:boolean)=>{
      if(this.child!==child)return
      this.stop()
      this.notice(ok?'本机讲解已播完':'本机播报失败，请检查普通话语音包和音频设备。',id)
    }
    child.on('error',()=>finish(false))
    child.on('exit',code=>finish(code===0))
    child.stdin.on('error',()=>finish(false))
    child.stdin.end(Buffer.from(text).toString('base64'))
    this.timeout=setTimeout(()=>finish(false),30000)
    return id
  }
}
