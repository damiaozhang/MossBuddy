import {data as packData} from './local.mjs'
import type { ReplayHero,Explanation,ReplayPick,Augment } from '../shared.js'

type Row=[sample:number,reliable:number,upper:number]
export function heroStat(hero:number,card:number){
  const row=data.stats[hero]?.[card]
  return row&&row[0]>=1000?{样本:row[0],可靠收益:row[1]}:null
}
const data:{version:string;date:string;heroes:ReplayHero[];stats:Record<number,Record<number,Row>>}=
  packData('hero101',{version:'',date:'',heroes:[],stats:{}})
export const roster=data.heroes

// Ignore unrelated names in the kill feed, team list and chat.
export function selfLabel(lines:string[]){
  const hits=new Set<number>()
  for(const line of lines){
    const match=/^(?:我的英雄|当前英雄|使用英雄|己方操作英雄):(.+)$/u.exec(line.normalize('NFKC').replace(/\s/g,''))
    if(!match)continue
    const hero=roster.find(h=>h.name===match[1]||h.title===match[1]||h.alias.toLowerCase()===match[1].toLowerCase())
    if(hero)hits.add(hero.id)
  }
  return hits.size===1?[...hits][0]:undefined
}
export const positions=(count:number)=>count===4?['第一张','第二张','第三张','第四张']:['左边','中间','右边']
// The request only includes validated snapshot entries, never raw OCR strings or pixels.
export function windowRequest(input:unknown,cards:Map<number,Augment>){
  const result=explain(input,cards)
  if(!result?.gains||result.slot===undefined&&!result.close)return
  const {hero,ids}=input as ReplayPick
  const h=roster.find(row=>row.id===hero)!
  const ranked=ids.map((id,i)=>({card:cards.get(id!)!,gain:result.gains![i]!})).sort((a,b)=>b.gain-a.gain)
  // The model once paired the leader with third place. Lock the pair and
  // read its exact effects when short. Never send an excluded candidate.
  if(result.close){
    const pair=ranked.slice(0,2).map(({card})=>({
      name:card.name, effect:card.effect.split('。')[0].replace(/\s+/g,'')
        .replace(/^近战英雄增加\d+攻击距离，远程英雄增加\d+$/,'增加攻击距离')
    }))
    if(pair.every(p=>p.effect&&p.effect.length<=24&&!p.effect.includes('指定'))){
      return {generate:false,text:pair.map(p=>p.name+'，'+p.effect+'。').join('')}
    }
    return {generate:true,text:'英雄'+h.name+'。仅比较这两张接近的牌：'+
      pair.map(p=>p.name+'（'+p.effect.slice(0,120)+'）').join('、')+
      '。按上述顺序各说一次完整牌名和一个核心作用，不分高下，三十字以内。'}
  }
  const {card,gain}=ranked[0]
  return {generate:true,text:'英雄'+h.name+'。按腾讯101单英雄数据，在候选中已确定'+
    (gain<=0?'相对较优的':'首选')+'「'+card.name+'」。效果：'+card.effect.slice(0,180)+
    '。位置已报过。直接以「'+card.name+'」完整牌名开头，接一句它对该英雄的具体好处。'+
    '总共不超过二十二个汉字。只说中文，别寒暄，不说位置、统计、其他牌或未提供的对局情况。'}
}
// A window comparison uses only the fixed, pre-game hero snapshot.
// Do not expose percentages, the player's build or any unseen game state.
export function windowComparison(pick:unknown,cards:Map<number,Augment>):Explanation|null{
  const comparison=explain(pick,cards)
  if(!comparison)return null
  const {slot,close}=comparison
  const evidence='腾讯 101 · '+data.version+' · '+data.date+' · 单英雄历史样本'
  if(slot===undefined)return {close,evidence,text:close?comparison.text:'单英雄样本不足，本组不播报。'}
  const {ids}=pick as ReplayPick
  const card=cards.get(ids[slot]!)!
  const effect=card.effect.split('。')[0]
  const detail=effect.length<=40&&!/指定技能|指定目标/.test(effect)?'。'+effect:''
  const lead=comparison.gains![slot]!<=0?'各项都偏低，历史表现相对靠前':'历史表现靠前'
  return {slot,evidence,text:positions(ids.length)[slot]+' · '+card.name+'，'+lead+detail+'。'}
}
export function explain(input:unknown,cards:Map<number,Augment>):Explanation|null{
  if(!input||typeof input!=='object'||Object.keys(input).length!==2)return null
  const {hero,ids}=input as ReplayPick
  const h=roster.find(item=>item.id===hero)
  if(!h||!Array.isArray(ids)||![3,4].includes(ids.length)||new Set(ids).size!==ids.length||
    !Array.from(ids).every(id=>typeof id==='number'&&cards.has(id)))return null
  const sides=positions(ids.length)
  const all=ids.map((id,slot)=>({slot,card:cards.get(id!)!,row:data.stats[hero][id!]}))
  const evidence='腾讯 101 · '+data.version+' · '+data.date
  const gains=all.map(a=>a.row&&a.row[0]>=1000?a.row[1]:null)
  const unknown=all.filter(a=>!a.row||a.row[0]<1000)
  if(unknown.length)return {text:unknown.map(a=>a.card.name).join('、')+'缺少足够的'+h.name+'样本，本轮不推荐。',evidence,gains}
  const [best,next]=all.sort((a,b)=>b.row[1]-a.row[1])
  const [sample,gain]=best.row
  if(gain-next.row[1]<0.5||all.slice(1).some(a=>a.row[2]>=gain)){
    return {text:h.name+'这轮，'+best.card.name+'和'+next.card.name+'的统计表现接近，无法明确排出首选。',evidence,gains,close:true}
  }
  const effect=best.card.effect.split('。')[0]
  const detail=effect.length<=45 && !/指定技能|指定目标/.test(effect)?effect+'。':''
  const gap=(gain-next.row[1]).toFixed(2)
  const opening=gain<=0?h.name+'这轮'+(ids.length===4?'四':'三')+'张的可靠收益都不高于零。必须选的话，我倾向':h.name+'这轮我会选'
  return {
    slot:best.slot,gains,
    brief:h.name+'，'+(gain<=0?'这轮都没正收益，相对更好的是':'选')+sides[best.slot]+'的'+best.card.name+'，可靠收益领先'+gap+'个百分点。',
    text:opening+sides[best.slot]+'的'+best.card.name+'。'+detail+'它的可靠收益比第二名'+next.card.name+'高'+gap+'个百分点。',
    evidence:evidence+' · '+best.card.name+'样本 '+sample.toLocaleString('zh-CN')
  }
}
