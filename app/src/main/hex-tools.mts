import {byId,library} from '../data/augments.mjs'
import {bands,champion,comparisons,emptyGame,equipment,gameView,resolveItem,styles,threats,type Threat,type Game} from '../data/match.mjs'
import {glossary} from '../data/commentary.mjs'
import {heroId,type GameMemory} from './game-memory.mjs'
import {explain,roster,positions} from '../data/hero101.mjs'
import type {Augment,ReplayPick,BuildRow} from '../shared.js'

export const lookupTool={
  type:'function',name:'lookup_hextech',execution_mode:'sync',read_only:false,
  description:'查询本地海斗分轮、已选联动、出装、英雄、召唤师技能、LPL与梗。有 Veyra 本地缓存时可查双卡和流派路线。只维护当前程序的临时本局记录。查询别的英雄不改变记忆。',
  parameters:{type:'object',properties:{
    topic:{type:'string',enum:['augment','build','hero','match','term'],description:'选牌默认 augment，出装 build，英雄概况和技能 hero，本局记忆 match，术语赛事 term。'},
    hero:{type:'string',description:'当前或查询的英雄名，省略沿用已确认记录。'},
    names:{type:'array',items:{type:'string'},minItems:1,maxItems:4,description:'本次查询的卡名，从左到右。候选不会算作已选。'},
    stage:{type:'integer',enum:[0,1,2,3,4],description:'实际第几轮，不是候选数量。未知填0。'},
    picked:{type:'array',items:{type:'string'},maxItems:6,description:'已确认持有的全部强化，替换旧清单。不清楚就省略。'},
    items:{type:'array',items:{type:'string'},maxItems:6,description:'已购装备全名清单，替换旧清单，未知省略。'},
    style:{type:'string',enum:[...styles]},
    threats:{type:'array',items:{type:'string',enum:[...threats]},maxItems:7,description:'已确认的敌方特点'},
    band:{type:'string',enum:[...bands],description:'AramHex社区分组，全体all、娱乐casual、中分mid、前5% high。'},
    query:{type:'string',description:'要解释的术语或单件装备名称'},
    current:{type:'boolean',description:'只有玩家明确说过或当前画面清楚确认是本局自己的事实才填true，记入本局。'},
    newGame:{type:'boolean',description:'仅玩家明确说新局、重置时使用，清空上一局'}
  },additionalProperties:false}
}
// A close result is a preference, never a claim of statistical significance.
export function liveChoice(board:Board){
  if(![3,4].includes(board.ids.length))return
  const result=explain(board,byId)
  const stats=result?.gains
  const specific=!!stats&&stats.every(n=>n!==null)
  const scores=specific?stats:board.ids.map(id=>byId.get(id)?.qq?.reliable)
  if(!scores.every(n=>typeof n==='number'))return
  const slot=scores.indexOf(Math.max(...scores as number[]))
  const card=byId.get(board.ids[slot])!
  const basis=specific?(result?.close?'单英雄样本表现接近，按可靠收益略倾向':'按单英雄可靠收益首选'):
    '单英雄资料不足，仅参考全英雄可靠收益倾向'
  const label=positions(board.ids.length)[slot]+card.name
  const reason=basis+label+'。效果为'+card.effect.slice(0,160)
  return {slot,specific,close:!!result?.close,reason,label,name:card.name}
}
const normal=(v:string)=>v.normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase()
const match=(s:string)=>{
  const key=normal(s)
  if(!key)return
  const exact=library.all.filter(c=>normal(c.name)===key||c.en&&normal(c.en)===key)
  if(exact.length===1)return exact[0]
  const candidates=key.length>=2?library.all.filter(c=>normal(c.name).includes(key)):[]
  if(candidates.length===1)return candidates[0]
}
export type Board={hero:number;ids:number[]}
export const heroName=(id:number)=>roster.find(h=>h.id===id)?.name
export function validBoard(hero:unknown,ids:unknown){
  return typeof hero==='number'&&(hero===0||!!heroName(hero))&&Array.isArray(ids)&&
    (ids.length===0||[3,4].includes(ids.length)&&new Set(ids).size===ids.length&&ids.every(id=>byId.has(id)))
}
export function lookup(raw:unknown,board:Board,memory?:GameMemory):{ok:boolean;output:string;cue?:{slot:number;count:number;label:string}}{
  const fail=(error:string)=>({ok:false,output:JSON.stringify({error})})
  // Keep win rates out of model input, including nested rows from optional packs.
  const ok=(payload:unknown)=>({ok:true,output:JSON.stringify(payload,
    (key,value)=>key==='胜率'||key==='winRate'?undefined:value)})
  if(typeof raw!=='string'||raw.length>2048)return fail('参数错误')
  let args
  try{args=JSON.parse(raw)}catch{return fail('参数错误')}
  const fields=lookupTool.parameters.properties
  if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(k=>!Object.hasOwn(fields,k)))return fail('参数错误')
  const text=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=64
  const list=(v:unknown,n:number):v is string[]=>Array.isArray(v)&&v.length<=n&&v.every(text)
  const {topic='augment',current=false,newGame=false,band='all',names,query}=args
  if(!fields.topic.enum.includes(topic)||!bands.includes(band)||typeof current!=='boolean'||typeof newGame!=='boolean'||
    (args.hero!==undefined&&!text(args.hero))||(query!==undefined&&!text(query)))return fail('资料类型或参数错误')
  if(topic==='term'){
    if(!query)return fail('请提供术语')
    const hits=glossary(query)
    return hits.length?ok({本地词条:hits,说明:'解说示例为原创表达。仅解释关联词条，不充当实时赛况。'}):fail('本地词库没有该词，不编造来源或赛果。')
  }
  if(names!==undefined&&(topic!=='augment'||!list(names,4)||!names.length))return fail('仅选牌支持一至四张强化')
  const patch:Partial<Game>={}
  const explicit=args.hero?heroId(args.hero):undefined
  if(args.hero&&!explicit)return fail('英雄名未确认')
  if(explicit)patch.hero=explicit
  if(args.stage!==undefined){
    if(!fields.stage.enum.includes(args.stage))return fail('轮次应为一到四或未知')
    patch.stage=args.stage
  }
  if(args.style!==undefined){
    if(!styles.includes(args.style))return fail('请确认玩法方向')
    patch.style=args.style
  }
  if(args.threats!==undefined){
    if(!list(args.threats,7)||args.threats.some((k:string)=>!threats.includes(k as Threat)))return fail('请核对对面特点')
    patch.threats=args.threats
  }
  if(args.items!==undefined){
    if(!list(args.items,6))return fail('请核对已有装备')
    const items=args.items.map(resolveItem)
    if(items.includes(undefined))return fail('装备名称不清楚，请只说已买的成装全名')
    patch.items=items as number[]
  }
  if(args.picked!==undefined){
    if(!list(args.picked,6))return fail('请核对已选强化')
    const picked=args.picked.map((s:string)=>library.all.find(a=>normal(a.name)===normal(s))?.id)
    if(picked.includes(undefined)||new Set(picked).size!==picked.length)return fail('已选强化未准确匹配，请提供已选完整名称')
    patch.picked=picked as number[]
    if(patch.stage===undefined&&memory&&String(memory.game.picked)!==String(patch.picked))patch.stage=0
  }
  const suspended=memory?.suspended&&!newGame
  const hero=explicit||board.hero||(!newGame&&!suspended&&memory?.game.hero)||0
  const reuse=memory&&!newGame&&(!suspended||current&&explicit)&&(!memory.game.hero||hero===memory.game.hero)
  const game={...(reuse?memory.game:emptyGame()),hero,...patch}
  const commit=()=>{
    if(memory&&(current||newGame)){
      if(suspended&&!explicit&&!newGame)return
      memory.update(patch,newGame)
    }
  }
  if(topic==='match'){
    if(suspended&&!explicit&&!newGame)return fail('已切换画面，请先确认当前英雄是否仍在同一局。')
    commit()
    return ok({本局:gameView(memory?.game??game),说明:'只包含已确认信息，未提及的装备和强化可能未知。'})
  }
  if(topic==='hero'||topic==='build'){
    if(!hero)return fail('英雄未确认，请问用户的英雄名')
    if(topic==='hero'){commit();return ok(champion(hero,band))}
    const item=query?resolveItem(query):undefined
    if(query&&!item)return fail('装备未匹配，请核对名称')
    const build=library.builds.rows[hero]
    commit()
    return ok({
      英雄:heroName(hero),来源:'腾讯101 海克斯大乱斗 '+library.builds.version+' '+library.builds.date,
      依据:'以下核心组合和鞋子按历史样本量，组合不是购买顺序。优先依据后面的匹配路线和特殊首件。',
      核心组合:build.core.map((c:BuildRow)=>({装备:c.items,样本:c.sample})),
      鞋子:build.boots.map((c:BuildRow)=>({名称:c.items[0],样本:c.sample})),
      ...equipment(game,item)
    })
  }
  const cards:Array<Augment|undefined>=Array.isArray(names)?names.map(match):board.ids.map(id=>byId.get(id))
  if(!cards.length)return fail('当前没有完整牌面，请核对最新画面或让用户说出名称')
  if(cards.some(c=>!c)||new Set(cards).size!==cards.length)return fail('有名称未唯一匹配，请核对卡名，不要猜测')
  const rows=cards as Augment[]
  commit()
  if(hero){
    const data=comparisons(game,rows.map(c=>c.id),band)
    const slot=data.首选?positions(rows.length).indexOf(data.首选):-1
    return {...ok(data),cue:slot>=0&&names?{slot,count:rows.length,label:rows[slot].name}:undefined}
  }
  return ok({
    资料:'本地海克斯 '+library.version+' / 腾讯101 '+library.qq.date+' 全英雄历史样本，单英雄未知，不据此推荐。',
    英雄:'未确认',强化:rows.map(c=>({名称:c.name,效果:c.effect,全英雄:c.qq?{排名:c.qq.rank,样本:c.qq.sample}:null}))
  })
}
export function boardMessage(board:Board){
  const hero=heroName(board.hero)??'未确认'
  if(!board.ids.length)return '本机识别更新。英雄'+hero+'，目前没有已确认的选牌，之前牌面已失效。'
  const pick=board as ReplayPick
  const cards=board.ids.map((id,i)=>{
    const c=byId.get(id)!
    return (board.ids.length===4?positions(4):['左','中','右'])[i]+c.name+'（'+c.effect.slice(0,140)+'）'
  })
  return '最新本地识别，覆盖旧牌面。英雄'+hero+'。'+cards.join('。')+'。腾讯101单英雄历史资料：'+(explain(pick,byId)?.text??'英雄未确认，先问英雄。')
}
export const catalog=library.all.map(c=>c.name).join('、')
