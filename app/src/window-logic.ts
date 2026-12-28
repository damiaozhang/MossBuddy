// Keep the entire source for transmission. Only OCR uses these candidate ROIs.
export function layouts(width:number,height:number){
  const list:{x:number;y:number;w:number;h:number}[]=[]
  const add=(w:number,h:number,y:number)=>{
    w=Math.round(w);h=Math.round(h);y=Math.round(y)
    if(w<900||h<500||w>width||h>height)return
    const x=Math.round((width-w)/2)
    if(!list.some(r=>Math.abs(r.w-w)<4&&Math.abs(r.h-h)<4&&Math.abs(r.y-y)<4))list.push({x,y,w,h})
  }
  if(width/height>=1.74&&width/height<=1.82)add(width,height,0)
  const h=Math.min(height,width*9/16)
  add(h*16/9,h,(height-h)/2)
  add(h*16/9,h,height-h)
  if(width/height>1.3&&width/height<2.7)add(width,height,0)
  return list
}
export type Band={count:3|4;step:number;top:number;scale:number}
export const regular:Band={count:3,step:368,top:426,scale:1}
// A resized HUD, window chrome or a fourth card can move every title.
// Check the dark card bodies and a shared, centered ink row before running OCR.
export function findBands(pixels:Uint8ClampedArray):Band[]{
  if(pixels.length!==320*180*4)return []
  const found:(Band&{score:number})[]=[]
  const lum=(x:number,y:number)=>{
    const p=(y*320+x)*4
    return (pixels[p]*77+pixels[p+1]*150+pixels[p+2]*29)>>8
  }
  for(const count of [4,3] as const){
    for(const step of [368,344,392,320,416,296,272,440,248]){
      const scale=step/368
      const centers=Array.from({length:count},(_,i)=>Math.round(160+(i-(count-1)/2)*step/6))
      const hw=Math.round(18*scale)
      let strength=0
      for(const x of centers){
        let dark=0,samples=0
        for(let y=54;y<=104;y+=3)for(let dx=-hw;dx<=hw;dx+=3){
          samples++
          if(lum(x+dx,y)<66)dark++
        }
        if(dark<samples*.53){strength=0;break}
        strength+=dark/samples
      }
      if(!strength)continue
      const radius=Math.max(2,Math.round(2*scale))
      for(let mid=63;mid<=87;mid++){
        let score=strength/count*18
        for(const x of centers){
          let ink=0,sum=0,peak=0
          for(let y=mid-radius;y<=mid+radius;y++){
            let line=0
            for(let dx=-hw;dx<=hw;dx++){
              if(lum(x+dx,y)>113){ink++;line++;sum+=dx}
            }
            peak=Math.max(peak,line)
          }
          if(ink<5*scale||peak<3||ink>hw*4||Math.abs(sum/ink)>hw*.52){score=0;break}
          score+=(Math.min(ink,24)-Math.abs(sum/ink)*3)/count
        }
        if(score>0)found.push({count,step,scale,top:Math.round((mid+.5)*6-18*scale),score})
      }
    }
  }
  const best=found.sort((a,b)=>b.score-a.score)
  const bands:Band[]=[]
  for(const b of best){
    if(bands.some(a=>a.count===b.count&&a.step===b.step&&Math.abs(a.top-b.top)<13))continue
    bands.push(b)
    if(bands.length===5)break
  }
  return bands
}
// Fixed reference geometry for the Chinese 16:9 offer layouts.
export function hasPanel(rgba:Uint8ClampedArray,count:3|4=3){
  if(rgba.length!==320*180*4)return false
  for(const x of count===3?[99,160,221]:[68,129,191,252]){
    let dark=0
    for(let y=43;y<112;y++)for(let j=x-18;j<x+18;j++){
      const p=(y*320+j)*4
      if(Math.max(rgba[p],rgba[p+1],rgba[p+2])<55)dark++
    }
    if(dark<36*69*.54)return false
    for(const d of [-25,25]){
      let sum=0
      for(let y=46;y<109;y++)for(let j=x+d-2;j<=x+d+2;j++){
        const p=(y*320+j)*4
        sum+=rgba[p]+rgba[p+1]+rgba[p+2]
      }
      if(sum<63*5*3*54)return false
    }
  }
  return true
}
export function titleMask(data:Uint8ClampedArray,n=3){
  const width=316*n-62
  if(data.length!==width*36*4)return
  const mask=new Uint8Array(254*36*n)
  for(let k=0;k<n;k++){
    let count=0,edge=0
    for(let y=0;y<36;y++)for(let x=0;x<254;x++){
      const p=(y*width+k*316+x)*4
      if((data[p]*77+data[p+1]*150+data[p+2]*29)>154*256){
        mask[(k*36+y)*254+x]=1
        count++
        if(y<4)edge++
      }
    }
    if(count<90||count>3100||edge>100)return
  }
  return mask
}
export function sameTitles(a:Uint8Array,b:Uint8Array){
  const n=a.length/(254*36)
  if(a.length!==b.length||(n!==3&&n!==4))return false
  for(let k=0;k<n;k++){
    let differences=0,ink=0
    for(let i=k*254*36;i<(k+1)*254*36;i++){
      differences+=a[i]^b[i]
      ink+=a[i]+b[i]
    }
    if(differences>Math.max(85,ink*.18))return false
  }
  return true
}

// No identity is carried across sources. A different direct observation
// immediately invalidates the old pair, even if the next frame is obscured.
export class HeroHistory{
  private hits:{at:number;id:number}[]=[]
  observe(now:number,id?:number){
    this.hits=this.hits.filter(hit=>now-hit.at<=75000)
    if(id){
      if(this.hits.at(-1)?.id!==id)this.hits=[]
      this.hits.push({at:now,id})
      this.hits=this.hits.slice(-2)
    }
    return id??(this.hits.length===2?this.hits[1].id:undefined)
  }
}
