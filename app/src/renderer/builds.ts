import type {Library} from '../shared.js'
import {observedHero} from './call-screen.js'

const el=(id:string)=>document.getElementById(id)!
export function mountBuilds(data:Library){
  const modal=el('buildDialog') as HTMLDialogElement
  const select=el('buildHero') as HTMLSelectElement
  const search=el('buildSearch') as HTMLInputElement
  const results=el('buildResults')
  const builds=data.builds
  const roster=data.roster.slice().sort((a,b)=>a.name.localeCompare(b.name,'zh-Hans-CN'))
  const draw=()=>{
    const hero=Number(select.value)
    const rows=builds.rows[hero]
    results.replaceChildren()
    if(!rows){results.textContent='没有找到这位英雄，请换个名称。';return}
    const display=(label:string,items:string[],sample?:number)=>{
      const card=document.createElement('div')
      const category=document.createElement('small')
      const content=document.createElement('b')
      category.textContent=label+(sample?' · '+sample.toLocaleString('zh-CN')+' 个样本':'')
      content.textContent=items.join('  ·  ')
      card.append(category,content)
      results.append(card)
    }
    rows.core.forEach((c,i)=>display(i?'备选 '+i:'推荐三件套',c.items,c.sample))
    display('常用鞋子 · 按样本量排列',rows.boots.map(s=>s.items[0]))
  }
  const filter=(preferred=0)=>{
    const key=search.value.trim().toLowerCase()
    const heroes=roster.filter(h=>[h.name,h.title,h.alias].some(word=>word.toLowerCase().includes(key)))
    select.replaceChildren(...heroes.map(h=>new Option(h.name+' · '+h.title,String(h.id))))
    if(heroes.some(h=>h.id===preferred))select.value=String(preferred)
    draw()
  }
  el('showBuild').onclick=()=>{
    const hero=observedHero()||Number((el('selfHero') as HTMLSelectElement).value)
    el('buildInfo').textContent='腾讯 101 · 海克斯大乱斗 '+builds.version+' · '+builds.date+' · '+roster.length+' 位英雄'+(hero?' · 已定位当前英雄':'')
    search.value=''
    filter(hero||Number(select.value)||81)
    modal.showModal()
  }
  search.oninput=()=>filter()
  select.onchange=draw
  el('closeBuild').onclick=()=>modal.close()
}
