import {byId} from '../data/augments.mjs'
import {explain,roster} from '../data/hero101.mjs'
import {stamp,groupMoments,gainLabel} from '../rounds.js'
import type {Moment,ReviewNote} from '../shared.js'

const sources={manual:'手动校正',recent:'近期头像',unknown:'未识别',direct:'画面识别'}
const safe=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const known=new Map(roster.map(h=>[h.id,h.name]))
const positions=['左','中','右']

// Only the main process provides timestamps, title IDs, labels and explanations.
// The UI supplies typed annotations, never HTML, paths or arbitrary text.
export function report(moments:Moment[],annotations:unknown,complete:boolean){
  if(!moments.length||moments.length>120||!Array.isArray(annotations)||moments.length!==annotations.length)return null
  const groups=groupMoments(moments)
  const marked=new Set<number>()
  let stars=0,compared=0,different=0
  const content:string[]=[]
  for(let i=0;i<moments.length;i++){
    const note:ReviewNote=annotations[i]
    if(!note||typeof note!=='object'||Object.keys(note).length!==4||typeof note.star!=='boolean'||
      ![null,0,1,2,3].includes(note.mine)||note.mine===3&&moments[i].ids.length!==4||typeof note.via!=='string'||!Object.hasOwn(sources,note.via)||
      (note.hero!==null&&!known.has(note.hero))||(note.hero===null)!==(note.via==='unknown'))return null
    const {at,ids}=moments[i],{round,changed}=groups[i]
    if(!Number.isFinite(at)||at<0||![3,4].includes(ids.length)||new Set(ids).size!==ids.length||ids.some(id=>!id||!byId.has(id)))return null
    const info=note.hero?explain({hero:note.hero,ids},byId):null
    const title=note.hero?known.get(note.hero)!:'待核对英雄'
    if(note.star)stars++
    if(note.mine!==null){
      if(marked.has(round))return null
      marked.add(round)
      if(info?.slot!==undefined){
        compared++
        if(info.slot!==note.mine)different++
      }
    }
    const start=groups[i-1]?.round!==round
    const cards=ids.map((id,k)=>{
      const labels=[ids.length===4?['第一张','第二张','第三张','第四张'][k]:positions[k],!start&&changed[k]?'换入':'',note.mine===k?'我的选择':'',info?.slot===k?'建议':''].filter(Boolean)
      return '<div class="'+(info?.slot===k?'best':'')+'"><small>'+labels.join(' · ')+'</small><b>'+safe(byId.get(id!)!.name)+'</b>'+
        (info?gainLabel(info.gains?.[k]):'—')+'</div>'
    }).join('')
    content.push((start?'<h2 id="r'+round+'">第 '+round+' 轮</h2>':'')+
      '<article><header><strong>'+(note.star?'★ ':'')+stamp(at)+'　'+safe(title)+'</strong><small>'+sources[note.via]+' · 第 '+(i+1)+' 组</small></header>'+
      '<section>'+cards+'</section><p>'+safe(info?.text??'英雄待核对，未给出建议。')+'</p><small>'+safe(info?.evidence??'')+'</small></article>')
  }
  const rounds=groups.at(-1)!.round
  const nav=Array.from({length:rounds},(_,i)=>'<a href="#r'+(i+1)+'">第 '+(i+1)+' 轮</a>').join('')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>MOSS-Live · 海克斯复盘</title><style>
*{box-sizing:border-box}body{max-width:830px;margin:auto;padding:26px 16px 64px;background:#0f161e;color:#e9f0f5;font:16px/1.65 "Microsoft YaHei UI",sans-serif}
h1{font-size:clamp(24px,4vw,33px);margin:0}h2{font-size:19px;margin-top:28px}em,a,.best{color:#91eed8;font-style:normal}
nav,header,section{display:flex;gap:8px}nav{flex-wrap:wrap}a{border:1px solid #45616b;padding:3px 12px;border-radius:7px;text-decoration:none}
header{align-items:center;justify-content:space-between;margin-bottom:14px}small{display:block;color:#a7bac8;font-size:13px}
article{break-inside:avoid;margin:12px 0;background:#19252f;padding:18px;border:1px solid #354454;border-radius:14px}
section div{background:#121b24;padding:8px;border-radius:7px;flex:1;min-width:0;overflow-wrap:anywhere;border:1px solid transparent}
section b{display:block;margin:4px 0}.best{background:#183c39;border-color:#5ec9b5}p{margin:12px 0 8px}
@media print{body,article,section div,.best{color:#111;background:white}nav{display:none}em,small{color:#333}}
</style></head><body><h1><em>MOSS-Live</em>　海克斯复盘</h1>
<p>${complete?'全片分析完成':'部分结果 · 未分析完整录像'} · ${rounds} 轮 · ${moments.length} 组 · 重点 ${stars} 组</p>
<small>手动记录 ${marked.size} 轮，能与建议比较的有 ${compared} 轮，其中 ${different} 轮选择不同。差异不代表失误。</small>
<small>按相邻画面的时间及保留牌推测轮次。百分数为该英雄的历史可靠收益，未计入装备和阵容。</small>
<nav>${nav}</nav>${content.join('')}</body></html>`
}
