import {readFileSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

// User-owned packs are read in place and never copied into dist or the application bundle.
const base=process.env.MOSSBUDDY_DATA_DIR || fileURLToPath(new URL('../../../../local-data/',import.meta.url))
export const dataFile=(name:string)=>join(base,name)
const names=['hero101','kiwi','qq101','builds101','match'] as const
type PackName=typeof names[number]
type Snapshot=Record<PackName,any>
function load():Snapshot|undefined{
  try{
    const result={} as Snapshot
    for(const name of names){
      const path=dataFile(name+'.json')
      const stat=statSync(path)
      if(!stat.isFile()||stat.size>16*1024*1024)return
      result[name]=JSON.parse(readFileSync(path,'utf8'))
    }
    const {hero101:h,kiwi:k,qq101:q,match:m,builds101:b}=result
    if(h.version!=='16.24'||h.date!=='2026-12-18'||h.heroes.length!==173||k.mode!=='KIWI'||
      k.version!==h.version||q.version!==h.version||b.version!==h.version||m.source.version!==h.version||
      m.source.mode!=='normal'||q.rows.length!==235||!Array.isArray(k.unmatched))return
    k.all=k.all.filter((x:{name:string})=>x.name.trim())
    if(k.all.length!==243)return
    const namesById=new Map(k.all.map((x:any)=>[x.id,x.name]))
    if(namesById.size!==243||new Set(namesById.values()).size!==243||
      new Set(k.all.map((x:any)=>x.communityId).filter(Boolean)).size!==223||
      k.all.some((x:any)=>!x.name.trim()||!x.effect)||new Set(q.rows.map((x:any)=>x.id)).size!==235||
      q.rows.some((x:any,i:number)=>x.rank!==i+1||namesById.get(x.id)!==x.name||
        x.recommended.some((id:number)=>!q.heroes[id])||![x.reliable,x.winRate,x.pickRate].every(Number.isFinite)))return
    for(const hero of h.heroes){
      const id=hero.id,kit=m.rosters[id]
      if(!h.stats[id]||hero.feature.length!==304||!b.rows[id].core.length||!b.rows[id].boots.length||
        !kit.qq[255]||!kit.core.length||!Array.isArray(kit.special)||
        ['all','casual','mid','high'].some(band=>!m.bands[band][id].base))return
      for(const route of kit.core) if(route.ids.some((item:number)=>!m.items[item]?.name))return
      if(kit.special.some((r:{id:number})=>!m.items[r.id]?.name))return
    }
    return result
  }catch{return}
}
const pack=load()
export const hasPack=!!pack
export function data<T>(name:PackName,empty:T):T{return pack?.[name]??empty}
