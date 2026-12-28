import {findBands,hasPanel,titleMask,sameTitles} from '../window-logic.js'
// Read only on request. Check the title pixels again before accepting a result.
export async function readOffer(v:HTMLVideoElement,current:()=>boolean){
  const began=performance.now()
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!
  const width=v.videoWidth,height=v.videoHeight
  if(Math.abs(width/height-16/9)<.09){
    canvas.width=320;canvas.height=180
    ctx.drawImage(v,0,0,320,180)
    const sample=ctx.getImageData(0,0,320,180).data
    const bands=findBands(sample)
    const count=bands[0]?.count??(hasPanel(sample)?3:0)
    if(count){
      const sw=316*count-62
      const read=(zoom:number)=>{
        canvas.width=sw*zoom;canvas.height=36*zoom
        ctx.imageSmoothingQuality='high'
        for(let i=0;i<count;i++){
          ctx.drawImage(v,((count===4?281:465)+i*368)*width/1920,426*height/1080,254*width/1920,36*height/1080,
            i*316*zoom,0,254*zoom,canvas.height)
        }
        return ctx.getImageData(0,0,canvas.width,canvas.height).data
      }
      const original=titleMask(read(1),count)
      if(original)for(const zoom of [1.5,2,1.6]){
        const pixels=read(zoom)
        const gray=new Uint8Array(canvas.width*canvas.height)
        for(let i=0,p=0;i<gray.length;i++,p+=4)gray[i]=255-((pixels[p]*77+pixels[p+1]*150+pixels[p+2]*29)>>8)
        const result=await window.vision.scan(canvas.width,canvas.height,gray,count===4?4:undefined)
        if(!current()||!result||result.error||performance.now()-began>2200)return []
        const latest=titleMask(read(1),count)
        if(!latest||!sameTitles(original,latest))return []
        const hits=count===4?result.quartet:result.ids
        if(hits&&hits.length===count&&hits.every(Boolean))return hits as number[]
      }
      if(count===4&&original)return []
    }
  }
  const w=canvas.width=Math.min(1920,v.videoWidth)
  const h=canvas.height=Math.min(950,Math.round(v.videoHeight*w/v.videoWidth*.38))
  const capture=()=>{
    ctx.drawImage(v,0,.30*v.videoHeight,v.videoWidth,.38*v.videoHeight,0,0,w,h)
    const data=ctx.getImageData(0,0,w,h).data
    const gray=new Uint8Array(w*h)
    for(let i=0,j=0;i<gray.length;i++,j+=4)gray[i]=(data[j]+data[j+1]*2+data[j+2])>>2
    return gray
  }
  for(let pass=0;pass<2&&current();pass++){
    const gray=capture()
    const r=await window.vision.scan(w,h,gray,'offer')
    if(!current()||performance.now()-began>2200)return []
    const hits=r?.quartet??r?.ids
    if(!hits||hits.some(x=>!x))return []
    const now=capture()
    let diff=0,ink=0
    for(let i=0;i<gray.length;i+=3){
      if(gray[i]>170||now[i]>170){ink++;if(Math.abs(gray[i]-now[i])>80)diff++}
    }
    if(diff>ink*.18)continue
    return hits as number[]
  }
  return []
}
