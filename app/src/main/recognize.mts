import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {publicCards} from '../data/mayhem.mjs'
import {hasPack} from '../data/local.mjs'
import { library } from '../data/augments.mjs'
import { selfLabel } from '../data/hero101.mjs'
import type { ScanResult } from '../shared.js'

type Word=[number,string,number,number,number,number]
const normalized=(s:string)=>s.normalize('NFKC').replace(/\s/g,'').replaceAll('贈','赠').toLowerCase()
const loose=(s:string)=>normalized(s).replace(/[\p{P}]/gu,'')
const candidates=hasPack?library.all:publicCards
const exact=new Map(candidates.map(a=>[normalized(a.name),a.id]))
const fallback=new Map<string,number|null>()
for(const a of candidates) {
  const key=loose(a.name)
  fallback.set(key,fallback.has(key)?null:a.id)
}

// Preserve punctuation when it distinguishes two KIWI names. Never match a
// substring of a description or substitute a similar sounding card.
export function match(words:Word[],width:number,columns?:4|'offer'):ScanResult {
  const hits:{id:number;x:number;y:number;h:number}[]=[]
  let group:Word[]=[]
  function flush(){
    if(!group.length)return
    const [, ,x,y,,h]=group[0]
    const last=group.at(-1)!
    const name=group.map(w=>w[1]).join('')
    const id=exact.get(normalized(name))??fallback.get(loose(name))
    if(id!==undefined && id!==null) hits.push({id,x:(x+last[2]+last[4])/2,y:y+h/2,h})
    group=[]
  }
  for(const word of words){
    const prev=group.at(-1)
    if(prev && (word[0]!==prev[0] || word[2]-prev[2]-prev[4]>Math.max(word[5],prev[5])*(columns==='offer'?.65:1.25))) flush()
    group.push(word)
  }
  flush()
  if(columns==='offer'){
    const no={ids:[null,null,null] as ScanResult['ids']}
    const rows=new Set<string>()
    for(const a of hits){
      const row=hits.filter(b=>Math.abs(b.y-a.y)<Math.max(a.h,b.h)*.7).sort((a,b)=>a.x-b.x)
      if(![3,4].includes(row.length)||new Set(row.map(x=>x.id)).size!==row.length)continue
      const last=row.length-1,gap=(row[last].x-row[0].x)/last
      if(gap<width*.11||gap>width*.32||Math.abs(row[last].x+row[0].x-width)>.52*gap)continue
      if(row.some((x,i)=>Math.abs(x.x-row[0].x-i*gap)>.22*gap))continue
      rows.add(row.map(x=>x.id).join(','))
    }
    if(rows.size!==1)return no
    const ids=[...rows][0].split(',').map(Number)
    return ids.length===4?{...no,quartet:ids}:{ids:ids as ScanResult['ids']}
  }
  if(columns===4){
    // The live strip has four separate title cells. Never shift three matches
    // left when one of the cards is obscured.
    const quartet:(number|null)[]=[null,null,null,null]
    for(const hit of hits){
      const slot=Math.floor(hit.x*4/width)
      if(slot<0||slot>3||Math.abs(hit.x*4/width-slot-.5)>.39)continue
      if(quartet[slot]!==null||quartet.includes(hit.id))return {ids:[null,null,null],quartet:[null,null,null,null]}
      quartet[slot]=hit.id
    }
    return {ids:[null,null,null],quartet}
  }
  const aligned=hits.map(a=>hits.filter(b=>Math.abs(a.y-b.y)<Math.max(a.h,b.h)*.85))
    .filter(row=>row.length<=3 && new Set(row.map(a=>a.id)).size===row.length)
    .sort((a,b)=>b.length-a.length||b[0].h-a[0].h)[0]??[]
  aligned.sort((a,b)=>a.x-b.x)
  const ids:ScanResult['ids']=[null,null,null]
  if (aligned.length===3) {
    const [a,b,c]=aligned
    const gap=(c.x-a.x)/2
    if (gap>=width*.105 && Math.abs(b.x-a.x-gap)<gap*.38) return {ids:[a.id,b.id,c.id]}
    return {ids}
  }
  for (const a of aligned) {
    const slot=a.x<width*.395?0:a.x>width*.605?2:1
    if (ids[slot]!==null) return {ids:[null,null,null]}
    ids[slot]=a.id
  }
  const reference=aligned.at(-1)
  return reference?{ids,row:{y:reference.y,height:reference.h}}:{ids}
}

const failed=(error:ScanResult['error']):ScanResult=>({ids:[null,null,null],error})
export class Reader {
  private child?:ChildProcessWithoutNullStreams
  private pending?:{width:number;columns?:4|'offer';resolve:(value:ScanResult)=>void}
  private timer?:ReturnType<typeof setTimeout>
  stop(reason:ScanResult['error']='offline'){
    clearTimeout(this.timer)
    const child=this.child
    this.child=undefined
    child?.kill()
    this.pending?.resolve(failed(reason))
    this.pending=undefined
  }
  private open(){
    // Only static code is passed to PowerShell. Frame bytes use stdin.
    const command=readFileSync(new URL('../../data/recognize.ps1',import.meta.url),'utf8')
    const child=spawn(join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,stdio:'pipe'})
    this.child=child
    const close=()=>{if(this.child===child)this.stop()}
    child.on('error',close).on('exit',close)
    child.stdin.on('error',close)
    child.stderr.resume()
    createInterface({input:child.stdout}).on('line',line=>{
      if(this.child!==child || !this.pending)return
      if(line==='language')return this.stop('language')
      try{
        const words:Word[]=JSON.parse(line)
        const result=match(words,this.pending.width,this.pending.columns)
        const lines=new Map<number,string>()
        for(const [i,w] of words)lines.set(i,(lines.get(i)??'')+w)
        result.self=selfLabel([...lines.values()])
        clearTimeout(this.timer)
        this.pending.resolve(result)
        this.pending=undefined
        this.timer=setTimeout(()=>this.stop(),15000)
      }catch{close()}
    })
    return child
  }
  async scan(w:number,h:number,pixels:Uint8Array,columns?:4|'offer'):Promise<ScanResult>{
    if (!Number.isInteger(w)||!Number.isInteger(h)||w<20||h<20||w>2560||h>1600||
        !(pixels instanceof Uint8Array)||pixels.length!==w*h||this.pending)return failed('invalid')
    const child=this.child??this.open()
    clearTimeout(this.timer)
    return new Promise(resolve=>{
      this.pending={width:w,resolve,columns}
      this.timer=setTimeout(()=>this.stop(),10000)
      const header=Buffer.alloc(8)
      header.writeInt32LE(w,0)
      header.writeInt32LE(h,4)
      child.stdin.write(header)
      child.stdin.write(pixels)
    })
  }
}
