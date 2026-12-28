import {redact} from '../privacy.js'
import {mkdirSync,openSync,writeSync,closeSync,writeFileSync,statfsSync,unlinkSync,renameSync} from 'node:fs'
import type {VoiceEvent} from '../voice.js'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

function stem(){
  const now=new Date()
  return 'MossBuddy-'+new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','-')+'-'+randomUUID().slice(0,6)
}
export class RecordingFiles{
  private base=''
  private labels=new Map<string,string>()
  private nextSave?:ReturnType<typeof setTimeout>
  private first=''
  private segments=0
  private transcript=false
  private notify?:(ok:boolean,done:boolean)=>void
  beginCall(keep:boolean,notify:(ok:boolean,done:boolean)=>void){
    this.endCall()
    this.base=stem()
    this.segments=0
    this.first=new Date().toLocaleString('zh-CN',{hour12:false})
    this.transcript=keep
    this.notify=notify
    if(keep)this.flush(false)
    return this.base
  }
  caption(e:Extract<VoiceEvent,{type:'caption'}>){
    if(!this.transcript)return
    const key=e.who+e.turn
    const time=this.labels.get(key)?.slice(0,8)??new Date().toTimeString().slice(0,8)
    if(!e.text.trim())this.labels.delete(key)
    else this.labels.set(key,time+'  '+(e.who==='me'?'我':'MOSS-Live')+'　'+redact(e.text.trim()))
    this.nextSave??=setTimeout(()=>this.flush(false),1800)
  }
  private flush(done:boolean){
    clearTimeout(this.nextSave)
    this.nextSave=undefined
    if(!this.transcript)return
    const file=join(this.directory,this.base+'.txt')
    const body=[...this.labels.values()].join('\n\n')||'暂未收到通话字幕。'
    try{
      mkdirSync(this.directory,{recursive:true})
      writeFileSync(file+'.tmp','\ufeffMOSS-Live  ·  '+this.first+'\n\n'+body+'\n')
      renameSync(file+'.tmp',file)
      this.notify?.(true,done)
    }catch{this.notify?.(false,done)}
  }
  endCall(){
    this.flush(true)
    this.transcript=false
    this.labels.clear()
    this.notify=undefined
    this.base=''
  }
  private active?:{id:string;fd:number;file:string;bytes:number;error:boolean;began:number;duration?:number}
  latest=''
  constructor(public directory:string){}
  get busy(){return !!this.active}
  private space(){
    const {bsize,bavail}=statfsSync(this.directory)
    return bsize*bavail>128*1024*1024
  }
  start(){
    if(this.active)return ''
    try{
      mkdirSync(this.directory,{recursive:true})
      if(!this.space())return ''
      const name=this.base?this.base+(this.segments++?'-'+this.segments:''):stem()
      const file=join(this.directory,name+'.webm')
      const id=randomUUID()
      this.active={file,id,fd:openSync(file,'wx'),bytes:0,error:false,began:performance.now()}
      return id
    }catch{return ''}
  }
  append(id:string,chunk:unknown){
    const r=this.active
    if(!r||r.id!==id||r.error)return false
    if(!(chunk instanceof Uint8Array)||!chunk.length||chunk.length>16*1024*1024){r.error=true;return false}
    try{
      let bytes:Uint8Array=chunk
      if(!r.bytes){
        // Chromium's streaming WebM has no Duration. Reserve it once, only for
        // the known open-ended Segment and millisecond TimecodeScale layout.
        const data=Buffer.from(chunk.buffer,chunk.byteOffset,chunk.byteLength)
        if(data.readUInt32BE(0)!==0x1a45dfa3)throw Error()
        const i=data.indexOf(Buffer.from('1853806701ffffffffffffff1549a966992ad7b1830f42404d80864368726f6d655741864368726f6d65','hex'))
        if(i>=0&&i<100){
          const at=i+42
          const field=Buffer.alloc(11)
          field.writeUIntBE(0x448988,0,3)
          data[i+16]=0xa4
          field.writeDoubleBE(1,3)
          bytes=Buffer.concat([data.subarray(0,at),field,data.subarray(at)])
          r.duration=at+3
        }
      }
      if(!this.space())throw Error()
      let off=0
      while(off<bytes.length){
        const n=writeSync(r.fd,bytes,off,bytes.length-off)
        if(!n)throw Error()
        off+=n
      }
      r.bytes+=off
      return true
    }catch{r.error=true;return false}
  }
  finish(id?:string){
    const r=this.active
    if(!r||id!==undefined&&id!==r.id)return false
    this.active=undefined
    try{
      try{
        if(r.duration&&r.bytes>r.duration+8){
          const duration=Buffer.alloc(8)
          duration.writeDoubleBE(Math.max(1,performance.now()-r.began))
          if(writeSync(r.fd,duration,0,8,r.duration)!==8)r.error=true
        }
      }finally{closeSync(r.fd)}
      if(!r.bytes){unlinkSync(r.file);return false}
      this.latest=r.file
      return !r.error
    }catch{return false}
  }
  notes(text:unknown){
    if(typeof text!=='string'||!text.trim()||text.length>1_000_000)return false
    try{
      mkdirSync(this.directory,{recursive:true})
      const file=join(this.directory,stem()+'-通话.txt')
      writeFileSync(file,'\ufeff'+redact(text),{flag:'wx'})
      this.latest=file
      return true
    }catch{return false}
  }
}
