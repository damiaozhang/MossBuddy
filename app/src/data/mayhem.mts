import {readFileSync} from 'node:fs'
import {glossary} from './commentary.mjs'

// Data: arammayhem.com (CC BY 4.0). See THIRD_PARTY_NOTICES.md for modifications.
// Only use the bundled, reviewed snapshot. No paths, URLs or instructions from a model.
interface Snapshot {
  patch:string;date:string;source:string;attribution:string
  heroes:[string,string,number][]
  cards:[string,string,'gold'|'silver'|'prismatic',number][]
  items:[string,string,string,number][]
  combos:[string,number[],string[]][]
}
const raw:Snapshot=JSON.parse(readFileSync(new URL('../../data/mayhem.json',import.meta.url),'utf8'))
const tiers={prismatic:'棱彩',gold:'黄金',silver:'白银'}
const categories:Record<string,string>={legendary:'传说',epic:'史诗',basic:'基础',consumable:'消耗品',starter:'初始',boots_tier2:'二级鞋',trinket:'饰品',boots_basic:'基础鞋',vision:'视野'}
const tags:Record<string,string>={trap:'避坑提醒',blackTech:'创意玩法',entertainment:'娱乐玩法',strong:'特色搭配',god:'特色搭配'}
// Familiar Chinese names for searching the source's titles.
const aliases:Record<string,string>={
  Darius:'诺手 诺克 德莱厄斯',Ezreal:'EZ 伊泽 伊泽瑞尔',Akali:'阿卡丽',Ashe:'艾希 寒冰',Lucian:'卢锡安 奥巴马',
  MissFortune:'女枪 厄运小姐',Caitlyn:'女警 凯特琳',Teemo:'提莫',Kaisa:'卡莎',TahmKench:'塔姆',Karthus:'死歌 卡尔萨斯',
  Jhin:'烬',TwistedFate:'卡牌 崔斯特',Graves:'男枪 格雷福斯',Yasuo:'亚索',Smolder:'小火龙 斯莫德',Draven:'德莱文',
  Brand:'火男 布兰德',MasterYi:'剑圣 易大师',Trundle:'巨魔 特朗德尔',Sett:'腕豪 瑟提',XinZhao:'赵信',Jayce:'杰斯',
  Varus:'韦鲁斯',Malphite:'石头人 墨菲特',Morgana:'莫甘娜',Vayne:'薇恩 VN',Shaco:'小丑 萨科',Gangplank:'船长 普朗克',
  AurelionSol:'龙王 索尔',Ryze:'瑞兹 光头',DrMundo:'蒙多',Yone:'永恩',Katarina:'卡特 卡特琳娜',Swain:'乌鸦 斯维因',
  Jinx:'金克丝',Zed:'劫',Hecarim:'人马 赫卡里姆',Fizz:'小鱼人 菲兹',Corki:'飞机 库奇',Vladimir:'吸血鬼 弗拉基米尔',
  JarvanIV:'皇子 嘉文',Ekko:'艾克',Chogath:'大虫子 科加斯',Senna:'赛娜',Maokai:'大树 茂凯',Twitch:'老鼠 图奇',Sylas:'塞拉斯',
  Lillia:'莉莉娅',LeeSin:'盲僧 李青',Blitzcrank:'机器人 布里茨',Nidalee:'豹女 奈德丽',Tryndamere:'蛮王 泰达米尔',
  Thresh:'锤石',Kayn:'凯隐',Volibear:'狗熊 沃利贝尔',Veigar:'小法 维迦',Pantheon:'潘森',Seraphine:'萨勒芬妮',
  Xerath:'泽拉斯',Aatrox:'剑魔 亚托克斯',Tristana:'小炮 崔丝塔娜',Fiora:'剑姬 菲奥娜',Ziggs:'炸弹人 吉格斯',
  Garen:'盖伦',Rumble:'兰博',Kayle:'天使 凯尔',Galio:'加里奥',Ahri:'狐狸 阿狸',Lux:'拉克丝 光辉',Mordekaiser:'铁男 莫德凯撒',
  Rengar:'狮子狗 雷恩加尔',Khazix:'螳螂 卡兹克',Alistar:'牛头 阿利斯塔',Nautilus:'泰坦 诺提勒斯',MonkeyKing:'猴子 孙悟空',
  Pyke:'派克',Mel:'梅尔',Malzahar:'蚂蚱 玛尔扎哈',Singed:'炼金 辛吉德',Sona:'琴女 娑娜',Ambessa:'安蓓萨',
  Jax:'武器大师 贾克斯',Aurora:'阿萝拉',Sivir:'轮子妈 希维尔',Nasus:'狗头 内瑟斯',Viego:'佛耶戈 破败王',
  Viktor:'维克托',Talon:'男刀 泰隆',Syndra:'辛德拉',Leona:'日女 蕾欧娜',Velkoz:'大眼 维克兹',Sion:'赛恩',
  Gragas:'酒桶 古拉加斯',Zilean:'时光 基兰',Yunara:'芸阿娜',Belveth:'卑尔维斯',Gwen:'格温',Udyr:'乌迪尔',Shen:'慎',
  Samira:'莎弥拉',Ornn:'奥恩',Hwei:'彗',Nocturne:'梦魇 魔腾',KogMaw:'大嘴 克格莫',Soraka:'奶妈 索拉卡',Zyra:'婕拉',
  Poppy:'波比',Karma:'卡尔玛 扇子妈',Xayah:'霞',Renekton:'鳄鱼 雷克顿',Amumu:'木木 阿木木',Fiddlesticks:'稻草人 费德提克',
  Akshan:'阿克尚',Aphelios:'厄斐琉斯',Illaoi:'俄洛伊',Irelia:'刀妹 艾瑞莉娅',Urgot:'厄加特',Riven:'锐雯',Yuumi:'猫咪 悠米',
  Zaahen:'亚恒',Shyvana:'龙女 希瓦娜',Rell:'芮尔',Orianna:'发条 奥莉安娜',Heimerdinger:'大头 黑默丁格',
  Diana:'皎月 黛安娜',Lissandra:'冰女 丽桑卓',Kassadin:'卡萨丁',Naafiri:'纳亚菲利',Qiyana:'奇亚娜',Vi:'蔚',Leblanc:'妖姬 乐芙兰',
  Anivia:'冰鸟 艾尼维亚',Sejuani:'猪妹 瑟庄妮',Warwick:'狼人 沃里克',Gnar:'纳尔',Kindred:'千珏',Taliyah:'岩雀 塔莉垭',
  Kennen:'凯南',Nunu:'努努',Quinn:'奎因',Janna:'风女 迦娜',Vex:'薇古丝',Camille:'青钢影 卡蜜尔',Azir:'沙皇 阿兹尔',
  Zoe:'佐伊',Milio:'米利欧',Briar:'贝蕾亚',Annie:'安妮',Kalista:'滑板鞋 卡莉丝塔',Skarner:'蝎子 斯卡纳',
  Neeko:'妮蔻',Rammus:'龙龟 拉莫斯',Nami:'娜美',Cassiopeia:'蛇女 卡西奥佩娅',Zeri:'泽丽',KSante:'奎桑提',
  Renata:'烈娜塔',Zac:'扎克',Olaf:'奥拉夫',Braum:'布隆',Lulu:'璐璐',Taric:'宝石 塔里克',Ivern:'艾翁',Bard:'巴德',
  Elise:'蜘蛛 伊莉丝',Kled:'克烈',Rakan:'洛',Nilah:'尼菈',Evelynn:'寡妇 伊芙琳',RekSai:'挖掘机 雷克塞',Yorick:'牧魂人 约里克'
}
export const sourceNote='arammayhem.com · '+raw.patch+' · '+raw.date+' 有限样本。选取率仅表示热度。搭配是编辑示例，不代表胜率或强度，装备价格仅供历史参考。'
const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu,'')
const cardNames=raw.cards.map(x=>x[0])
export const publicCards=cardNames.map((name,i)=>({name,id:100000+i}))
const combos=raw.combos.map(([hero,indices,types])=>({
  hero,names:indices.map(i=>cardNames[i]),label:types.map(t=>tags[t]).filter(Boolean).join('、')||'搭配示例'
}))
const describe=(row:typeof combos[number])=>row.label+' · '+row.names.join(' ＋ ')
const entries=[
  ...raw.cards.map(([name,en,tier,rate])=>({name,keys:[en],kind:'强化',effect:tiers[tier]+'强化 · 样本选取率 '+rate+'%'})),
  ...raw.heroes.map(([id,name,rate])=>{
    const keys=[id,...(aliases[id]?.split(' ')??[])]
    const related=combos.filter(x=>x.hero===id)
    return {name,keys,kind:'英雄',effect:[(keys[1]??id)+' · 样本出场率 '+rate+'%',...related.map(describe)].join('\n')}
  }),
  ...raw.items.map(([name,en,category,cost])=>({name,keys:[en],kind:'装备',effect:(categories[category]??'装备')+' · 资料标价 '+cost+' 金币'}))
].map(x=>({...x,terms:[x.name,...x.keys].map(norm)}))
export const publicLibrary=entries.map(x=>({name:x.name+' · '+x.kind,keys:x.keys,effect:x.effect}))
const heroes=entries.filter(x=>x.kind==='英雄')
function rank(q:string,terms:string[]){
  return Math.max(0,...terms.map(t=>!t?0:t===q?1000:t.length>=2&&q.includes(t)?t.length:0))
}
function hits(query:string){
  const q=norm(query)
  return entries.map(row=>({row,score:rank(q,row.terms)})).filter(x=>x.score>0)
    .sort((a,b)=>b.score-a.score).slice(0,5).map(x=>x.row)
}
export function spokenHero(text:string){
  const segment=text.match(/(?:我(?:这局|这把)?(?:玩|用)(?:的)?(?:是)?|这局(?:我)?是|我的英雄是|我选的英雄是|我是)([^，。？！,!?]{1,16})/)?.[1]
  if(!segment)return
  const q=norm(segment)
  return heroes.find(h=>h.terms.some(t=>t.length>=2&&q.startsWith(t)||t===q))?.keys[0]
}
export function boardFacts(ids:number[],hero?:string){
  if(![3,4].includes(ids.length)||new Set(ids).size!==ids.length||ids.some(id=>!Number.isInteger(id)||!publicCards[id-100000]))return
  const names=ids.map(id=>cardNames[id-100000])
  const info=heroes.find(x=>x.keys[0]===hero)
  const examples=info?combos.filter(x=>x.hero===hero&&x.names.some(n=>names.includes(n))).slice(0,5).map(describe):[]
  return {来源:sourceNote,英雄:info?.name??'未确认',从左到右:ids.map((id,i)=>names[i]+' · '+entries[id-100000].effect),相关示例:examples}
}
export function publicFacts(query:string){
  const text=query.slice(0,140)
  const rows=hits(text).map(x=>({类型:x.kind,名称:x.name,资料:x.effect.slice(0,400)}))
  const terms=glossary(text)
  return rows.length||terms.length?{来源:rows.length?sourceNote:'MossBuddy 原创术语',资料:rows,术语:terms}:undefined
}
export const referenceTool={
  type:'function',name:'lookup_mayhem',execution_mode:'sync',read_only:true,
  description:'只读查询本地海斗历史资料和原创术语。一次传英雄名、强化名、装备名或术语，不提供胜率、实况选牌或游戏操作。',
  parameters:{type:'object',properties:{query:{type:'string',description:'要核对的具体名称或术语'}},required:['query'],additionalProperties:false}
}
export function referenceResult(args:unknown){
  if(typeof args==='string'&&args.length<=512){
    try{
      const data=JSON.parse(args)
      if(data&&Object.keys(data).length===1&&typeof data.query==='string'&&data.query.trim()&&data.query.length<=100){
        const result=publicFacts(data.query)
        if(result)return {ok:true,output:JSON.stringify(result)}
      }
    }catch{/* Unsupported tool input. */}
  }
  return {ok:false,output:JSON.stringify({提示:'资料中没有可靠匹配，请核对名称，不要推测数值。'})}
}
