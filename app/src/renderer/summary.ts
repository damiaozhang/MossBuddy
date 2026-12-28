import type {Explanation,Library,Moment,ReviewNote,Slot} from '../shared.js'
import {stamp,recordChoice,gainLabel,groupMoments} from '../rounds.js'

export type Shot=Moment&{image:string;portrait?:number;prior?:number;note:ReviewNote;info?:Explanation}
const el=(id:string)=>document.getElementById(id)!
const dialog=el('summary') as HTMLDialogElement
const list=el('summaryRows')
const filters=el('summaryFilters').querySelectorAll<HTMLButtonElement>('button')
const save=el('saveReport') as HTMLButtonElement
const play=el('playLast') as HTMLButtonElement
const notice=(message:string)=>{el('summaryNotice').textContent=message}
const make=<K extends keyof HTMLElementTagNameMap>(tag:K,text:string,cls='')=>{
  const node=document.createElement(tag)
  node.className=cls
  node.textContent=text
  return node
}
const diff=(s:Shot)=>s.note.mine!==null&&s.info?.slot!==undefined&&s.info.slot!==s.note.mine

export function mountSummary(data:Library,state:()=>{id:number;shots:Shot[];cursor:number;complete:boolean;partial:boolean},jump:(i:number,lastOnly:boolean)=>void){
  const heroes=new Map(data.roster.map(h=>[h.id,h.name]))
  const cards=new Map(data.all.map(a=>[a.id,a.name]))
  let filter='all',loading=false
  const render=()=>{
    if(!dialog.open)return
    const {shots,cursor,complete,partial}=state()
    const groups=groupMoments(shots)
    const all=shots.length
    const changed=shots.filter(diff).length
    const count=shots.filter(s=>s.note.mine!==null).length
    const marked=shots.filter(s=>s.note.star).length
    el('summaryStats').textContent=(partial?'部分结果 · ':complete?'':'分析中 · ')+
      (groups.at(-1)?.round??0)+' 轮 / '+all+' 组　已选 '+count+' · 重点 '+marked+' · 分歧 '+changed
    filters.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filterShot===filter)))
    play.disabled=!complete||!all
    save.disabled=loading||!all
    list.replaceChildren()
    shots.forEach((s,i)=>{
      const {round,changed}=groups[i]
      const last=groups[i+1]?.round!==round
      if((filter==='star'&&!s.note.star)||(filter==='last'&&!last)||(filter==='diff'&&!diff(s)))return
      const title=stamp(s.at)+' · 第 '+round+' 轮'
      const row=make('article','','moment'+(cursor===i?' current':''))
      row.dataset.row=String(i)
      const header=make('div','','momentTop')
      const link=make('button',title+' ↗','jump')
      link.title='定位至第 '+(i+1)+' 组'
      link.onclick=()=>{dialog.close();jump(i,false)}
      const star=make('button',s.note.star?'★ 重点':'☆ 标记','star')
      star.setAttribute('aria-pressed',String(s.note.star))
      star.setAttribute('aria-label',title+' 重点')
      star.onclick=()=>{s.note.star=!s.note.star;render();notice(s.note.star?'已标记为重点，导出时会保留。':'已取消重点。')}
      const name=s.note.hero?heroes.get(s.note.hero)??'待核对':'待核对'
      const via=s.note.via==='recent'?' · 近期':s.note.via==='manual'?' · 手动':''
      header.append(link,make('span',name+via),star)
      const options=make('div','','momentCards')
      s.ids.forEach((id,k)=>{
        const value=s.info?.gains?.[k]
        const label=cards.get(id!)??'—'
        const box=make('button','','momentCard')
        const labels:string[]=[]
        if(groups[i-1]?.round===round&&changed[k])labels.push('换入')
        if(s.info?.slot===k){labels.push('建议');box.classList.add('best')}
        if(s.note.mine===k)labels.push('我选')
        box.setAttribute('aria-pressed',String(s.note.mine===k))
        box.title='记录我选了'+label+'，再次点击撤销'
        box.append(make('b',label),make('small',s.info?gainLabel(value):'—'),make('span',labels.join(' · ')||(s.ids.length===4?['第一张','第二张','第三张','第四张']:['左','中','右'])[k]))
        box.onclick=()=>{
          const clear=s.note.mine===k
          recordChoice(shots.map(item=>item.note),groups,i,clear?null:k as Slot|3)
          render()
          notice(clear?'已撤销本轮选择。':'第 '+round+' 轮记录为「'+label+'」。'+(diff(s)?'与建议不同，可结合当时的装备再看。':''))
        }
        options.append(box)
      })
      row.append(header,options)
      if(diff(s))row.append(make('small','选择与建议不同 · 点时间回看','divergence'))
      else if(!s.note.hero)row.append(make('small','点时间回看，可手动校正该组英雄。'))
      else if(s.info?.slot===undefined)row.append(make('small',s.info?.close?'数据接近，未定首选。':'缺少足够样本。'))
      list.append(row)
    })
    if(!list.childElementCount)list.append(make('p',filter==='star'?'还没有重点。点「标记」可收藏任意一组。':'暂无分歧。记录你的选择后可在这里对照。','nothing'))
  }
  filters.forEach(b=>b.onclick=()=>{filter=b.dataset.filterShot!;render();list.scrollTop=0})
  play.onclick=()=>{
    const groups=groupMoments(state().shots)
    const first=groups.findIndex((g,i)=>groups[i+1]?.round!==g.round)
    if(first>=0){dialog.close();jump(first,true)}
  }
  save.onclick=async()=>{
    const {id,shots}=state()
    loading=save.disabled=true
    const result=await window.film.save(id,shots.map(s=>s.note)).catch(()=>'failed')
    loading=save.disabled=false
    if(id!==state().id)return
    notice(result==='saved'?'已保存全部分组、选择及理由，未包含截图或文件路径。':result==='cancelled'?'已取消导出。':'保存失败，请选择可写入的本机 HTML 文件。')
  }
  el('closeSummary').onclick=()=>dialog.close()
  return {
    render,
    open(){
      filter='all'
      dialog.showModal()
      render()
      list.querySelector('.current')?.scrollIntoView({block:'nearest'})
      notice('点卡片记录我的选择，每轮保留一张。点时间回看。关闭录像前可导出全部记录。')
    },
    reset(){if(dialog.open)dialog.close();list.replaceChildren()}
  }
}
