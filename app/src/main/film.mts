import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process'
import {createInterface} from 'node:readline'
import {isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import {openSync,readSync,closeSync,statSync} from 'node:fs'
import {Reader} from './recognize.mjs'
import type {FilmEvent,BoardIDs} from '../shared.js'

export function recordingFile(path:string){
  const local=process.platform==='win32'?/^[a-z]:[\\/][^:]+$/i.test(path):isAbsolute(path)&&!path.startsWith('//')
  if(!local||!/\.(?:mp4|m4s|mov|mkv|webm)$/i.test(path))return false
  try{
    if(!statSync(path).isFile())return false
    const fd=openSync(path,'r'),header=Buffer.alloc(12)
    try{readSync(fd,header)}finally{closeSync(fd)}
    return header.readUInt32BE(0)===0x1a45dfa3||['ftyp','styp','moov'].includes(header.toString('ascii',4,8))
  }catch{return false}
}

type Shot={kind:'shot';columns?:number;at:number;image:string;variants:[number,number,string][]}
const errors:Record<string,string>={
  layout:'请导入 16∶9 横屏录像，至少 640 × 360。',
  decode:'无法完整解码，请检查文件或换用带视频轨的完整 MP4。',
  python:'需要本机 Python 3 和 OpenCV。可先使用回放截图。',
  language:'需要安装 Windows 简体中文 OCR。'
}

function startWorker(){
  const script=fileURLToPath(new URL('../../data/replay.py',import.meta.url))
  return spawn('python.exe',['-I','-u',script],{
    windowsHide:true,stdio:'pipe',env:{...process.env,OPENCV_FFMPEG_CAPTURE_OPTIONS:'protocol_whitelist;file'}
  })
}

export class FilmReader {
  constructor(private start:()=>ChildProcessWithoutNullStreams=startWorker,private timeoutMs=45000){}
  private child?:ChildProcessWithoutNullStreams
  private ocr=new Reader()
  private timer?:ReturnType<typeof setTimeout>
  stop(){
    clearTimeout(this.timer)
    const proc=this.child
    this.child=undefined
    proc?.kill()
    this.ocr.stop()
  }
  async read(path:string,send:(result:FilmEvent)=>void){
    this.stop()
    if(!recordingFile(path))return send({kind:'error',message:errors.decode})
    let child:ChildProcessWithoutNullStreams
    try{child=this.child=this.start()}
    catch{return send({kind:'error',message:errors.python})}
    child.stderr.resume()
    child.stdin.on('error',()=>{})
    let failure=errors.python
    const finish=(event:FilmEvent)=>{
      if(this.child===child){this.stop();send(event)}
    }
    const heartbeat=()=>{
      clearTimeout(this.timer)
      this.timer=setTimeout(()=>finish({kind:'error',message:'解码超过 45 秒没有进展，已停止。'}),this.timeoutMs)
    }
    heartbeat()
    child.on('error',()=>finish({kind:'error',message:failure}))
    child.stdin.end(JSON.stringify(path)+'\n')
    let last='',time=-Infinity,shots=0
    try{
      for await(const line of createInterface({input:child.stdout})){
        if(this.child!==child)return
        heartbeat()
        const evt:Exclude<FilmEvent,{kind:'shot'}>|Shot=JSON.parse(line)
        failure=errors.decode
        if(evt.kind==='error')return finish({kind:'error',message:errors[evt.message]??failure})
        if(evt.kind==='done')return finish(evt)
        if(evt.kind!=='shot'){send(evt);continue}
        let ids:BoardIDs|undefined
        for(const [w,h,raw] of evt.variants){
          const res=await this.ocr.scan(w,h,Buffer.from(raw,'base64'),evt.columns===4?4:undefined)
          if(this.child!==child)return
          if(res.error)return finish({kind:'error',message:errors[res.error]??'本机文字识别失败。'})
          const found=evt.columns===4?res.quartet:res.ids
          if(!found||found.includes(null))continue
          ids=found as BoardIDs
          break
        }
        if(!ids)continue
        const key=ids.join('/')
        if(last===key && evt.at-time<45)continue
        last=key
        time=evt.at
        if(++shots>120)return finish({kind:'error',message:'已到 120 组上限，请分段复盘。'})
        send({kind:'shot',at:evt.at,image:evt.image,ids})
      }
    }catch{/* Error details may contain local paths. */}
    finish({kind:'error',message:failure})
  }
}
