import {readFileSync,statSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {byId,library} from './augments.mjs'
import type {Game,Style} from './match.mjs'

const paths={ap:'AP',on_hit:'攻速特效',bruiser:'战士',ad:'AD',tank:'坦克',crit:'暴击',lethality:'穿甲',hybrid:'混合',utility:'辅助'}
type Path=keyof typeof paths
const styles:Record<Style,Path[]>={自动:[],AP:['ap'],AD:['ad','lethality','bruiser','crit','on_hit'],坦克:['tank'],攻速:['on_hit'],暴击:['crit'],辅助:['utility']}
// Rates are integer basis points. Keep cohorts separate, even if two sources return identical samples.
type Rate=[samples:number,win:number]
type ItemRow=[ids:number[],...Rate]
type Route={path:Path;core:ItemRow;starts:ItemRow[];boots:ItemRow[];later:ItemRow[]}
type Profile={
  hero:Rate
  rounds:Record<number,[...Rate,pick:number]>[]
  pairs:[a:number,b:number,...Rate][]
  links:[augment:number,item:number,delta:number,...Rate][]
  routes:Route[]
}
type Cache={schema:number;patch:string;date:string;version:string;source:string;heroes:Record<number,Profile>;checksum:string}
type Items=Record<number,{name:string;core:boolean}>
const count=(n:number)=>Number.isSafeInteger(n)&&n>0
const rate=(n:number,w:number)=>count(n)&&Number.isInteger(w)&&w>=0&&w<=10000
const validCard=(id:number)=>count(id)&&byId.has(id)
export function parseVeyra(text:string,items:Items){
  const cache:Cache=JSON.parse(text)
  if(cache.schema!==1||cache.patch!==library.version||cache.source!=='https://lolveyra.cn/'||
    typeof cache.date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(cache.date)||!/^([a-f0-9]{64})$/.test(cache.version)||
    Object.keys(cache.heroes).length!==library.roster.length||
    createHash('sha256').update(JSON.stringify(cache.heroes)).digest('hex')!==cache.checksum)throw Error('Invalid Veyra snapshot')
  const item=(i:number)=>count(i)&&!!items[i]
  const row=([ids,n,w]:ItemRow)=>Array.isArray(ids)&&ids.length>0&&ids.length<=6&&ids.every(item)&&rate(n,w)
  for(const {id} of library.roster){
    const h=cache.heroes[id]
    if(!rate(...h.hero)||h.rounds.length!==5||!h.rounds.every(t=>Object.keys(t).length>0&&Object.entries(t)
      .every(([key,[n,w,p]])=>validCard(+key)&&rate(n,w)&&rate(n,p)))||
      !h.pairs.every(([a,b,n,w])=>a!==b&&validCard(a)&&validCard(b)&&rate(n,w))||
      !h.links.every(([a,i,d,n,w])=>validCard(a)&&item(i)&&Number.isInteger(d)&&Math.abs(d)<=10000&&rate(n,w))||
      !h.routes.length||!h.routes.every(r=>typeof r.path==='string'&&Object.hasOwn(paths,r.path)&&row(r.core)&&
        r.core[0].length===3&&new Set(r.core[0]).size===3&&r.core[0].every(i=>items[i].core)&&
        r.starts.every(row)&&r.boots.every(row)&&r.later.every(row)))throw Error('Invalid Veyra hero '+id)
  }
  return cache
}
export function loadVeyra(items:Items,path:string|URL=process.env.MOSSBUDDY_VEYRA??new URL('../../../../../Veyra.local.json',import.meta.url)){
  try{
    const file=statSync(path)
    if(!file.isFile()||file.size>12*1024*1024)return
    return parseVeyra(readFileSync(path,'utf8'),items)
  }catch{return undefined}
}

const card=(id:number)=>byId.get(id)!.name
const stats=(n:number,w:number)=>({样本:n,胜率:w/100})
function pairs(h:Profile){
  return h.pairs.filter(([,,n])=>n>=Math.max(1000,h.hero[0]*.001))
}
export function pairQuery(v:Cache,hero:number,ids:number[]){
  if(ids.length!==2)return
  const match=pairs(v.heroes[hero]).find(([a,b])=>ids.includes(a)&&ids.includes(b))
  if(match)return {组合:ids.map(card),...stats(match[2],match[3]),说明:'假设两张共同持有，仅查全轮组合，不能作为二选一依据。'}
}
export function profile(v:Cache,id:number){
  const h=v.heroes[id]
  return {日期:v.date,...stats(...h.hero),全轮共同持有:pairs(h).slice(0,3).map(([a,b,n,w])=>({组合:[card(a),card(b)],...stats(n,w)}))}
}
export function augment(v:Cache,g:Game,id:number){
  const h=v.heroes[g.hero],r=h.rounds[g.stage]?.[id]
  const together=pairs(h).filter(([a,b])=>a===id&&g.picked.includes(b)||b===id&&g.picked.includes(a))
  return {
    Veyra单卡:r?{...stats(r[0],r[1]),选取率:r[2]/100,样本偏少:r[0]<Math.max(1000,h.hero[0]*(g.stage ? .0025 : .01))||undefined}:undefined,
    Veyra双卡:together.length?together.map(([a,b,n,w])=>({与已选:card(id===a?b:a),...stats(n,w)})):undefined
  }
}
export function buildStats(v:Cache,g:Game,items:Items,query?:number){
  const h=v.heroes[g.hero],owned=g.items.filter(i=>items[i].core),allowed=styles[g.style]
  const names=(ids:number[])=>ids.map(i=>items[i].name)
  const option=([ids,n,w]:ItemRow)=>({装备:names(ids),...stats(n,w)})
  const available=([ids,n]:ItemRow)=>n>=200&&ids.every(i=>!g.items.includes(i))
  const routes=h.routes.filter(({core:[ids,n],path})=>n>=1000&&owned.every(i=>ids.includes(i))&&(!allowed.length||allowed.includes(path)))
    .sort((a,b)=>Number(b.path==='ad'&&g.style==='AD')-Number(a.path==='ad'&&g.style==='AD')||b.core[1]-a.core[1])
    .slice(0,2).map(({path,core:[ids,n,w],starts,boots,later})=>{
      const next=ids.find(i=>!g.items.includes(i))
      return {流派:paths[path],顺序:names(ids),下一件:next?items[next].name:undefined,...stats(n,w),
        出门:g.items.length?undefined:starts.filter(available).slice(0,1).map(option),
        鞋子:boots.some(([ids])=>ids.some(i=>g.items.includes(i)))?undefined:boots.filter(available).slice(0,2).map(option),
        后续备选:later.filter(available).slice(0,2).map(option)}
    })
  const links=h.links.filter(([a,i,d,n])=>g.picked.includes(a)&&(query?i===query:!g.items.includes(i)&&n>=200&&d>=300))
    .sort((a,b)=>b[2]-a[2]).slice(0,3).map(([a,i,d,n,w])=>({已选:card(a),装备:items[i].name,联动差百分点:d/100,...stats(n,w),
      仅供查询:n<200||d<300||undefined}))
  return {Veyra日期:v.date,Veyra流派路线:routes,Veyra装备联动:links.length?links:undefined}
}
