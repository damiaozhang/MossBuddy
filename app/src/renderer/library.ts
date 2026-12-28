import type { Action, Augment, Library, Slot, View } from '../shared.js'

export const tiers = {silver:'白银', gold:'黄金', prismatic:'棱彩'}
const signs: Record<string,string> = {
  生存:'M40 18 57 25V37Q57 52 40 62 23 52 23 37V25Z M40 27V52L48 45Q51 42 51 34V30Z',
  任务:'M36 17H44L46 25H58V57H22V25H34Z M29 32V50H51V32Z M32 39L38 45 49 34 49 40 38 51 32 45Z',
  伤害:'M23 44 28 39 32 42 48 21 61 17 57 31 37 47 41 51 36 56 31 51 24 59 19 54 26 47Z',
  辅助:'M34 19H46V34H61V46H46V61H34V46H19V34H34Z',
  速度:'M40 18H55L42 35H56L28 63 36 44H23Z',
  通用:'M40 15 47 33 65 40 47 47 40 65 33 47 15 40 33 33Z',
  功能:'M40 16 61 40 40 64 19 40Z M40 27 29 40 40 53 51 40Z',
  钢化你心:'M40 59C35 54 18 43 18 32A12 12 0 0 1 40 26 12 12 0 0 1 62 32C62 43 45 54 40 59Z M37 30V37H30V42H37V49H43V42H50V37H43V30Z',
  神射法师:'M38 16H42V24A17 17 0 0 1 56 38H64V42H56A17 17 0 0 1 42 56V64H38V56A17 17 0 0 1 24 42H16V38H24A17 17 0 0 1 38 24Z M28 40A12 12 0 1 0 52 40 12 12 0 1 0 28 40 M34 40 40 34 46 40 40 46Z'
}

// Only local SVG paths enter this markup. All data text is rendered with textContent.
export function icon(a: Augment) {
  const path = signs[a.name] ?? signs[a.tags[0]] ?? signs.通用
  return '<path fill="currentColor" d="M40 1 74 21V59L40 79 6 59V21Z"/>' +
    '<path fill="#fff" opacity=".5" d="M40 1 74 21 40 40 6 21Z"/>' +
    '<path fill="#fff" opacity=".2" d="M6 21 40 40 40 79 6 59Z"/>' +
    '<path fill="var(--inset)" stroke="white" stroke-width="2" d="M40 9 67 25V55L40 71 13 55V25Z"/>' +
    '<path fill="white" fill-rule="evenodd" d="' + path + '"/>'
}

const el = (id:string) => document.getElementById(id)!
const node = (tag:string, text:string, style='') => {
  const n = document.createElement(tag)
  n.className = style
  n.textContent = text
  return n
}
const normalize = (s:string) => s.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')
const sides = ['左侧','中间','右侧']
const metrics={reliable:'可靠收益',pickRate:'登场率'} as const
type Metric=keyof typeof metrics
const percent=(value:number,sign=false)=>(sign&&value>0?'+':'')+value.toFixed(2)+'%'
function heroLine(r:NonNullable<Augment['qq']>,source:Library['qq']){
  const names=r.recommended.map(id=>source.heroes[id].name)
  const when=r.heroDate&&r.heroDate!==source.date?'（'+r.heroDate+'）':''
  return node('div','101 推荐英雄'+when+' · '+(names.join('、')||'暂无数据'),'heroes101')
}
function difference(a:Augment){
  return node('div','稀有度差异 · 101 榜单为'+tiers[a.qq!.tier]+'，本地图鉴为'+tiers[a.tier],'tierDiff')
}

export function stats101(a:Augment,source:Library['qq']){
  const r=a.qq
  const panel=node('div','','stats101')
  if(!r){
    panel.append(node('span','腾讯 101 · '+source.version+' 榜单未收录'))
    return panel
  }
  const header=node('div','','rankLine')
  header.append(node('b','腾讯 101 · 总榜 #'+r.rank))
  if(r.prior!==null) {
    const change=r.prior-r.rank
    header.append(node('span','较 '+source.previous+(change===0?' 持平':(change>0?' ↑ ':' ↓ ')+Math.abs(change))))
  }else header.append(node('span','上版未上榜'))
  panel.append(header)
  const strip=node('div','','metrics')
  for(const key of Object.keys(metrics) as Metric[]){
    const label=node('span',metrics[key])
    label.append(node('strong',percent(r[key],key==='reliable'),key==='reliable'?r[key]<0?'loss':'gain':''))
    strip.append(label)
  }
  panel.append(strip,heroLine(r,source),
    node('span',source.version+' · '+source.date+' · 全英雄样本 '+r.sample.toLocaleString('zh-CN')))
  if(r.tier!==a.tier)panel.append(difference(a))
  return panel
}

export class Book {
  private entries: Map<string,Augment>
  private book = el('library') as HTMLDialogElement
  private comparison = el('comparison') as HTMLDialogElement
  private search = el('search') as HTMLInputElement
  private filter = 'all'
  private ranking=false
  private order:Metric='reliable'
  private descending=true
  private rankedCount:number
  private shown = false

  constructor(readonly data:Library, private view:()=>View, private send:(action:Action)=>void) {
    this.entries = new Map(data.all.map(r=>[r.name,r]))
    this.rankedCount=data.all.filter(a=>a.qq).length
    const open = el('browse')
    open.textContent = '图鉴 · ' + data.all.length
    open.hidden = false
    const launch=(ranking:boolean) => {
      this.search.value = ''
      this.filter = 'all'
      this.order='reliable'
      this.descending=true
      this.switchList(ranking)
      this.book.showModal()
      this.search.focus()
    }
    open.onclick=()=>launch(false)
    el('open101').onclick=()=>{
      el('practiceTab').click()
      launch(true)
    }
    el('allCards').onclick=()=>this.switchList(false)
    el('rank101').onclick=()=>this.switchList(true)
    el('rankStamp').textContent=data.qq.version+' · '+data.qq.date+' · # 为可靠收益总榜名次'
    for(const btn of document.querySelectorAll<HTMLButtonElement>('#sort101 button')){
      btn.onclick=()=>{
        const key=btn.dataset.order as Metric
        this.descending=key!==this.order||!this.descending
        this.order=key
        this.list()
      }
    }
    el('closeBook').onclick = () => this.book.close()
    el('closeCompare').onclick = () => this.comparison.close()
    this.search.oninput = () => this.list()
    for (const b of document.querySelectorAll<HTMLButtonElement>('#filters button')) {
      b.onclick = () => {this.filter = b.dataset.filter!; this.list()}
    }
    const matched = data.all.filter(a => a.communityId).length
    el('sourceInfo').textContent = 'KIWI ' + data.version + ' · ' + data.all.length + ' 条具名强化，另有 1 条空名模板未发牌。社区快照 ' +
      data.patch + '（' + data.date + '），' + matched + ' 条精确匹配，另 ' + data.unmatched.length + ' 条只供核对。'
    el('source101').textContent='腾讯 101 数据站 · 海克斯大乱斗强化符文榜 '+data.qq.version+'（'+data.qq.date+'）。按 ID 和中文名匹配 '+
      this.rankedCount+' 条。总榜名次按可靠收益降序，变化对比 '+data.qq.previous+'。登场率为全英雄统计，与本局所选英雄无关。榜单筛选沿用 101 稀有度。'
  }

  lookup(name:string|null) { return name ? this.entries.get(name) : undefined }

  private switchList(ranking:boolean){
    this.ranking=ranking
    el('allCards').setAttribute('aria-pressed',String(!ranking))
    el('rank101').setAttribute('aria-pressed',String(ranking))
    el('sort101').hidden=!ranking
    this.search.placeholder=ranking?'搜强化名、编号或推荐英雄':'搜名称、效果、英文名或编号'
    this.list()
  }

  private list() {
    const list = el('results')
    list.replaceChildren()
    const q = normalize(this.search.value)
    for (const b of document.querySelectorAll<HTMLButtonElement>('#filters button')) {
      b.setAttribute('aria-pressed', String(this.filter === b.dataset.filter))
    }
    for(const btn of document.querySelectorAll<HTMLButtonElement>('#sort101 button')){
      const key=btn.dataset.order as Metric
      btn.setAttribute('aria-pressed',String(key===this.order))
      btn.textContent=metrics[key]+(key===this.order?this.descending?' ↓':' ↑':'')
    }
    const found = this.data.all.filter(a => {
      if(this.ranking&&!a.qq)return false
      if(this.filter!=='all' && (this.ranking?a.qq?.tier:a.tier)!==this.filter)return false
      if(!q)return true
      const fields=this.ranking?[a.name,a.id,...a.qq!.recommended.flatMap(id=>Object.values(this.data.qq.heroes[id]))]:
        [a.name,a.effect,a.en,a.key,a.communityId,a.id,...a.tags]
      return fields.some(s=>normalize(String(s??'')).includes(q))
    })
    // Prefer exact names, then partial names, then matches inside effect text.
    const rank = (a:Augment) => normalize(a.name) === q ? 0 : normalize(a.name).includes(q) ? 1 : 2
    if(this.ranking)found.sort((a,b)=>(a.qq![this.order]-b.qq![this.order])*(this.descending?-1:1)||a.qq!.rank-b.qq!.rank)
    else found.sort((a,b) => rank(a)-rank(b) || a.name.localeCompare(b.name,'zh-CN'))
    el('count').textContent = found.length + ' / ' + (this.ranking?this.rankedCount:this.data.all.length)
    for (const a of found) {
      const row = document.createElement('details')
      row.className = 'result'
      row.dataset.id = String(a.id)
      const title = node('summary','')
      const tier=this.ranking?a.qq!.tier:a.tier
      const badge = node('span',tiers[tier],'grade')
      badge.dataset.tier = tier
      if(this.ranking)title.append(node('span','#'+a.qq!.rank,'totalRank'))
      title.append(badge, node('b',a.name))
      if(this.ranking){
        const value=a.qq![this.order]
        title.append(node('small',percent(value,this.order==='reliable'),value<0?'loss':'gain'))
      }else title.append(node('small', a.tags[0] ?? ''))
      row.append(title, node('p',a.effect), node('small', [a.en, ...a.tags, 'KIWI #' + a.id].filter(Boolean).join(' · ')))
      row.ontoggle = () => {
        if (!row.open) return
        if(!row.querySelector('.stats101'))title.after(stats101(a,this.data.qq))
        for (const other of list.querySelectorAll<HTMLDetailsElement>('details[open]')) {
          if (other !== row) other.open = false
        }
        row.scrollIntoView({block:'nearest'})
      }
      const options = node('div','','line options')
      const {facts,connected,refreshing} = this.view()
      if (connected && !refreshing.length && !facts.cards.includes(a.name)) {
        for (const slot of [0,1,2] as const) {
          const b = document.createElement('button')
          b.textContent = '放' + sides[slot]
          b.onclick = () => this.place(a,slot)
          options.append(b)
        }
      } else {
        options.textContent = facts.cards.includes(a.name) ? '当前候选 · ' + sides[facts.cards.indexOf(a.name)] :
          connected ? '换牌中…' : '已断开，仅可浏览'
      }
      row.append(options)
      list.append(row)
    }
    if (!found.length) list.append(node('p','没有符合条件的海斗强化。试试其他关键词或稀有度。','empty'))
    const extras = this.ranking?[]:this.data.unmatched.filter(a => (this.filter === 'all' || a.tier === this.filter) &&
      [a.name,a.en,a.communityId].some(s=>normalize(s??'').includes(q)))
    if (extras.length) {
      list.append(node('p','以下社区名称尚未匹配 KIWI，不参与选牌。','extra'))
      for (const a of extras) list.append(node('p', tiers[a.tier] + ' · ' + a.name,'extraName'))
    }
    list.scrollTop = 0
  }

  private place(a:Augment,slot:Slot) {
    const {epoch,revision} = this.view().facts
    this.book.close()
    this.send({type:'place',slot,id:a.id,epoch,revision})
  }

  private overview(cards:Augment[]){
    const table=document.createElement('table')
    table.className='compare101'
    const source=this.data.qq
    table.createCaption().textContent='腾讯 101 · '+source.version+' 全英雄统计 · '+source.date
    const header=table.createTHead().insertRow()
    for(const label of ['强化','总榜','可靠收益','登场率']){
      const th=document.createElement('th')
      th.textContent=label
      header.append(th)
    }
    const body=table.createTBody()
    for(const a of cards){
      const line=body.insertRow()
      line.insertCell().textContent=a.name
      const r=a.qq
      if(!r){
        const cell=line.insertCell()
        cell.colSpan=3
        cell.textContent='本期榜单未收录'
        continue
      }
      line.insertCell().textContent='#'+r.rank
      line.insertCell().textContent=percent(r.reliable,true)
      line.insertCell().textContent=percent(r.pickRate)
    }
    return table
  }

  update(view:View) {
    if (!view.comparison) {
      this.shown = false
      this.comparison.close()
      return
    }
    if (this.shown || document.querySelector('dialog[open]')) return
    this.shown = true
    const content = el('analysis')
    content.replaceChildren(this.overview(view.comparison.map(c=>this.entries.get(c.name)!)))
    view.comparison.forEach((record,i)=>{
      const a = this.entries.get(record.name)!
      const card = node('article','')
      const line = node('div','','line')
      const grade = node('span',tiers[a.tier],'grade')
      grade.dataset.tier = a.tier
      line.append(grade,node('b',sides[i] + ' · ' + a.name))
      card.append(line,node('p',a.effect))
      if(a.qq){
        card.append(heroLine(a.qq,this.data.qq))
        if(a.qq.tier!==a.tier)card.append(difference(a))
      }
      for (const c of record.cautions) card.append(node('p','警示 · ' + c,'warning'))
      for (const n of record.notes) card.append(node('p',n,'note'))
      content.append(card)
    })
    el('compareCredit').textContent = (view.facts.champion || '英雄未确认') + ' · KIWI ' + this.data.version +
      ' · 腾讯 101 为全英雄统计 · CommunityDragon / arammayhem.com · CC BY 4.0（社区数据）'
    this.comparison.showModal()
  }
}
