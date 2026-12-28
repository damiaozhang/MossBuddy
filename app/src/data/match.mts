import {data,hasPack} from './local.mjs'
import {roster,positions} from './hero101.mjs'
import {byId,library,communityHints,unreviewed} from './augments.mjs'
import {augment,buildStats,loadVeyra,pairQuery,profile} from './veyra.mjs'

type Count=[games:number,wins:number,low:number]
type Gain=[games:number,win:number,lower:number,upper:number]
type BandHero={base:Count;rank:number;pick:number;perks:Record<number,Count>;spells:Record<string,Count>}
type Kit={qq:Record<number,Record<number,Gain>>;core:{ids:number[];n:number;w:number}[]
  special:{id:number;style:string;stats:Count}[];held:Record<number,Count>;popular:Record<number,Count>
  recommended:Record<number,Count>;allCount:number;filteredCount:number}
export const bands=['all','casual','mid','high'] as const
export type Band=typeof bands[number]
const groups={all:'全体',casual:'娱乐',mid:'中分',high:'前5%'}
export const snapshot:{
  source:{version:string;seq:number;aramDate:string;qqDate:string;credit:string;mode:string}
  rosters:Record<number,Kit>;bands:Record<Band,Record<number,BandHero>>
  items:Record<number,{name:string;types:string[];core:boolean}>;tiers:Record<number,string>
}=data('match',{
  source:{version:'',seq:0,aramDate:'',qqDate:'',credit:'',mode:''},
  rosters:{},bands:{all:{},mid:{},casual:{},high:{}},items:{},tiers:{}
})
const {source,rosters,items}=snapshot
export const veyra=hasPack?loadVeyra(items):undefined
export const styles=['AD','AP','坦克','攻速','暴击','辅助','自动'] as const
export const threats=['物理','魔法','回复','护甲','魔抗','控制','突进'] as const
export type Style=typeof styles[number]
export type Threat=typeof threats[number]
export type Game={hero:number;stage:number;picked:number[];items:number[];style:Style;threats:Threat[]}
export const emptyGame=():Game=>({hero:0,stage:0,picked:[],items:[],style:'自动',threats:[]})
const name=(id:number)=>items[id]?.name
const card=(id:number)=>byId.get(id)!.name
const hero=(id:number)=>roster.find(h=>h.id===id)?.name
const norm=(v:string)=>v.normalize('NFKC').replace(/[\s·：:]/g,'').toLowerCase()
const itemIndex=new Map(Object.entries(items).map(([id,item])=>[norm(item.name),+id]))
const nick:Record<string,number>={'三相':3078,'魔切':3004,'大天使':3003,'炽天使之拥':3003,'无尽':3031,'帽子':3089,'金身':3157,'法穿棒':3135,'法穿鞋':3020,'冰杖':3116,'冰心':3110,'饮血':3072,'黑切':3071,'破败':3153,'收集':6676,'电刀':3087,'绿叉':3046,'反甲':3075,'狂徒':3083,'水银鞋':3111,'攻速鞋':3006,'cd鞋':3158,'纳什':3115,'巫妖':3100,'卢登':6655,'大面具':6653,'朔极':3161,'青龙刀':3161}
export function resolveItem(raw:string){
  const n=norm(raw).replace(/^[冰兵][杖帐仗丈]$/,'冰杖').replace(/^三[项向相](?:之[力利])?$/,'三相')
  const id=nick[n]??itemIndex.get(n)
  return id&&items[id]?id:undefined
}
export const gameView=(g:Game)=>({英雄:hero(g.hero),轮次:g.stage||'未知',已选:g.picked.map(card),已有装备:g.items.map(name),流派:g.style,对面特点:g.threats})
const pct=(w:number,n:number)=>Math.round(10000*w/n)/100
const valid=(c?:Count):c is Count=>!!c&&c[0]>=3000&&!c[2]
function rates(c?:Count){
  return valid(c)?{样本:c[0],胜率:pct(c[1],c[0])}:undefined
}
function reference(b:Band){return 'AramHex '+source.version+' '+source.aramDate+' 常规・'+groups[b]+'（社区分组）'}
const spellNames:Record<string,string>={'1':'净化','4':'闪现','6':'疾跑','7':'治疗','13':'清晰术','14':'引燃','21':'屏障','32':'雪球'}
export function champion(id:number,b:Band){
  const data=snapshot.bands[b][id]
  const spells=Object.entries(data.spells).filter(([,v])=>valid(v)).sort((a,b)=>b[1][0]-a[1][0]).slice(0,3)
  return {来源:reference(b),英雄:hero(id),...rates(data.base),排名:data.rank,
    Veyra概况:veyra?profile(veyra,id):undefined,
    常用召唤师技能:spells.map(([k,v])=>({技能:k.split('+').map(i=>spellNames[i]).join('＋'),...rates(v)}))}
}
export function comparisons(g:Game,ids:number[],b:Band){
  const group=snapshot.bands[b][g.hero],stage=g.stage||255
  const table=rosters[g.hero].qq[stage]
  const alias=roster.find(h=>h.id===g.hero)!.alias
  const hints=communityHints(alias,g.picked.map(card),ids.map(card))
  const rows=ids.map((id,i)=>{
    const a=byId.get(id)!,v=table[id],ar=group.perks[id]
    const peer=Object.entries(group.perks).filter(([key,s])=>snapshot.tiers[id]&&snapshot.tiers[+key]===snapshot.tiers[id]&&valid(s)).map(([,s])=>s)
    const avg=peer.reduce((s,c)=>s+c[1],0)/peer.reduce((s,c)=>s+c[0],0)
    const h=hints[i]
    const eligible=v&&v[0]>=1000
    return {位置:ids.length>2?positions(ids.length)[i]:undefined,名称:a.name,效果:a.effect,
      ...(veyra?augment(veyra,g,id):{}),
      单英雄:eligible?{样本:v[0],胜率:v[1],可靠收益:v[2]}:null,
      样本提示:!eligible?'本轮样本不足，不按全轮或全英雄数据代替':undefined,
      持有参考:valid(ar)&&valid(group.base)?{...rates(ar),同档排名:1+peer.filter(c=>c[1]/c[0]>ar[1]/ar[0]).length,
        比同档均值:Math.round((ar[1]/ar[0]-avg)*10000)/100,比英雄基准:Math.round((ar[1]/ar[0]-group.base[1]/group.base[0])*10000)/100}:undefined,
      搭配:h.notes.filter(x=>x.includes(' · ')).slice(0,3),警示:h.cautions.slice(0,3),
      未验证同组仅供讨论:unreviewed(alias,g.picked.map(card),a.name)}
  })
  const ranked=ids.map((id,i)=>({v:table[id],i,id})).sort((a,b)=>(b.v?.[2]??-Infinity)-(a.v?.[2]??-Infinity))
  const [top,second]=ranked
  let result:string|undefined,first:number|undefined,lean:number|undefined
  if(ids.length>1){
    if(rows.some(row=>!row.单英雄))result='缺乏可比样本，不排确定首选。'
    else if(ranked.every(r=>r.v[3]<0))result='各项收益上界均为负。如还有刷新机会，可以考虑刷新。'
    else if(rows[top.i].警示.length)result='统计领先项存在搭配警示，先说明冲突，不强推。'
    else if(top.v[2]-second.v[2]<.5||ranked.slice(1).some(r=>r.v[3]>=top.v[2])){
      result=card(top.id)+'和'+card(second.id)+'表现接近，优先解释已选联动和取舍。'
      if(ids.length>=3&&top.v[2]>0&&top.v[2]>second.v[2])lean=top.i
    }
    else {
      result=(rows[top.i].位置?rows[top.i].位置+'的':'')+card(top.id)+'可靠收益领先'+(top.v[2]-second.v[2]).toFixed(2)+'个百分点。'+(top.v[2]<=0?'仅相对靠前。':'')
      if(ids.length>=3&&top.v[2]>0)first=top.i
    }
  }
  return {资料:'腾讯101 '+source.version+' '+source.qqDate+' '+(g.stage?'第'+g.stage+'轮':'全轮汇总')+'。可靠收益单位为百分点。持有参考来自'+reference(b)+'全轮。搭配为社区提示。'+
      (veyra?'Veyra '+veyra.date+' 单卡按相同轮次，双卡为全轮共同持有样本，仅作相关性参考，不合并样本。':''),
    英雄:hero(g.hero),本局:gameView(g),比较:result,首选:first===undefined?undefined:rows[first].位置,强化:rows,
    接近时倾向:lean===undefined?undefined:rows[lean].位置,Veyra组合查询:veyra?pairQuery(veyra,g.hero,ids):undefined}
}
const type=(i:number,key:string)=>items[i].types.includes(key)
const fits=(id:number,s:Style)=>s==='自动'||(s==='坦克'?(type(id,'Armor')||type(id,'SpellBlock')||type(id,'Health')&&!type(id,'Damage')&&!type(id,'SpellDamage')):
  s==='辅助'?(type(id,'ManaRegen')||type(id,'Aura')):type(id,({AD:'Damage',AP:'SpellDamage',攻速:'AttackSpeed',暴击:'CriticalStrike'} as const)[s]))
function response(id:number,enemy:Threat[]){
  return enemy.filter(k=>{
    switch(k){
      case '物理':return type(id,'Armor')
      case '魔法':return type(id,'SpellBlock')||type(id,'MagicResist')
      case '回复':return [3075,3033,3165,6609,3011].includes(id)
      case '护甲':return type(id,'ArmorPenetration')
      case '魔抗':return type(id,'MagicPenetration')
      case '控制':return type(id,'Tenacity')
      case '突进':return [3157,3026,6673,3102,3143,3110].includes(id)
    }
  })
}
export function equipment(g:Game,query?:number){
  const data=rosters[g.hero]
  const owned=g.items.filter(i=>items[i].core)
  const candidates=data.core.filter(r=>owned.every(i=>r.ids.includes(i))&&
    (g.style==='自动'||r.ids.some(i=>fits(i,g.style)))).map(r=>{
      const left=r.ids.filter(i=>!owned.includes(i))
      return {顺序:r.ids.map(name),下一件:name(left[0]),匹配对手:left.length?response(left[0],g.threats):[],样本:r.n,
        胜率:r.n>=1000?pct(r.w,r.n):undefined,适配件数:r.ids.filter(i=>fits(i,g.style)).length}
    }).sort((a,b)=>b.适配件数-a.适配件数||b.匹配对手.length-a.匹配对手.length)
  const suggestions=Object.entries(data.recommended).filter(([key,s])=>valid(s)&&!g.items.includes(+key)&&fits(+key,g.style))
    .map(([key,c])=>({名称:name(+key),应对:response(+key,g.threats),...rates(c)!}))
    .sort((a,b)=>b.应对.length-a.应对.length||b.样本-a.样本).slice(0,4)
  const special=g.picked.includes(3081)?data.special.filter(s=>valid(s.stats)&&(g.style==='自动'||s.style==='不拆'||!['AD','AP','坦克'].includes(g.style)||s.style===g.style))
    .map(v=>({首件:name(v.id),方向:v.style,...rates(v.stats)})) :undefined
  const extra=veyra?buildStats(veyra,g,items,query):undefined
  const fallback=extra?.Veyra流派路线[0]?.下一件
  const next=owned.length>=3?undefined:special&&!owned.length?(special.length===1?special[0].首件:undefined):candidates[0]?.下一件??fallback
  return {路线来源:reference('all')+'。三件套优先采用前5%路线，部分取全体。按现有成装排除已购，流派和应对为属性匹配，非阵容胜率。'+(g.hero===234?'佛耶戈统计按组合，顺序仅供参考。':''),
    ...extra,下一件依据:next?(special&&!owned.length?'命运之武器':candidates[0]?.下一件?'AramHex':'Veyra'):undefined,
    本局:gameView(g),下一件:next,命运之武器首件参考:special,路线:candidates,常见成装备选:suggestions,
    提示:special&&!owned.length&&!next?'命运之武器需先核对流派，缺样本时不指定首件。':!next?'没有匹配的下一件顺序，只讨论备选。':undefined,
    单件:query?{名称:name(query),常见成装:rates(data.popular[query]),结算持有:rates(data.held[query]),成装口径总样本:data.filteredCount,持有口径总样本:data.allCount}:undefined}
}
