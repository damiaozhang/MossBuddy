import type { ReplayHero } from '../shared.js'

// Only search the player's bottom HUD. Ignore the minimap, team and kill feed.
const disk:{x:number,y:number}[]=[]
for(let y=0;y<12;y++)for(let x=0;x<12;x++){
  if((x-5.5)**2+(y-5.5)**2<=24)disk.push({x:(x-5.5)/12,y:(y-5.5)/12})
}
function normalize(v:Float32Array){
  let sum=0,total=0
  for(let i=0;i<v.length;i++)sum+=v[i]
  const avg=sum/v.length
  for(let i=0;i<v.length;i++){v[i]-=avg;total+=v[i]*v[i]}
  if(total<100*v.length)return false
  const mag=1/Math.sqrt(total)
  for(let i=0;i<v.length;i++)v[i]*=mag
  return true
}
function dot(a:Float32Array,b:Float32Array){
  let n=0
  for(let i=0;i<a.length;i++)n+=a[i]*b[i]
  return n
}

export function createPortraitReader(roster:ReplayHero[],hud=false){
  // In the live HUD a shield badge and the level indicator cover the lower arc.
  const indices=disk.map((_,i)=>i).filter(i=>!hud||disk[i].y<.31&&(disk[i].x>=-.16||disk[i].y<=.03))
  const points=indices.map(i=>disk[i])
  const coarse=points.map((_,i)=>i).filter(i=>{
    const p=points[i]
    return Math.round(p.x*12+5.5)%2===0&&Math.round(p.y*12+5.5)%2===0
  })
  const refs=roster.map(h=>{
    const feature=atob(h.feature)
    const sample=Float32Array.from(indices.flatMap(i=>[0,1,2].map(k=>feature.charCodeAt(i*3+k))))
    const quick=Float32Array.from(coarse.flatMap(i=>[sample[i*3],sample[i*3+1],sample[i*3+2]]))
    normalize(quick);normalize(sample)
    return {id:h.id,sample,quick}
  })
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!
  const fast=new Float32Array(coarse.length*3),fine=new Float32Array(points.length*3)
  return (image:HTMLCanvasElement)=>{
    const scale=Math.min(1,300/image.height,800/image.width)
    const width=canvas.width=Math.round(image.width*scale)
    const height=canvas.height=Math.round(image.height*scale)
    if(height<150||width<height)return
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(image,0,0,width,height)
    const top=Math.floor(.76*height)
    const rgb=ctx.getImageData(0,top,width,height-top).data
    function extract(x:number,y:number,d:number,buf:Float32Array){
      for(let i=0;i<buf.length/3;i++){
        const p=points[buf===fast?coarse[i]:i]
        const ax=x+p.x*d-.5,ay=y+p.y*d-.5
        const px=Math.floor(ax),py=Math.floor(ay)
        if(px<0||py<top||py+1>=height||px+1>=width)return false
        const k=4*((py-top)*width+px)
        const fx=ax-px,fy=ay-py
        for(let c=0;c<3;c++){
          const a=k+c,b=a+4*width
          buf[i*3+c]=(rgb[a]*(1-fx)+rgb[a+4]*fx)*(1-fy)+(rgb[b]*(1-fx)+rgb[b+4]*fx)*fy
        }
      }
      return normalize(buf)
    }
    const peaks=refs.map(()=>({x:0,y:0,d:0,score:0}))
    for(let d=height*(hud ? .062 : .045);d<=height*.15;d*=1.15){
      const step=hud?2:Math.max(2,Math.round(d/9))
      for(let y=height-d*.43;y>(hud?height-d*.98:height*.85);y-=step){
        for(let x=hud?width*.5-d*3.75:width*.24;x<(hud?width*.5-d*2.35:width*.49);x+=step){
          if(!extract(x,y,d,fast))continue
          for(let i=0;i<refs.length;i++){
            const score=dot(fast,refs[i].quick)
            if(score>peaks[i].score)peaks[i]={x,y,d,score}
          }
        }
      }
    }
    const winners=peaks.map((p,i)=>({...p,i})).sort((a,b)=>b.score-a.score).slice(0,20)
    let id=0,first=0,second=0
    for(const pick of winners){
      if(pick.score<.62)break
      let score=0
      const dist=Math.ceil(pick.d/14)
      const step=hud ? .5 : 1
      for(let dx=-dist;dx<=dist;dx+=step)for(let dy=-dist;dy<=dist;dy+=step){
        for(const ratio of [.92,1,1.08]){
          if(extract(pick.x+dx,pick.y+dy,pick.d*ratio,fine))
            score=Math.max(score,dot(fine,refs[pick.i].sample))
        }
      }
      if(score>first){second=first;first=score;id=refs[pick.i].id}
      else second=Math.max(second,score)
    }
    // The HUD reader also requires agreement on two frames before use.
    return first>=.81&&first-second>=.06||hud&&first>=.86&&first-second>=.02?id:undefined
  }
}
