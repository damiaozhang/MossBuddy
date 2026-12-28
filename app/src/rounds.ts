import type {Moment,ReviewNote} from './shared.js'

export const stamp=(s:number)=>[Math.floor(s/60),Math.floor(s)%60].map(n=>String(n).padStart(2,'0')).join(':')
export function groupMoments(moments:Moment[]){
  let round=0
  return moments.map((shot,i)=>{
    const previous=moments[i-1]
    const changed=shot.ids.map((id,k)=>id!==previous?.ids[k])
    if(!previous || previous.ids.length!==shot.ids.length || shot.at-previous.at>45 || changed.every(Boolean))round++
    return {round,changed}
  })
}
export function recordChoice(notes:ReviewNote[],groups:{round:number}[],index:number,slot:ReviewNote['mine']){
  if(slot!==null)for(let i=0;i<notes.length;i++){
    if(groups[i].round===groups[index].round)notes[i].mine=null
  }
  notes[index].mine=slot
}
export function priorHero(history:{at:number;id:number}[],at:number){
  const hits=history.filter(h=>h.at<=at && at-h.at<=75)
  const last=hits.at(-1)
  return last&&last.id===hits.at(-2)?.id?last.id:undefined
}
export function gainLabel(value:number|null|undefined){
  return value==null?'样本不足':(value>0?'+':'')+value.toFixed(2)+'%'
}
