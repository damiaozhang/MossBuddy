import {heroId,type GameMemory} from './game-memory.mjs'
import {byId,library} from '../data/augments.mjs'
import {resolveItem,snapshot} from '../data/match.mjs'
import {positions} from '../data/hero101.mjs'
import {lookup} from './hex-tools.mjs'

export type Answer={kind:'选牌'|'出装'|'资料'|'核对画面';context:string;speech?:string;instructions?:string}
const empty={hero:0,ids:[]}
export function offerQuestion(text:string){
  const s=text.replace(/\s/g,'')
  if(/不用选|别选|先不选|不要选|选英雄|选什么装备|选哪个英雄|选哪件|选哪双|选哪种装备|装备选|鞋子选|哪个英雄|哪个装备/.test(s))return false
  return /选哪|拿哪|怎么选|选啥|拿啥|报位置|快选|[三四34]选[一1]|这[三四34]张|哪[个张一边].{0,5}(?:好|强|合适|厉害|优)|[刷换]了.{0,12}哪[个张边]/.test(s)
}

// Use only complete, short effect clauses. For a long conditional effect prefer a
// measured comparison over cutting off the condition or inventing a synergy.
function benefit(effect:string){
  const phrase=effect.split(/[。；\n]/u)[0].replace(/\s/g,'').replace(/^自动施放[：:]?/,'')
  if(phrase.includes('最大生命值提升，数额相当于你一半的法力值'))return '一半蓝量转额外生命'
  if(phrase.includes('属性基于参与击杀英雄数提升'))return '参与击杀能叠属性'
  if(phrase.includes('体型大于你的程度获得额外伤害'))return '打大体型英雄增伤'
  if(phrase.includes('下一次攻击变得更快，造成额外魔法伤害'))return '技能后普攻增伤'
  if(phrase.includes('尖针迸发')&&phrase.includes('减速'))return '挨打蓄刺，近身减速'
  if(phrase.length<=24&&!/[{}<>]|任务|指定|奖励|：$/.test(phrase))return phrase
  if(phrase.startsWith('获得移动速度并'))return '能加移速'
  if(phrase.startsWith('施放技能后，你的下一次普攻会弹跳'))return '放技能后普攻能弹射'
  return ''
}
export function offerAnswer(ids:number[],memory:GameMemory,proactive=false){
  const names=ids.map(id=>byId.get(id)!.name)
  // OCR has already resolved exact IDs. Name normalization loses distinctions
  // such as 罪恶快感 vs 罪恶快感！.
  const result=lookup('{}',{hero:0,ids},memory)
  if(!result.ok)return
  const data=JSON.parse(result.output)
  if(data.首选){
    const i=positions(ids.length).indexOf(data.首选)
    if(i>=0)result.cue={slot:i,count:ids.length,label:names[i]}
  }
  const slot=result.cue?.slot??positions(ids.length).indexOf(data.接近时倾向)
  const line=data.强化[slot]
  const notes=data.强化.flatMap((r:{名称:string;警示?:string[];搭配?:string[];Veyra双卡?:{与已选:string;样本:number}[]})=>{
    const pairs=r.Veyra双卡?.map(p=>'Veyra 与已选'+p.与已选+'共同持有样本'+p.样本+'局')??[]
    return [...(r.警示??[]),...pairs,...(r.搭配??[])].map(n=>r.名称+' '+n)
  })
  const context='当前牌面从左到右为'+names.join('、')+'。'+memory.describe()+' 101 核对结果。'+(data.比较??'本局英雄未确认。')+
    (line?' 倾向'+line.位置+line.名称+'。效果为'+line.效果.slice(0,150):'')+notes.join('。').slice(0,400)
  const answer:Answer={kind:'选牌',context}
  if(line){
    const pair=line.Veyra双卡?.[0]
    const effect=benefit(line.效果)
    const lead=data.比较.match(/可靠收益领先[\d.]+个百分点/)?.[0]
    const reason=effect||lead||(pair?'和你拿的'+pair.与已选+'有共同持有样本':'可结合本局搭配考虑')
    answer.speech=result.cue?line.名称+'，'+reason+'。':
      '我偏'+line.位置+line.名称+'，'+(reason?reason+'，':'')+'前两名很接近。'
  }else if(!data.本局?.英雄){
    answer.speech='你这局用的哪个英雄？'
  }else if(proactive&&data.强化.every((r:{单英雄:unknown})=>r.单英雄)&&!data.比较?.includes('警示')){
    const ranked=[...data.强化].sort((a,b)=>b.单英雄.可靠收益-a.单英雄.可靠收益)
    const best=ranked[0]
    const gap=best.单英雄.可靠收益-ranked[1].单英雄.可靠收益
    const relative=gap>0?data.英雄+'拿它的历史收益相对靠前':'前两名收益接近'
    const why=benefit(best.效果)||relative
    answer.speech=data.比较?.includes('刷新')?best.位置+best.名称+'，亏得少，能刷就刷。':
      '我偏'+best.位置+best.名称+'，'+why+'。'
  }else if(data.比较?.includes('刷新')){
    answer.speech='这轮数据都偏低，还能刷就再刷一次。'
  }else{
    const effects=data.强化.map((r:{名称:string;效果:string})=>r.名称+' '+r.效果.slice(0,90))
    answer.instructions=context+'。'+effects.join('。')+'。不再查工具。先说样本不足、结果接近或搭配冲突，再说一条具体取舍。二十五字以内。'
  }
  return {result,answer}
}

const compact=(s:string)=>s.normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase()
const index=library.all.map(a=>({name:a.name,key:compact(a.name)})).filter(c=>c.key.length>=2)
export function factAnswer(text:string,memory:GameMemory):Answer|undefined{
  const s=compact(text)
  if(!/胜率|样本|效果|什么用|干嘛|有什么用/.test(s))return
  const cards=index.filter(c=>s.includes(c.key))
  if(!cards.length||cards.length>2)return
  const r=lookup(JSON.stringify({names:cards.map(c=>c.name)}),empty,memory)
  if(!r.ok)return
  const d=JSON.parse(r.output),row=d.强化[0]
  if(/一起|共同|搭配|双卡|组合|联动/.test(s)&&/胜率|样本/.test(s)){
    const pair=d.Veyra组合查询??(cards.length===1&&row.Veyra双卡?.length===1?row.Veyra双卡[0]:undefined)
    if(pair)return {kind:'资料',context:'Veyra 全轮双卡 '+JSON.stringify(pair),speech:'共同持有的样本有'+pair.样本+'局，不代表搭配强度。'}
  }
  if(cards.length===1&&!/胜率|样本|搭配|配合|联动|组合|怎么选|推荐/.test(s)){
    const effect=benefit(row.效果)
    if(effect&&row.效果.length<=40)return {kind:'资料',context:row.名称+' '+row.效果,speech:row.名称+'，'+effect+'。'}
  }
}
export function buildAnswer(text:string,memory:GameMemory):Answer|undefined{
  const s=compact(text)
  const check=s.match(/(?:可以|能不能|要不要|能)出(.{2,10}?)[啊呀吗呢嘛吧]*$/)?.[1]
  const item=check&&resolveItem(check)
  if((!item&&!/下一[件剑键届]|第[一二三123][件剑键届]|出什么|要出啥|怎么出|出装|买什么|买啥|怎么配装|选什么装备/.test(s))||
    /不用|不要出|如果|对面|敌方|队友|假如|不想|别说|别出|等会|待会|一会儿|选哪个|问你之前|怎么出来|怎么出去|出什么事|怎么出门|出什么问题/.test(s))return
  const before=s.split(/怎么出|出什么|要出啥|的?出装|下一[件剑]|能不能出|可以出/,1)[0]
  let explicit:string|undefined
  if(!before.endsWith('命运之武器'))for(let i=Math.max(0,before.length-12);i<before.length-1;i++){
    const word=before.slice(i)
    if(heroId(word)){explicit=word;break}
  }
  // Querying a different hero never changes the player's confirmed game.
  const r=lookup(JSON.stringify({topic:'build',hero:explicit}),empty,memory)
  if(!r.ok)return
  const data=JSON.parse(r.output)
  const route=data.路线?.[0]??data.Veyra流派路线?.[0]
  const facts={已确认:data.本局,优先建议:data.下一件,依据:data.下一件依据,备注:data.提示,特殊首件:data.命运之武器首件参考,
    AramHex:data.路线?.[0],Veyra装备联动:data.Veyra装备联动?.[0],Veyra路线:data.Veyra流派路线?.[0]}
  const context='本局已查到的出装参考。'+JSON.stringify(facts).slice(0,900)
  const answer:Answer={kind:'出装',context}
  const order:string[]=route?.顺序??[]
  if(item){
    const name=snapshot.items[item].name
    const index=order.indexOf(name)
    if(index<0||data.命运之武器首件参考||data.本局.已有装备.includes(name))return
    answer.speech='可以，'+name+'在这条路线里排第'+['一','二','三'][index]+'件。'
    return answer
  }
  const which=s.match(/第([一二三123])[件剑键届]/)?.[1]
  const ordinal=which?Number(which)||' 一二三'.indexOf(which):0
  const owned:string[]=data.本局.已有装备
  const next=ordinal&&order.length&&!data.命运之武器首件参考?order[ordinal-1]:data.下一件
  if(next&&!owned.includes(next)&&!/什么原因|为什么|鞋子|针对|穿甲|重伤|换掉|可以出|能出|还是|胜率|比较|合适/.test(s)&&
    (!ordinal||/出什么|出啥|怎么出|买啥|买什么|推荐|哪件/.test(s))){
    const rest=order.filter(name=>name!==next&&!owned.includes(name))
    const full=/怎么出|出装|套路/.test(s)&&!ordinal&&!/下一|只说/.test(s)
    answer.speech=full&&rest.length&&order.includes(next)?'先出'+next+'，接'+rest.join('、')+'。':
      (ordinal?'第'+['','一','二','三'][ordinal]+'件':owned.length?'下一件':'')+'出'+next+'。'
  }else if(/出什么|怎么出|出装|下一[件剑键届]|买什么/.test(s)){
    answer.instructions=context+'。只回答刚才的问题，先报装备名和一条理由，不重复已购，不再查库。条件不明只问一个问题。'
  }else return
  return answer
}
