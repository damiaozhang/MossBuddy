import {execFile} from 'node:child_process'
import {failure,gatewayFailure} from './protocol.mjs'
import type {VoiceChoice} from '../settings.js'

export const api='https://api.moss.cn/v1'
export type Fetcher=(url:string,init:RequestInit)=>Promise<Response>

// Accept what people actually paste: surrounding blanks, quotes, a Bearer prefix.
export function cleanKey(value:unknown){
  if(typeof value!=='string'||value.length>2000)return ''
  const key=value.trim().replace(/^Bearer\s+/i,'').replace(/^(["'])(.*)\1$/,'$2').trim()
  return /^[A-Za-z0-9._~+/=-]{12,512}$/.test(key)?key:''
}

export type Check={state:'ok'|'rejected'|'limited'|'offline';message:string}
// Listing models opens no session and uploads no media.
export async function checkKey(key:string,fetcher:Fetcher=fetch):Promise<Check>{
  let response:Response,body=''
  try{
    response=await fetcher(api+'/models',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(10000),redirect:'error'})
    body=(await response.text()).slice(0,65536)
  }catch{return {state:'offline',message:'连不上 MOSS 平台，请检查网络。'}}
  if(response.ok)return {state:'ok',message:'验证通过，可以开始通话。'}
  const message=gatewayFailure(response.status,body)
  return {state:response.status===401||response.status===403?'rejected':'limited',
    message:message===failure(0)?'MOSS 平台暂时无法验证（'+response.status+'）。':message}
}

const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const genders:Record<string,string>={female:'女声',male:'男声',neutral:'中性'}
export class VoiceCatalog {
  private previews=new Map<string,string>()
  constructor(private fetcher:Fetcher=fetch){}
  async list(key:string):Promise<{ok:boolean;message:string;list:VoiceChoice[]}>{
    try{
      const response=await this.fetcher(api+'/audio/voices/public?limit=150&language=zh-CN',
        {headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(12000),redirect:'error'})
      if(!response.ok)return {ok:false,message:gatewayFailure(response.status,(await response.text()).slice(0,8192)),list:[]}
      const {data}=await response.json() as {data?:unknown}
      const list:VoiceChoice[]=[]
      this.previews.clear()
      for(const row of Array.isArray(data)?data:[]){
        if(!object(row)||typeof row.id!=='string'||!/^[\w-]{1,128}$/.test(row.id)||typeof row.name!=='string')continue
        const tags=Array.isArray(row.tags)?row.tags.filter(t=>typeof t==='string').slice(0,3):[]
        const url=object(row.display_assets)&&row.display_assets.preview_audio_url||row.preview_audio_url
        const preview=typeof url==='string'&&url.startsWith('https://')
        if(preview)this.previews.set(row.id,url)
        list.push({id:row.id,name:row.name.replace(/\p{C}/gu,'').slice(0,60),detail:[genders[String(row.gender)],...tags].filter(Boolean).join(' · ').slice(0,80),preview})
      }
      return {ok:true,message:list.length?'':'平台没有返回可用音色。',list}
    }catch{return {ok:false,message:'音色列表加载失败，请检查网络后重试。',list:[]}}
  }
  clear(){ this.previews.clear() }
  // The signed sample link carries no credential, so none is attached.
  async preview(id:unknown){
    const url=typeof id==='string'?this.previews.get(id):undefined
    if(!url)return null
    try{
      const response=await this.fetcher(url,{signal:AbortSignal.timeout(12000),redirect:'error',credentials:'omit'})
      if(!response.ok||Number(response.headers.get('content-length'))>8e6)return null
      const reader=response.body?.getReader()
      if(!reader)return null
      const chunks:Uint8Array[]=[]
      let size=0
      for(;;){
        const {value,done}=await reader.read()
        if(done)break
        size+=value.byteLength
        if(size>8e6){await reader.cancel();return null}
        chunks.push(value)
      }
      return size?new Uint8Array(Buffer.concat(chunks,size)):null
    }catch{return null}
  }
}

// Windows Credential Manager, through the packaged helper. The key travels over
// stdin so it never appears in a command line, a file or a log.
export class Vault {
  constructor(private helper?:string){}
  get persistent(){return !!this.helper}
  private run(mode:'--store'|'--forget',input=''){
    return new Promise<boolean>(resolve=>{
      const child=execFile(this.helper!,[mode],{timeout:15000,windowsHide:true},error=>resolve(!error))
      child.stdin?.on('error',()=>{})
      child.stdin?.end(input)
    })
  }
  save(key:string){return this.helper?this.run('--store',key):Promise.resolve(true)}
  forget(){return this.helper?this.run('--forget'):Promise.resolve(true)}
}
