import {createPortraitReader} from './portrait.js'
import {HeroHistory,hasPanel,layouts,regular,sameTitles,titleMask,type Band} from '../window-logic.js'
import type {ReplayHero} from '../shared.js'

function surface(w:number,h:number){
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  return c.getContext('2d',{willReadFrequently:true})!
}
type View=ReturnType<typeof layouts>[number]
type Panel={mask:Uint8Array;band:Band;view:View}
type Candidate=Panel&{since:number;retry:number;tries:number;partial?:(number|null)[];ids?:number[];sent?:boolean}
// Short names with only one ideograph are sometimes dropped at 1.5×.
// Try a larger natural-contrast rendering before changing the threshold.
const scales=[1.5,2.1,1.7,2,1.6,1.8,1.25,1.875]
function draw(ctx:CanvasRenderingContext2D,v:HTMLVideoElement,view:View,b:Band,zoom:number){
  const w=Math.round((316*b.count-62)*zoom),h=Math.round(36*zoom)
  if(ctx.canvas.width!==w)ctx.canvas.width=w
  if(ctx.canvas.height!==h)ctx.canvas.height=h
  ctx.imageSmoothingQuality='high'
  ctx.fillStyle='black';ctx.fillRect(0,0,w,h)
  for(let i=0;i<b.count;i++){
    const x=960+(i-(b.count-1)/2)*b.step-127*b.scale
    ctx.drawImage(v,view.x+x*view.w/1920,view.y+b.top*view.h/1080,
      254*b.scale*view.w/1920,36*b.scale*view.h/1080,i*316*zoom,0,254*zoom,h)
  }
  return ctx.getImageData(0,0,w,h)
}

// Inspect only the selected stream. No extra capture or cloud request is made
// by the detector. Keep a single OCR request outstanding and check it twice.
export function watchOffers(video:HTMLVideoElement,roster:ReplayHero[],active:()=>boolean,
  publish:(hero:number,ids:number[],ms:number,leaving?:true)=>void){
  const probe=surface(320,180),strip=surface(886,36),ocr=surface(1,1),hud=surface(534,300)
  const recognize=createPortraitReader(roster,true),history=new HeroHistory()
  let lastPortrait=-Infinity,hero=0,busy=false,closed=false,live=false,lastKey='',lastSeen=-Infinity
  let item:Candidate|undefined,views:View[]=[],shape='',lastFrame=-1,frameAt=performance.now(),warm=frameAt
  const valid=()=>!closed&&active()&&video.readyState>=2&&video.videoWidth>0
  function panel():Panel|undefined{
    const next=video.videoWidth+'x'+video.videoHeight
    if(next!==shape){shape=next;views=layouts(video.videoWidth,video.videoHeight)}
    for(const view of views){
      probe.drawImage(video,view.x,view.y,view.w,view.h,0,0,320,180)
      const pixels=probe.getImageData(0,0,320,180).data
      for(const count of [4,3] as const){
        if(!hasPanel(pixels,count))continue
        const band={...regular,count}
        const mask=titleMask(draw(strip,video,view,band,1).data,count)
        if(mask)return {mask,view,band}
        break
      }
    }
  }
  let finishing:Uint8Array|undefined
  function clear(leaving?:true){
    // Selection closes the panel. Let an audible reason finish, but interrupt
    // it as soon as another title appears or the source is detached.
    if(live||(!leaving&&finishing))publish(0,[],0,leaving)
    if(!leaving)finishing=undefined
    else if(live)finishing=item?.mask
    live=false
    item=undefined
  }
  function identify(now:number,view:View){
    lastPortrait=now
    if(!roster.length)return
    hud.drawImage(video,view.x,view.y,view.w,view.h,0,0,hud.canvas.width,hud.canvas.height)
    history.observe(now,recognize(hud.canvas))
    hero=history.observe(now)??0
  }
  const current=(target:Candidate)=>{
    if(!valid()||item!==target)return false
    const p=panel()
    return !!p&&sameTitles(target.mask,p.mask)
  }
  async function read(target:Candidate){
    busy=true
    try{
      const count=target.band.count
      const zoom=scales[target.tries++%scales.length]
      const {data,width,height}=draw(ocr,video,target.view,target.band,zoom)
      const gray=new Uint8Array(width*height)
      const gain=zoom===2?2:zoom===1.8?3:1
      for(let i=0,j=0;i<gray.length;i++,j+=4){
        const y=(77*data[j]+150*data[j+1]+29*data[j+2])>>8
        gray[i]=Math.max(0,Math.min(255,(gain===1?255:gain===2?380:500)-gain*y))
      }
      warm=performance.now()
      const result=await window.vision.scan(width,height,gray,count===4?4:undefined)
      if(!result||result.error||!current(target))return
      const cells=count===4?result.quartet:result.ids
      if(cells?.length!==count)return
      // Merge exact matches by column only while the entire title mask is stable.
      // A contradictory reading invalidates the earlier pass, never infer a missing card.
      const prev=target.partial
      const conflict=prev&&cells.some((id,i)=>id&&prev[i]&&id!==prev[i])
      const slots=prev&&!conflict?cells.map((id,i)=>id??prev[i]):[...cells]
      const known=slots.filter(Boolean)
      if(new Set(known).size!==known.length){target.partial=undefined;return}
      target.partial=slots
      if(slots.every(Boolean))target.ids=slots as number[]
    }catch{/* a manual scan or a change of source can cancel Windows OCR */}
    finally{
      busy=false
      target.retry=performance.now()+(target.tries<4?0:target.tries<8?200:1000)
    }
  }
  const tick=()=>{
    const now=performance.now()
    if(!valid()){clear();return}
    const seq=video.getVideoPlaybackQuality().totalVideoFrames
    if(seq===lastFrame){if(now-frameAt>1200)clear();return}
    lastFrame=seq;frameAt=now
    const next=panel()
    if(!next){
      if(now-lastSeen>160)clear(true)
      if(now-lastSeen>1400)lastKey=''
      if(views.length&&now-lastPortrait>(hero?4400:1300))identify(now,views[0])
      // The worker normally exits after 15 s idle. Keep it warm during screen sharing.
      if(!busy&&now-warm>11000){
        warm=now;busy=true
        void window.vision.scan(32,32,new Uint8Array(1024)).catch(()=>{}).finally(()=>{busy=false})
      }
      return
    }
    lastSeen=now
    if(!item||!sameTitles(item.mask,next.mask)){
      if(!finishing||!sameTitles(finishing,next.mask))clear()
      item={...next,since:now,retry:0,tries:0}
      lastPortrait=-Infinity
    }
    if(item.sent)return
    if(!busy&&!item.ids&&now>=item.retry)void read(item)
    if(now-lastPortrait>(hero?1800:130))identify(now,next.view)
    if(!item.ids||now-item.since<85||roster.length>0&&!hero&&now-item.since<430)return
    const key=item.ids.join('/')
    item.sent=true
    if(lastKey===key)return
    finishing=undefined
    live=true;lastKey=key
    publish(hero,item.ids,Math.min(10000,Math.round(now-item.since)))
  }
  const timer=window.setInterval(()=>{
    try{tick()}catch{clear()}
  },70)
  return ()=>{closed=true;window.clearInterval(timer);clear()}
}
