import {hasPanel,layouts,HeroHistory,regular,findBands,type Band,sameTitles,titleMask} from '../window-logic.js'
import type {Library,BoardIDs} from '../shared.js'
import type {Cues} from './cues.js'
import {observed,monitorState} from './call-screen.js'

const el=(id:string)=>document.getElementById(id)!
const set=(id:string,text:string)=>{el(id).textContent=text}
const select=el('selfHero') as HTMLSelectElement
const frame=el('frame') as HTMLCanvasElement
const preview=frame.getContext('2d')!
function surface(width:number,height:number){
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  return canvas.getContext('2d',{willReadFrequently:true})!
}
function drawText(g:CanvasRenderingContext2D,source:HTMLVideoElement|HTMLCanvasElement,w:number,h:number,scale:number,band:Band,left=0,top=0){
  g.imageSmoothingQuality='high'
  g.fillStyle='#000'
  g.fillRect(0,0,g.canvas.width,g.canvas.height)
  for(let i=0;i<band.count;i++){
    const center=960+(i-(band.count-1)/2)*band.step
    g.drawImage(source,left+(center-127*band.scale)*w/1920,top+band.top*h/1080,254*band.scale*w/1920,36*band.scale*h/1080,
      i*316*scale,0,254*scale,g.canvas.height)
  }
}
type IDs=BoardIDs
type Candidate={band:Band;mask:Uint8Array;at:number;firstFrame:number;ids?:IDs;done?:boolean;missing?:boolean;retryAt:number;retries:number}
export function watchWindow(video:HTMLVideoElement,data:Library,locate:(f:HTMLCanvasElement)=>number|undefined,
  results:(ids?:IDs)=>number,cues:Cues,fail:(reason:string)=>void){
  const small=surface(320,180),titles=surface(886,36),ocr=surface(1,1)
  const history=new HeroHistory()
  let activeBand=regular
  let width=frame.width,height=frame.height
  let options=layouts(width,height)
  let roi=options[0]??{x:0,y:0,w:width,h:height},w=roi.w,h=roi.h
  frame.width=w;frame.height=h
  let suspended=false,lastProbe=-Infinity,ocrFailed=false,retryOCR=0,errors=0
  function paint(){preview.drawImage(video,roi.x,roi.y,w,h,0,0,w,h)}
  function use(view:typeof roi){
    if(view===roi)return
    roi=view
    w=frame.width=roi.w
    h=frame.height=roi.h
    window.diag.event('识别布局',w,h,roi.x,roi.y)
    lastPortrait=-Infinity
    confirmed=false
  }
  let candidate:Candidate|undefined,closed=false,muted=cues.muted,available=false,busy=false
  let enabled=false,started=false,black=false
  const toggle=el('toggleGuide') as HTMLButtonElement
  const mute=el('cueMute') as HTMLButtonElement
  window.diag.event('监测窗口',w,h,Number(cues.dynamic))
  let lastPortrait=-Infinity,lastPreview=-Infinity,lastRead=-Infinity,lastSeen=-Infinity
  let lastKey='',lastMask:Uint8Array|undefined,lastHero:number|undefined,hiddenHero=false,confirmed=false
  let timer:ReturnType<typeof setTimeout>|undefined
  let lastTime=video.currentTime,changedAt=performance.now()
  const current=(item:Candidate)=>!closed&&candidate===item
  function clean(keepVoice=false){
    observed(Number(select.value)||lastHero||0,[])
    if(!keepVoice)cues.stop()
    candidate=undefined
    results()
    el('matches').querySelectorAll('div').forEach(d=>d.classList.remove('highlight'))
    set('fastText','等待三选一或四选一画面…')
    set('fastTime','')
    set('scanData','腾讯 101 · '+data.qq.version+' · 英雄历史样本')
  }
  function heroLabel(){
    const id=Number(select.value)||lastHero
    const hero=data.roster.find(row=>row.id===id)
    set('heroSource',select.value?'手动指定':hero?(hiddenHero?'近期头像 · ':'识别到 ')+hero.name:'等待底部英雄头像')
    return hero?.id
  }
  function portrait(now:number){
    lastPortrait=now
    const direct=locate(frame)
    lastHero=history.observe(now,direct)
    confirmed=!!history.observe(now)
    hiddenHero=!direct&&!!lastHero
    heroLabel()
    if(!candidate?.done&&!candidate?.ids)observed(Number(select.value)||lastHero||0,[])
  }
  function label(){
    set('sourceTag','窗口比较 · '+(!available?'仅文字':!enabled?(started?'讲解已暂停':'等待手动开启'):muted?'已静音':cues.dynamic?'动态讲解':'短报已开'))
    toggle.disabled=!available
    toggle.setAttribute('aria-pressed',String(enabled))
    toggle.textContent=enabled?'暂停讲解':started?'继续讲解':'开启讲解'
    mute.hidden=!enabled
    set('cueMute',muted?'恢复语音':'静音')
    el('cueMute').setAttribute('aria-pressed',String(muted))
  }
  toggle.onclick=()=>{
    if(closed||!available)return
    enabled=!enabled
    window.diag.event(!enabled?'暂停讲解':started?'继续讲解':'开启讲解')
    cues.setEnabled(enabled)
    if(enabled){
      started=true
      muted=false
      cues.mute(false)
      lastKey=''
      // Recheck the current titles after a pause, even on a static window.
      if(candidate?.done)candidate={...candidate,done:false,at:performance.now()}
    }
    label()
  }
  el('cueMute').onclick=()=>{
    muted=!muted
    window.diag.event(muted?'讲解静音':'讲解取消静音')
    cues.mute(muted)
    label()
  }
  const corrected=()=>{clean();lastKey='';heroLabel();window.diag.event('手选英雄',Number(select.value))}
  select.addEventListener('change',corrected)
  el('fastPanel').hidden=false
  set('guideTitle',cues.dynamic?'MOSS-Live · 实时讲解':'MOSS-Live · 本地短报')
  el('guideInfo').hidden=!cues.dynamic
  document.body.classList.add('comparing')
  label()
  clean()
  void cues.ready.then(ok=>{
    if(closed)return
    available=ok
    label()
    if(!ok){window.diag.event('音频设备错误');set('fastTime','短语音不可用，请检查音频设备及本地语音包。')}
  })
  function panel(now:number){
    const list=[roi,...options.filter(v=>v!==roi)]
    for(const view of list){
      small.drawImage(video,view.x,view.y,view.w,view.h,0,0,320,180)
      const pixels=small.getImageData(0,0,320,180).data
      if(view===roi&&now-lastProbe>320){
        lastProbe=now
        let bright=0
        for(let i=0;i<pixels.length;i+=64)if(pixels[i]+pixels[i+1]+pixels[i+2]>65)bright++
        if(black!==(bright<8)){
          black=bright<8
          window.diag.event(black?'画面全黑':'画面恢复')
          monitorState(black?'画面全黑 · 请检查来源或改用无边框模式':'')
        }
        set('scanTip',black?'画面全黑，请切换为无边框窗口并保持可见。':'监测中 · 保留底部头像和全部卡名。')
      }
      const sample=(band:Band)=>{
        const sw=316*band.count-62
        if(titles.canvas.width!==sw)titles.canvas.width=sw
        drawText(titles,video,view.w,view.h,1,band,view.x,view.y)
        const mask=titleMask(titles.getImageData(0,0,sw,36).data,band.count)
        if(mask){activeBand=band;use(view)}
        return mask
      }
      // Reroll animations can pin an adaptive crop several pixels above the
      // names. Give the full card layout priority as soon as it settles.
      if(hasPanel(pixels)){
        const mask=sample(regular)
        if(mask)return mask
      }
      if(candidate&&view===roi){
        const same=sample(candidate.band)
        if(same&&sameTitles(candidate.mask,same))return same
      }
      const bands=findBands(pixels)
      if(bands.length){
        if(bands.some(b=>b.count===4)){
          const four=sample({...regular,count:4})
          if(four)return four
        }
        for(const band of bands){
          if(band.count===3&&band.step===regular.step&&Math.abs(band.top-regular.top)<=10){
            const centered=sample(regular)
            if(centered)return centered
          }
          const mask=sample(band)
          if(mask)return mask
        }
      }
    }
  }
  function disableOCR(){
    if(closed||ocrFailed)return
    clean()
    ocrFailed=true
    window.diag.event('OCR异常')
    retryOCR=performance.now()+Math.min(30000,2000*2**Math.min(4,errors++))
    const msg='中文 OCR 暂不可用，正在重试 · 可口述卡名'
    monitorState(msg)
    set('scanTip',msg)
  }
  function warmup(now:number){
    if(busy||now-lastRead<11500)return
    lastRead=now
    busy=true
    void window.vision.scan(32,32,new Uint8Array(1024)).then(r=>{
      if(!closed&&r.error)disableOCR()
      else if(!closed&&errors){errors=0;window.diag.event('监测恢复')}
    }).catch(()=>{if(!closed)disableOCR()}).finally(()=>{busy=false})
  }
  async function read(item:Candidate){
    busy=true
    lastRead=performance.now()
    try{
      const n=item.band.count
      const hits=Array.from({length:n},()=>new Set<number>())
      const scales=w<1500?[2.4,1.5,2,1.8,1.25,2.15,1.65]:[1.5,2.4,2]
      for(const requested of scales){
        const strip=316*n-62
        const scale=Math.min(2559/strip,requested)
        // Assigning to canvas.height truncates the *property*, not the RHS.
        // The OCR bridge must get exactly the integer dimensions of this image.
        ocr.canvas.width=Math.round(strip*scale)
        ocr.canvas.height=Math.round(36*scale)
        const {width,height}=ocr.canvas
        drawText(ocr,frame,w,h,scale,item.band)
        const raw=ocr.getImageData(0,0,width,height).data
        const gray=new Uint8Array(width*height)
        for(let i=0,p=0;i<gray.length;i++,p+=4){
          const y=(raw[p]*77+raw[p+1]*150+raw[p+2]*29)>>8
          const value=scale===2?380-y*2:scale===1.8?500-y*3:scale===2.15?680-y*4:
            scale===1.65?380-y*3:255-y
          gray[i]=Math.max(0,Math.min(255,value))
        }
        const reply=await window.vision.scan(width,height,gray,n===4?4:undefined)
        if(!current(item))return
        if(reply.error)return disableOCR()
        const cells=n===4?reply.quartet:reply.ids
        if(!cells||cells.length!==n)continue
        if(!cells.includes(null)&&new Set(cells).size===n){
          item.ids=cells as IDs
          return
        }
        // The same frozen title strip is rendered at several scales. Merge
        // unique exact matches by slot only within this frame, never across rerolls.
        cells.forEach((id,i)=>{if(id!==null)hits[i].add(id)})
        if(hits.every(s=>s.size===1)){
          const ids=hits.map(s=>[...s][0])
          if(new Set(ids).size===n){
            item.ids=ids as IDs
            return
          }
        }
      }
      item.retryAt=performance.now()+[15,80,180,400][Math.min(3,item.retries++)]
      if(item.retries===1||item.retries%20===0)window.diag.event('卡名重试',item.retries)
      set('scanTip','卡名未读全，正在重试。请保持 16∶9，移开遮挡。')
      if(item.retries>=2)monitorState('卡名未读全 · 移开遮挡，正在重试')
    }catch{if(current(item))disableOCR()}
    finally{busy=false}
  }
  async function publish(item:Candidate,hero:number){
    item.done=true
    const ids=item.ids!
    observed(hero,ids.map(Number))
    const decision=await window.reviewVoice.explain({hero,ids}).catch(()=>null)
    if(!current(item))return
    const fresh=panel(performance.now())
    if(!fresh||!sameTitles(item.mask,fresh)){clean();return}
    results(ids)
    set('scanTip','已核对 '+ids.length+' 张牌 · 换牌自动更新。')
    set('fastText',decision?.text??'当前画面无法比较。')
    set('scanData',decision?.evidence??'腾讯 101')
    const slot=decision?.slot
    if(slot!==undefined)el('matches').children[slot].classList.add('highlight')
    const key=[hero,...ids].join('/')
    const elapsed=()=>Math.round(performance.now()-item.at)
    const label='首帧至比较 '+elapsed()+' ms'
    set('fastTime',label)
    window.diag.event(ids.length===4?'四选一结果':'识别结果',hero,...ids.map(n=>n??0),slot??ids.length,elapsed(),item.retries)
    if(key===lastKey||!decision||slot===undefined&&!decision.close)return
    if(!await cues.ready||!current(item)||!enabled||muted)return
    if(cues.play(slot??ids.length,{hero,ids})){
      lastKey=key
      lastMask=item.mask
      window.diag.event('位置入队',elapsed())
      set('fastTime',label+' · 语音入队 '+elapsed()+' ms')
    }else {window.diag.event('音频设备错误');set('fastTime',label+' · 音频设备不可用')}
  }
  function tick(){
    if(closed)return
    const now=performance.now()
    if(ocrFailed){
      if(now<retryOCR||busy)return
      ocrFailed=false
      lastRead=-Infinity
      monitorState('')
      warmup(now)
      return
    }
    if(video.videoWidth!==width||video.videoHeight!==height){
      width=video.videoWidth
      height=video.videoHeight
      clean()
      options=layouts(width,height)
      if(options.length)use(options[0])
      window.diag.event('窗口自适应',width,height)
    }
    const seq=video.getVideoPlaybackQuality().totalVideoFrames
    if(video.currentTime!==lastTime){lastTime=video.currentTime;changedAt=now}
    const muted=(video.srcObject as MediaStream|null)?.getVideoTracks()[0]?.muted
    if(!options.length||video.readyState<2||muted||now-changedAt>4500){
      if(!suspended){
        suspended=true
        clean()
        window.diag.event('监测暂停',width,height)
        const msg=options.length?'等待新帧，画面恢复后继续监测':'仅看屏 · 请放大游戏或全屏，自动恢复选牌监测'
        monitorState(msg);set('scanTip',msg)
      }
      return
    }
    if(suspended){
      suspended=false
      black=false
      monitorState('')
      window.diag.event('监测恢复')
    }
    const mask=panel(now)
    if(!mask){
      // A selection closes the board. Let the user hear the reason until a
      // different board arrives, unless the source or user explicitly stops.
      if(candidate){window.diag.event('选牌画面消失');if(!black)monitorState('');clean(cues.explaining)}
      if(now-lastSeen>1800)lastKey=''
      warmup(now)
      if(now-lastPreview>320){
        paint()
        lastPreview=now
        if(now-lastPortrait>(confirmed?2100:420)&&!select.value)portrait(now)
      }
      return
    }
    lastSeen=now
    if(!candidate||!sameTitles(candidate.mask,mask)){
      window.diag.event(candidate?'换牌':'发现选牌画面')
      clean(cues.explaining&&!!lastMask&&sameTitles(lastMask,mask))
      window.diag.event('定位卡名行',activeBand.count,activeBand.top,activeBand.step)
      candidate={at:now,mask,band:activeBand,firstFrame:seq,retryAt:0,retries:0}
      set('scanTip','正在核对卡名和英雄…')
      paint()
      if(!busy)void read(candidate)
      if(!select.value&&(!confirmed||now-lastPortrait>1500))portrait(now)
      return
    }
    const item=candidate
    if(item.done){
      if(now-lastPreview>320){paint();lastPreview=now}
      if(now-lastPortrait>250&&!confirmed&&!select.value) {
        paint()
        const previous=lastHero
        portrait(now)
        if(previous!==lastHero)clean()
      }
      return
    }
    if(!item.ids&&!busy&&now>=item.retryAt){
      paint()
      void read(item)
    }
    // Windows can suppress duplicate frames of a still window. Confirm by
    // re-sampling the titles after 80 ms when no new frame was delivered.
    if(!item.ids||now-item.at<(item.firstFrame===seq?80:40))return
    monitorState('')
    const hero=heroLabel()
    if(!hero){
      observed(0,item.ids.map(Number))
      if(!item.missing){window.diag.event('等待英雄');item.missing=true}
      results(item.ids)
      set('fastText','未能确认英雄。可手选，自动识别会继续重试。')
      if(now-lastPortrait>750){paint();portrait(now)}
      return
    }
    void publish(item,hero).catch(()=>{if(current(item))fail('短报处理失败，请重新选窗。')})
  }
  let callback:number|undefined
  function loop(){
    clearTimeout(timer)
    if(callback!==undefined)video.cancelVideoFrameCallback(callback)
    try{tick()}catch{if(!closed)fail('窗口帧不可用，请确认画面可见。')}
    if(!closed){
      callback=video.requestVideoFrameCallback(loop)
      // Keep source-loss detection alive even if the renderer is occluded.
      timer=setTimeout(loop,candidate&&!candidate.done?82:120)
    }
  }
  timer=setTimeout(loop,0)
  return ()=>{
    closed=true
    if(callback!==undefined)video.cancelVideoFrameCallback(callback)
    clearTimeout(timer)
    clean()
    select.removeEventListener('change',corrected)
    el('cueMute').onclick=null
    toggle.onclick=null
    toggle.disabled=true
    cues.setEnabled(false)
    el('fastPanel').hidden=true
    document.body.classList.remove('comparing')
  }
}
