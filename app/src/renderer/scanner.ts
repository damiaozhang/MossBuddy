import type { BoardIDs, Library, ScanResult, View, VisionBridge } from '../shared.js'
import {findBands} from '../window-logic.js'
import { mountReview } from './review.js'
import { mountTimeline } from './timeline.js'
import {openCues,type Cues} from './cues.js'
import {watchWindow} from './window-watch.js'
import {linkSource,unlinkSource,hasSource} from './call-screen.js'

declare global { interface Window {vision:VisionBridge} }
const el=(id:string)=>document.getElementById(id)!
const button=(id:string)=>el(id) as HTMLButtonElement
const file=el('imageFile') as HTMLInputElement
const consent=el('sourceConsent') as HTMLInputElement
const replay=el('isReplay') as HTMLInputElement
const useGuide=el('useGuide') as HTMLInputElement
const guideLimit=el('guideLimit') as HTMLSelectElement
const dialog=el('sourceDialog') as HTMLDialogElement
const frame=el('frame') as HTMLCanvasElement
const region=el('region')
const ctx=frame.getContext('2d')!
const local=window.vision
const set=(id:string,text:string)=>{el(id).textContent=text}
const tip=(text:string)=>set('scanTip',text)
const full={x:0,y:0,w:1,h:1}
const initialTip='默认本机识别。确认看屏通话后才共享所选画面。'
const active=()=>!el('scanPage').hidden
const work=document.createElement('canvas')
const nextFrame=document.createElement('canvas')
const staging=nextFrame.getContext('2d')!
const pixels=work.getContext('2d',{willReadFrequently:true})!

export function mountScanner(data:Library,view:()=>View) {
  const coach=mountReview(data.roster,()=>timeline.finished(),off=>timeline.cancelAdvance(off),hero=>timeline.correct(hero))
  const cards=new Map(data.all.map(a=>[a.id,a]))
  const timeline=mountTimeline(data,{
    locate:coach.locate,enabled:coach.enabled,stop,
    suspend:coach.suspend,off:coach.off,local:coach.local,endSequence:coach.endSequence,
    wait:()=>{
      el('sourceActions').hidden=false
      el('getSource').hidden=true
      el('open101').hidden=true
    },
    render:(image,shot)=>{
      reviewable=true
      start(image.width,image.height)
      set('endScan','关闭录像')
      ctx.drawImage(image,0,0)
      results(shot.ids)
      coach.filmFrame(shot.portrait,shot.prior,shot.note.via==='manual'?shot.note.hero??undefined:undefined,shot.ids)
    }
  })
  let ids:ScanResult['ids']=[null,null,null]
  let generation=0,chosen='',reviewable=false,paused=false
  let stream:MediaStream|undefined
  let game=false,cues:Cues|undefined,detach:(()=>void)|undefined
  let together=false,midCall=false,screen=false
  let muteTimer:number|undefined
  const onCall=()=>document.body.dataset.live==='active'
  const video=document.createElement('video')
  video.muted=true
  let box=full,drag:{x:number;y:number}|undefined
  let timer:ReturnType<typeof setTimeout>|undefined

  function results(next:BoardIDs=[null,null,null]){
    ids=next.length===3?next:[null,null,null]
    const row=el('matches')
    const four=next.length===4
    const count=next.filter(v=>v!==null).length
    if(four&&row.childElementCount===3)row.append(row.firstElementChild!.cloneNode(true))
    if(!four&&row.childElementCount>3)row.lastElementChild!.remove()
    row.classList.toggle('quartet',four)
    row.querySelectorAll('span').forEach((span,i)=>span.textContent=(four?['第一张','第二张','第三张','第四张']:['左侧','中间','右侧'])[i])
    set('progress',count+' / '+next.length)
    el('matches').querySelectorAll('b').forEach((b,i)=>{
      const id=next[i]
      const card=id===null?undefined:cards.get(id)
      b.textContent=card?.name??(frame.hidden?'待识别':'未读清')
      b.parentElement!.classList.toggle('found',id!==null)
    })
    button('review').disabled=four||!reviewable||!count||!view().connected
    el('scanData').hidden=frame.hidden
    if(!reviewable)set('scanData',game?'腾讯 101 · '+data.qq.version+' · 英雄历史样本':'本机识别 · 仅名称')
    set('review',four?'四选一 · 本页比较':reviewable||frame.hidden?'导入图鉴复盘 →':'仅识别名称')
    return count
  }
  function show(open:boolean) {
    el('emptyScan').hidden=el('getSource').hidden=open
    el('sourceActions').hidden=frame.hidden=!open
    el('viewport').classList.toggle('loaded',open)
    button('pauseScan').hidden=!stream
    button('open101').hidden=open
    set('pauseScan',paused?'继续识别':'暂停识别')
    set('endScan',stream?'停止采集':'清除截图')
    set('sourceTag',stream?(paused?'已暂停':'窗口识别中'):open?'截图':'等待画面')
    el('videoState').classList.toggle('on',!!stream)
    el('videoState').querySelector('b')!.textContent=stream?'画面 开':'画面 关'
    el('videoState').querySelector('use')!.setAttribute('href',stream?'#window':'#screen')
    document.body.classList.toggle('capturing',!!stream)
  }
  function cancelRead(keepWindow=false){
    unlinkSource()
    ++generation
    clearTimeout(timer)
    detach?.()
    detach=undefined
    local.stop(keepWindow)
  }
  function stop(msg=initialTip){
    clearTimeout(muteTimer)
    const announce=midCall||!el('voicePage').hidden
    midCall=false
    if(game&&(stream||msg!==initialTip))window.diag.event(
      msg.includes('OCR')||msg.includes('文字识别')?'OCR异常':msg.includes('尺寸')||msg.includes('16∶9')?'窗口尺寸异常':
      msg.includes('新帧')?'窗口停帧':msg.includes('中断')?'画面中断':msg!==initialTip?'窗口异常':'停止采集')
    timeline.reset()
    coach.reset()
    cancelRead()
    cues?.close()
    cues=undefined
    game=false
    document.body.classList.remove('comparing')
    stream?.getTracks().forEach(t=>t.stop())
    stream=undefined
    video.srcObject=null
    frame.width=work.width=nextFrame.width=1
    paused=reviewable=false
    box=full
    drag=undefined
    region.hidden=true
    show(false)
    results()
    tip(msg)
    if(announce&&msg!==initialTip)set('message',msg)
  }
  function pause(reason:string){
    if(game)window.diag.event('暂停识别')
    coach.suspend()
    cancelRead(!!stream)
    if(game)document.body.classList.add('comparing')
    paused=true
    show(true)
    tip(reason)
  }

  async function read(ticket:number){
    if(ticket!==generation||paused||frame.hidden)return
    try{
      if(stream){
        const track=stream.getVideoTracks()[0]
        if(track.readyState!=='live'||track.muted||video.readyState<2)return stop('画面中断，请重新选窗。')
        if(video.videoWidth!==frame.width||video.videoHeight!==frame.height)return stop('窗口尺寸变化，请重新选择并核对范围。')
        staging.drawImage(video,0,0)
      }
      const w=box.w*frame.width,h=box.h*frame.height
      function pass(scale:number,contrast:boolean,top=0,height=h){
        work.width=Math.round(w*scale)
        work.height=Math.max(20,Math.round(height*scale))
        pixels.drawImage(stream?nextFrame:frame,frame.width*box.x,frame.height*box.y+top,w,height,0,0,work.width,work.height)
        const raw=pixels.getImageData(0,0,work.width,work.height).data
        const gray=new Uint8Array(work.width*work.height)
        // Invert light lettering, then retry at another scale with darker backgrounds suppressed.
        for(let i=0,p=0;i<gray.length;i++,p+=4){
          const y=(raw[p]*77+raw[p+1]*150+raw[p+2]*29)>>8
          gray[i]=contrast?Math.min(255,Math.max(0,400-y*2)):255-y
        }
        return local.scan(work.width,work.height,gray)
      }
      // At 16:9 the dark title strip sits between the ability icon and tags.
      // Exclude bright rims, tooltips, chat and item names from this first pass.
      async function titles(){
        if(box!==full||w/h<1.74||w/h>1.82)return
        const source=stream?nextFrame:frame
        work.width=320
        work.height=180
        pixels.drawImage(source,0,0,320,180)
        const sample=pixels.getImageData(0,0,320,180).data
        if(findBands(sample).some(b=>b.count===4)){
          for(const zoom of [1.5,2]){
            work.width=Math.round(1202*zoom)
            work.height=Math.round(36*zoom)
            pixels.imageSmoothingQuality='high'
            for(let i=0;i<4;i++)pixels.drawImage(source,(281+368*i)*w/1920,426*h/1080,254*w/1920,36*h/1080,
              i*316*zoom,0,254*zoom,work.height)
            const rgba=pixels.getImageData(0,0,work.width,work.height).data
            const gray=new Uint8Array(work.width*work.height)
            for(let i=0,p=0;i<gray.length;i++,p+=4)gray[i]=255-((rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8)
            const r=await local.scan(work.width,work.height,gray,4)
            if(ticket!==generation||r.error||r.quartet?.every(id=>id!==null))return r
          }
        }
        for(const x of [99,160,221]){
          let dark=0
          for(let y=43;y<112;y++)for(let dx=-18;dx<18;dx++){
            const i=(y*320+x+dx)*4
            if(Math.max(sample[i],sample[i+1],sample[i+2])<52)dark++
          }
          if(dark<36*69*.55)return
        }
        for(const zoom of [1.5,2.4]){
          work.width=Math.round(886*zoom)
          work.height=Math.round(36*zoom)
          pixels.fillStyle='black'
          pixels.fillRect(0,0,work.width,work.height)
          pixels.imageSmoothingQuality='high'
          for(let i=0;i<3;i++){
            pixels.drawImage(source,(465+368*i)*w/1920,426*h/1080,254*w/1920,36*h/1080,
              i*316*zoom,0,254*zoom,work.height)
          }
          const rgba=pixels.getImageData(0,0,work.width,work.height).data
          const gray=new Uint8Array(work.width*work.height)
          for(let i=0;i<gray.length;i++){
            const p=4*i
            gray[i]=255-((rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8)
          }
          const r=await local.scan(work.width,work.height,gray)
          if(ticket!==generation||r.error||!r.ids.includes(null))return r
        }
      }
      const scale=Math.min(2.5,1920/w,1200/h)
      const focused=await titles()
      if(ticket!==generation)return
      const answer=focused??await pass(scale,false)
      if(ticket!==generation)return
      if(answer.error)return stop(answer.error==='language'?'请在 Windows 语言设置中安装简体中文 OCR。':'本机识别不可用，请检查 Windows 中文 OCR 组件。')
      if(answer.quartet?.length===4&&answer.quartet.every(id=>id!==null)){
        const four=answer.quartet as [number,number,number,number]
        if(stream)ctx.drawImage(nextFrame,0,0)
        results(four)
        coach.observe(frame,answer.self,four,!!stream,reviewable)
        tip('已读出四张牌 · 从左到右依次为第一至第四张。')
        if(stream)timer=setTimeout(()=>void read(ticket),650)
        return
      }
      if(answer.ids.includes(null)&&(!stream||answer.ids.some(id=>id!==null)||box!==full)){
        const row=answer.row
        const top=row?Math.max(0,(row.y-row.height*1.1)/scale):0
        const band=row?Math.min(h-top,row.height*2.2/scale):h
        const alt=await pass(Math.min(row?32*scale/row.height:1.75,(row?2440:1600)/w,1200/band),true,top,band)
        if(ticket!==generation)return
        if(!alt.error)for(const i of [0,1,2] as const){
          const id=alt.ids[i]
          if(id!==null&&answer.ids[i]===null&&!answer.ids.includes(id))answer.ids[i]=id
        }
      }
      // Publish a frame together with its own names, never with older labels.
      if(stream)ctx.drawImage(nextFrame,0,0)
      const n=results(answer.ids)
      coach.observe(frame,answer.self,answer.ids,!!stream,reviewable)
      tip(n===answer.ids.length?'已读出 '+n+' 张牌。'+(stream?'换牌后自动更新。':'请核对卡名后导入复盘。'):
        '四张牌请保留完整画面。三张牌也可拖框圈住同一排卡名，避开说明文字。')
      if(stream)timer=setTimeout(()=>void read(ticket),650)
    }catch{if(ticket===generation)stop('无法读取画面，请重新选择。')}
  }
  function start(width:number,height:number){
    frame.width=nextFrame.width=width
    frame.height=nextFrame.height=height
    show(true)
    results()
    coach.show(reviewable)
    tip('正在本机识别…')
  }
  async function loadImage(image:File){
    if(!active()||document.querySelector('dialog[open]'))return
    stop()
    if(!/^image\/(png|jpeg|webp|bmp)$/.test(image.type)||image.size>32*1024*1024){
      return tip('请使用 32 MB 以内的 PNG、JPG、WebP 或 BMP 截图。')
    }
    const ticket=generation
    try{
      const bitmap=await createImageBitmap(image)
      try{
        if(ticket!==generation)return
        if(bitmap.width*bitmap.height>33554432||Math.min(bitmap.width,bitmap.height)<64)return tip('图片尺寸不合适，请裁出三张卡牌后重试。')
        if(!await local.image()||ticket!==generation)return
        reviewable=true
        start(bitmap.width,bitmap.height)
        ctx.drawImage(bitmap,0,0)
      }finally{bitmap.close()}
      void read(ticket)
    }catch{if(ticket===generation)stop('图片读取失败，请换一张截图。')}
  }
  button('pickFilm').onclick=async()=>{
    if(!active()||dialog.open)return
    stop()
    const ticket=generation
    const id=await window.film.open().catch(()=>0)
    if(id&&ticket===generation&&active())timeline.start(id)
  }
  if(window.film.auto)setTimeout(()=>button('pickFilm').click(),0)
  button('pickFile').onclick=()=>file.click()
  file.onchange=()=>{const image=file.files?.[0];file.value='';if(image)void loadImage(image)}
  window.addEventListener('paste',e=>{
    const image=e.clipboardData?.files[0]
    if(active()&&image){e.preventDefault();void loadImage(image)}
  })
  window.addEventListener('dragover',e=>e.preventDefault())
  window.addEventListener('drop',e=>{
    e.preventDefault()
    const image=e.dataTransfer?.files[0]
    if(image&&active())void loadImage(image)
  })

  function enable(){button('beginScan').disabled=!chosen||!consent.checked}
  function describeGuide(){
    guideLimit.disabled=!useGuide.checked
    set('beginScan',useGuide.checked?'同意讲解付费上限，先识别':'开始本机识别')
    set('guideNote',useGuide.disabled?'本次未检测到云端配置。手动开启后仅在本机播报位置。':
      useGuide.checked?'手动开启后先报位置，再发英雄和卡牌文字生成语音理由。按连接计次数，暂停会中断当前讲解，继续可能再次计费。用完只报位置。':'手动开启后仅在本机报位置，理由显示在画面下方。')
  }
  useGuide.onchange=describeGuide
  consent.onchange=enable
  button('pickWindow').onclick=()=>void chooseWindow(false)
  button('pickGame').onclick=()=>void chooseWindow(true)
  button('talkWindow').onclick=()=>button('voiceTab').click()
  button('startTogether').onclick=()=>void chooseWindow(true,true)
  button('callPick').onclick=()=>{
    if(document.body.dataset.live!=='busy'&&!dialog.open)void chooseWindow(true,true)
  }
  if(local.chooseGame)setTimeout(()=>{
    document.title='MOSS-Live · 窗口讲解'
    if(document.hidden){
      const open=()=>{
        if(document.hidden)return
        document.removeEventListener('visibilitychange',open)
        if(active()&&!dialog.open)button('pickGame').click()
      }
      document.addEventListener('visibilitychange',open)
    }else button('pickGame').click()
  },0)
  async function chooseWindow(compare:boolean,call=false){
    stop()
    together=call
    midCall=call&&onCall()
    screen=false
    game=compare
    set('sourceTitle',midCall?'共享新画面':call?'选择共享画面':game?'游戏画面 · 授权测试':'选择一个窗口')
    set('gameIntro',midCall?'语音保持接通，原画面已停止。确认后直接向 MOSS-Live 共享所选画面。':call?'先在本机预览，接通后才发送画面。自动监测三选一和四选一，建议游戏铺满画面并保留底部头像。':
      '选窗后先本机识别。可点「看屏通话」边看边聊，或点「开启讲解」只报海克斯。')
    el('sourceKind').hidden=!game
    set('beginScan','开始本机识别')
    el('sourceIntro').hidden=el('replayLabel').hidden=game
    el('gameIntro').hidden=el('gameWarning').hidden=!game
    el('gameGuide').hidden=!game||together
    useGuide.checked=false
    useGuide.disabled=true
    guideLimit.value='5'
    if(together)set('beginScan','预览窗口，准备通话')
    else if(game)describeGuide()
    dialog.showModal()
    await refreshSources()
  }
  button('chooseWindow').onclick=()=>{if(screen){screen=false;void refreshSources()}}
  button('chooseScreen').onclick=()=>{if(!screen&&game){screen=true;void refreshSources()}}
  window.addEventListener('call-ended',()=>{
    if(!midCall)return
    if(dialog.open)dialog.close('cancel')
    stop()
  })
  button('refreshSources').onclick=()=>void refreshSources()
  async function refreshSources(){
    const ticket=++generation
    chosen=''
    consent.checked=replay.checked=false
    enable()
    const target=screen?'整块屏幕':'窗口'
    el('screenNotice').hidden=!screen
    button('chooseWindow').setAttribute('aria-pressed',String(!screen))
    button('chooseScreen').setAttribute('aria-pressed',String(screen))
    set('sourceRights',midCall?'我同意现在向 MOSS-Live 共享所选'+target:'我已确认有权采集所选'+target)
    if(together)set('beginScan',midCall?'立即共享'+target:'预览'+target+'，准备通话')
    set('sourceList',screen?'正在查找屏幕…':'正在查找可见窗口…')
    const [list,available]=await Promise.all([local.sources(screen?'screen':'window').catch(()=>[]),window.voice.available().catch(()=>false)])
    if(!dialog.open||ticket!==generation)return
    if(game&&!together){
      if(useGuide.disabled)useGuide.checked=available
      useGuide.disabled=!available
      if(!available)useGuide.checked=false
      describeGuide()
    }
    const likely=(name:string)=>/League of Legends(?!.*(client|launcher))|英雄联盟(?!.*客户端)/i.test(name)
    if(game)list.sort((a,b)=>Number(likely(b.name))-Number(likely(a.name)))
    set('sourceList',list.length?'':screen?'没有可用的显示器，请刷新。':'没有可选窗口。请切换到整块屏幕，或使用窗口模式。')
    for (const item of list){
      const option=document.createElement('button')
      option.textContent=item.name
      option.classList.toggle('gameMatch',game&&likely(item.name))
      option.setAttribute('aria-pressed','false')
      option.onclick=()=>{
        chosen=item.token
        for(const b of el('sourceList').children)b.setAttribute('aria-pressed',String(b===option))
        enable()
      }
      el('sourceList').append(option)
    }
  }
  button('cancelSource').onclick=()=>dialog.close('cancel')
  dialog.onclose=()=>{
    el('sourceList').replaceChildren()
    if(dialog.returnValue!=='start'){window.dispatchEvent(new Event('picker-cancel'));stop()}
    dialog.returnValue=''
  }
  button('beginScan').onclick=async()=>{
    if(!chosen||!consent.checked||midCall&&!onCall())return
    reviewable=!game&&replay.checked
    if(game)cues=openCues()
    const limit=game&&!together&&useGuide.checked&&!useGuide.disabled?Number(guideLimit.value):0
    const token=chosen,ticket=generation
    dialog.close('start')
    tip('正在请求所选窗口…')
    try{
      if(!await local.select(token,game?'compare':reviewable))throw new Error()
      if(ticket!==generation)return
      const device=await navigator.mediaDevices.getDisplayMedia({video:game?
        {frameRate:{ideal:30,max:30},width:{ideal:1920,max:3840},height:{ideal:1080,max:2160}}:
        {frameRate:{ideal:4,max:8}},audio:false})
      if(ticket!==generation){device.getTracks().forEach(t=>t.stop());return}
      stream=device
      const track=device.getVideoTracks()[0]
      if(game)window.diag.event('收到视频轨',track.getSettings().width??0,track.getSettings().height??0)
      track.onended=()=>{if(stream===device)stop('画面已中断，请重新共享。')}
      track.onmute=()=>{
        if(stream!==device)return
        window.diag.event('视频轨静音')
        clearTimeout(muteTimer)
        muteTimer=window.setTimeout(()=>{if(stream===device&&track.muted)stop('视频源持续中断，语音可继续，请重新共享。')},15000)
      }
      track.onunmute=()=>{if(stream===device){clearTimeout(muteTimer);window.diag.event('视频轨恢复')}}
      video.srcObject=device
      show(true)
      await video.play()
      if(ticket!==generation)return
      if(limit&&cues){
        const enabled=await cues.enable(limit)
        if(ticket!==generation)return
        if(!enabled)return stop('无法开启实时讲解，请检查音频设备和连接状态。')
      }
      start(video.videoWidth,video.videoHeight)
      ctx.drawImage(video,0,0)
      if(game&&cues){
        linkSource(video,data,stop,true,screen)
        detach=watchWindow(video,data,coach.locate,results,cues,stop)
        if(together&&!midCall)button('voiceTab').click()
        midCall=false
        return
      }
      if(!reviewable)linkSource(video,data,stop,false)
      void read(ticket)
    }catch{if(ticket===generation)stop('窗口不可用或未获授权。请检查窗口模式，重新选窗。')}
  }
  button('endScan').onclick=()=>stop()
  button('pauseScan').onclick=()=>{
    if(!paused)return pause('已暂停取帧，保留当前结果。点「停止采集」释放窗口。')
    paused=false
    show(true)
    if(game)window.diag.event('继续识别')
    if(!reviewable)linkSource(video,data,stop,game,screen)
    if(game&&cues){detach=watchWindow(video,data,coach.locate,results,cues,stop);return}
    void read(generation)
  }
  function updateBox(){
    region.hidden=box===full
    Object.assign(region.style,{left:box.x*100+'%',top:box.y*100+'%',width:box.w*100+'%',height:box.h*100+'%'})
  }
  function again(){
    coach.suspend()
    cancelRead(!!stream)
    paused=false
    show(true)
    if(stream&&!reviewable)linkSource(video,data,stop,false)
    results()
    updateBox()
    tip('正在识别所选区域…')
    void read(generation)
  }
  button('fullRegion').onclick=()=>{if(!game){box=full;again()}}
  function point(e:PointerEvent){
    const rect=frame.getBoundingClientRect()
    const unit=(v:number)=>Math.min(1,Math.max(0,v))
    return {x:unit((e.clientX-rect.left)/rect.width),y:unit((e.clientY-rect.top)/rect.height)}
  }
  frame.onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary||timeline.open()||game)return
    drag=point(e)
    coach.suspend()
    frame.setPointerCapture(e.pointerId)
    cancelRead(!!stream)
  }
  frame.onpointermove=e=>{
    if(!drag)return
    const p=point(e)
    box={x:Math.min(p.x,drag.x),y:Math.min(p.y,drag.y),w:Math.abs(p.x-drag.x),h:Math.abs(p.y-drag.y)}
    updateBox()
  }
  frame.onpointerup=frame.onpointercancel=()=>{
    if(!drag)return
    drag=undefined
    if(box.w<.15||box.h*frame.height<20)box=full
    again()
  }
  button('review').onclick=async()=>{
    if(!reviewable||!ids.some(v=>v!==null))return
    const state=view()
    if(!state.connected)return
    const {epoch,revision}=state.facts
    const snapshot=ids
    const hero=coach.hero()
    stop()
    await window.practice.send({type:'review',ids:snapshot,epoch,revision})
    if(hero && view().facts.epoch===epoch && view().communityAvailable){
      await window.practice.send({type:'hero',value:hero.alias})
    }
    button('practiceTab').click()
  }
  window.addEventListener('watch-call',()=>{
    if(game||!stream||reviewable||paused)return
    cancelRead(true)
    game=true
    cues=openCues()
    linkSource(video,data,stop)
    detach=watchWindow(video,data,coach.locate,results,cues,stop)
  })
  window.addEventListener('leave-scan',()=>stop())
  local.onPrivacyStop(()=>{
    if(!active()&&!hasSource()&&!dialog.open&&!midCall)return
    if(dialog.open)dialog.close('cancel')
    if(stream||(!timeline.open()&&frame.hidden))stop('锁屏或休眠已停止窗口采集。')
    else coach.privacyStop()
  })
  window.addEventListener('pagehide',()=>stop())
  window.addEventListener('keydown',e=>{
    if(active()&&!document.querySelector('dialog[open]')&&e.key==='Escape')stop()
  })
}
