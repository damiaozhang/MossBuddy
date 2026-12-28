import {emptyGame,gameView,resolveItem,styles,type Game} from '../data/match.mjs'
import {byName,resolveChampion} from '../data/augments.mjs'
import {roster} from '../data/hero101.mjs'
const norm=(s:string)=>s.normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase()
export const shorthand:Record<string,number>={
  安妮:1,卡牌:4,妖姬:7,吸血鬼:8,稻草人:9,天使:10,剑圣:11,牛头:12,光头:13,轮子妈:15,奶妈:16,小炮:18,狼人:19,女枪:21,寒冰:22,蛮王:23,武器:24,时光:26,炼金:27,寡妇:28,老鼠:29,死歌:30,大虫子:31,龙龟:33,冰鸟:34,小丑:35,蒙多:36,琴女:37,刀妹:39,风女:40,船长:41,飞机:42,扇子妈:43,宝石:44,小法:45,巨魔:48,乌鸦:50,女警:51,机器人:53,石头人:54,石头:54,卡特:55,梦魇:56,大树:57,鳄鱼:58,皇子:59,蜘蛛:60,发条:61,猴子:62,火男:63,盲僧:64,瞎子:64,vn:67,蛇女:69,蝎子:72,大头:74,狗头:75,豹女:76,酒桶:79,ez:81,铁男:82,掘墓:83,日女:89,蚂蚱:90,男刀:91,大嘴:96,光辉:99,龙女:102,狐狸:103,男枪:104,小鱼人:105,狗熊:106,狮子狗:107,泰坦:111,猪妹:113,剑姬:114,炸弹人:115,人马:120,螳螂:121,诺手:122,冰女:127,皎月:131,球女:134,龙王:136,歌姬:147,大眼:161,岩雀:163,青钢影:164,滑板鞋:429,吸血姬:233,破败王:234,卢仙:236,剑魔:266,沙皇:268,猫咪:350,莎米拉:360,腕豪:875,格温:887,剪刀妹:887,小火龙:901
}
export function heroId(input:string){
  if(Object.hasOwn(shorthand,norm(input)))return shorthand[norm(input)]
  const alias=resolveChampion(input)?.zh
  return roster.find(h=>[h.name,h.title,h.alias].some(v=>norm(v)===norm(input)||!!alias&&norm(v)===norm(alias)))?.id
}
type Change={next:Partial<Game>;reset?:boolean;addCard?:number;addItem?:number}
const add=(list:number[],id:number)=>list.includes(id)||list.length>=6?list:[...list,id]
function apply(game:Game,change:Change){
  const {next,reset,addCard,addItem}=change
  const fresh=reset||next.hero&&game.hero&&next.hero!==game.hero
  const g={...(fresh?emptyGame():game),...next}
  if(addCard){
    g.picked=add(g.picked,addCard)
    // After a selection the next offer may belong to a different stage.
    g.stage=0
  }
  if(addItem)g.items=add(g.items,addItem)
  return g
}
// Only explicit user assertions become facts. Never parse the assistant's
// reply, screen captions, hypotheticals or a set of candidate names as picks.
export function assertion(text:string):Change|undefined{
  const s=text.normalize('NFKC').trim().replace(/[。！!]+$/,'').replace(/\s/g,'')
  if(!s||s.length>220||/如果|假如|刚才说|别记/.test(s))return
  if(/^(?:我们|我)?(?:新开一局|开新局|下一局开始了|换局了|这局结束了|清空本局记忆|新的一局|重置本局|新一局|新开了一局)$/.test(s))return {reset:true,next:{}}
  const next:Partial<Game>={}
  let addCard:number|undefined,addItem:number|undefined,reset=false
  for(const line of s.split(/[，,。；;]/)){
    const own=line.match(/^我(?:这把|这局|现在)?(?:玩的是|玩|用的是)?(.{2,10}?)(?:出什么装备|怎么出装|出啥装备|这三张选哪个)[啊呀吗]*(?:[?？]|$)/)
    const me=own&&heroId(own[1])
    if(me)next.hero=me
    if(/[?？]|要不|应该|还是|打算|准备|想要|推荐|能不能|可以吗|怎么样|对面|队友/.test(line))continue
    if(/^(?:新的一局|新一局|新开了一局)$/.test(line))reset=true
    const h=line.match(/^(?:这把|这局|本局)?我(?:这把|这局|现在)?(?:玩的是|用的是|玩|是|选的英雄是|的英雄是|(?:已经)?选了)(.+?)了?$/)
    const id=h&&heroId(h[1])
    if(id)next.hero=id
    const stage=line.match(/^(?:现在|这次|当前|已经)?(?:是|到|到了)?第([1234一二三四])轮(?:了|选牌|看屏幕.*|这[三四]张.*)?$/)
    if(stage)next.stage=Number(stage[1])||' 一二三四'.indexOf(stage[1])
    const c=line.match(/^(?:我)?(?:刚才|刚刚|刚|已经|这轮|上轮|上次)?(?:拿了|选了|选好|拿的是|选的是|锁了)(.+?)了?$/)
    if(c)addCard=byName.get(c[1])?.id
    const i=line.match(/^(?:我)?(?:刚才|刚刚|刚|已经|第[一二三四五六1-6][件剑届])?(?:买了|出了|做了|做出|买的是|出的是|出的)(.+?)(?:了|呀|啊)?$/)
    if(i)addItem=resolveItem(i[1])
    const style=line.match(/^(?:这局|这把)?我(?:玩|走|出)(AD|AP|坦克|攻速|暴击|辅助)(?:流|路线)?$/i)
    if(style)next.style=styles.find(x=>x===style[1].toUpperCase())!
  }
  if(reset||addCard||addItem||Object.keys(next).length)return {next,reset,addCard,addItem}
}
export class GameMemory{
  private initial=emptyGame()
  private changes=new Map<string,Change>()
  private serial=0
  game=emptyGame()
  suspended=false
  get known(){const g=this.game;return Boolean(g.hero||g.picked.length||g.items.length||g.stage||g.style!=='自动'||g.threats.length)}
  clear(){
    this.initial=this.game=emptyGame()
    this.changes.clear()
    this.suspended=false
  }
  private push(key:string,change?:Change){
    if(change)this.changes.set(key,change)
    else this.changes.delete(key)
    if(this.changes.size>64){
      const [key,first]=this.changes.entries().next().value!
      this.initial=apply(this.initial,first)
      this.changes.delete(key)
    }
    this.game=[...this.changes.values()].reduce(apply,this.initial)
  }
  utterance(key:string,text:string){
    const event=assertion(text)
    if(!event&&!this.changes.has(key))return false
    if(event?.reset||event?.next.hero)this.suspended=false
    this.push(key,event)
    return true
  }
  update(next:Partial<Game>,reset=false){
    if(reset)this.clear()
    if(next.hero)this.suspended=false
    this.push('tool-'+(++this.serial),{next})
  }
  suspend(){if(this.known)this.suspended=true}
  describe(){
    return this.known?(this.suspended?'切源前记录，先确认同局。':'本局已确认记录。')+JSON.stringify(gameView(this.game)):'本局暂无确认记录。'
  }
}
