import {publicLibrary} from '../data/mayhem.mjs'
import {hasPack,dataFile} from '../data/local.mjs'
import {redact} from '../privacy.js'
import { app, BrowserWindow, desktopCapturer, dialog, globalShortcut, ipcMain, nativeTheme, powerMonitor, screen, session, shell } from 'electron'
import {RecordingFiles} from './recording.mjs'
import {dirname} from 'node:path'
import { RunLog } from './diagnostics.mjs'
import {mkdirSync,rmSync} from 'node:fs'
import { FilmReader } from './film.mjs'
import {report} from './report.mjs'
import {writeFile,mkdir,readFile} from 'node:fs/promises'
import {join,extname} from 'node:path'
import type {Moment} from '../shared.js'
import { randomUUID } from 'node:crypto'
import { Reader } from './recognize.mjs'
import { Narrator } from './narrator.mjs'
import { fileURLToPath } from 'node:url'
import { Practice, validAction } from './session.mjs'
import { LiveController, diagnostic } from './live.mjs'
import type { IpcMainInvokeEvent, IpcMainEvent } from 'electron'

import {library} from '../data/augments.mjs'
import {lexicon} from '../data/commentary.mjs'
import {emptyGame,snapshot,veyra} from '../data/match.mjs'
import {profile as veyraProfile,buildStats} from '../data/veyra.mjs'
import {shorthand} from './game-memory.mjs'
import {SettingsFile} from './settings.mjs'
import {checkKey,cleanKey,Vault,VoiceCatalog} from './account.mjs'
import {callStyle,defaults,links,qualities,shortcutNames,
  type Account,type KeyResult,type KeySource,type PrefsView,type ShortcutName} from '../settings.js'
const verify=app.isPackaged && process.argv.includes('--verify-exe')
const smoke = !app.isPackaged && process.argv.includes('--smoke')
// Paid verification is never enabled by "smoke". Both flags are required.
const paidProof=!app.isPackaged&&!smoke&&process.argv.includes('--paid-window-test')&&process.argv.includes('--permit-three')
const paidAV=!app.isPackaged&&!smoke&&process.argv.includes('--paid-av-test')&&process.argv.includes('--permit-one')
const avTest=paidAV||smoke&&process.argv.includes('--av-call')
const deskPaid=!app.isPackaged&&!smoke&&process.argv.includes('--desk-paid')&&process.argv.includes('--permit-one')
// Interface run: the owned fixture page is captured directly, without OS screen access.
const deskUi=smoke&&process.argv.includes('--desk-ui')
const deskTest=deskPaid||deskUi||smoke&&process.argv.includes('--desk-test')
const testing=smoke||paidProof||verify||avTest||deskTest
const desk=app.isPackaged||deskTest||!hasPack||(!testing&&!process.argv.includes('--game-window')&&!process.argv.includes('--replay')&&!process.argv.includes('--practice'))
const page=new URL(desk?'../renderer/desk.html':'../renderer/index.html',import.meta.url).href
const configured=!smoke&&Boolean(process.env.MOSS_API_KEY?.trim())
let key = smoke||verify ? '' : (process.env.MOSS_API_KEY ?? '').trim()
let keySource:KeySource=!key?'none':process.env.MOSSBUDDY_KEY_SOURCE==='vault'?'vault':'environment'
delete process.env.MOSS_API_KEY
delete process.env.MOSSBUDDY_KEY_SOURCE
// The launcher prefers this variable over a stored key on every start.
const fromEnvironment=keySource==='environment'
if(app.isPackaged){
  app.setAppUserModelId('cn.mossbuddy.desktop')
  const dir=verify?join(app.getPath('appData'),'MossBuddy-Check'):join(app.getPath('appData'),'MossBuddy','community-v1')
  mkdirSync(dir,{recursive:true})
  app.setPath('userData',dir)
}
// Keep the offline test runner out of the active desktop's Chromium cache.
const testKind=['window-fixture','window-stream','recording','report-check','recap','moss-playback','portraits','sample']
  .find(kind=>process.argv.some(arg=>arg==='--'+kind||arg.startsWith('--'+kind+'=')))
const testProfile='test-'+(testKind??'session')
const profile=join(app.getPath('userData'),avTest?'test-companion':paidProof?'test-window-paid':smoke?testProfile:key?'live-session':'offline-session')
mkdirSync(profile,{recursive:true})
app.setPath('sessionData',profile)
if(smoke)app.commandLine.appendSwitch('disable-gpu-shader-disk-cache')
app.on('window-all-closed', () => app.quit())

async function launch() {
  if(app.isPackaged&&!verify&&!app.requestSingleInstanceLock()){app.quit();return}
  await app.whenReady()
  const local = session.fromPartition('practice')
  local.webRequest.onBeforeRequest(({url}, done) => done({ cancel: !url.startsWith('file:') }))
  const settingsPath=testing&&!verify?join(app.getAppPath(),'out','settings-test.json'):join(app.getPath('userData'),'settings.json')
  if(testing)rmSync(settingsPath,{force:true})
  const settings=new SettingsFile(settingsPath)
  // Reconfirm the purpose of the shared material each time the application starts.
  settings.value.autoOffer=false
  nativeTheme.themeSource = desk?settings.value.theme:'dark'
  // The page draws its own title bar. Windows paints the caption buttons over it.
  const chrome=()=>nativeTheme.shouldUseDarkColors?{color:'#07080b',symbolColor:'#adb2bd'}:{color:'#f3f4f6',symbolColor:'#4d5460'}
  const win = new BrowserWindow({
    ...(app.isPackaged?{icon:join(app.getAppPath(),'icon.ico')}:{}),
    title: desk?'MossBuddy':'MOSS-Live · 海斗陪玩',
    width: 464, height: Math.min(822,screen.getPrimaryDisplay().workAreaSize.height - 48),
    useContentSize: true, minWidth: 380, minHeight: 580,
    ...(desk?{width:Math.min(1120,screen.getPrimaryDisplay().workAreaSize.width-32),
      height:Math.min(740,screen.getPrimaryDisplay().workAreaSize.height-56),minHeight:480,
      titleBarStyle:'hidden' as const,titleBarOverlay:{...chrome(),height:51}}:{}),
    show: false, autoHideMenuBar: true, backgroundColor: desk?chrome().color:'#111315',
    webPreferences: {
      session: local, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: !app.isPackaged,
      additionalArguments:process.argv.includes('--game-window')?['--choose-game']:
        !smoke && process.argv.includes('--replay')?['--open-replay']:[],
      preload: fileURLToPath(new URL('../preload/index.cjs', import.meta.url)),
      backgroundThrottling: false,
      offscreen: verify||paidProof||avTest||deskTest||smoke && (process.argv.includes('--demo') || process.argv.includes('--preview'))
    }
  })
  win.removeMenu()
  const wc = win.webContents
    if(verify)wc.setAudioMuted(true)
  if(desk)nativeTheme.on('updated',()=>{
    if(win.isDestroyed())return
    win.setBackgroundColor(chrome().color)
    if(process.platform!=='darwin')win.setTitleBarOverlay({...chrome(),height:51})
  })
  app.on('second-instance',()=>{
    if(win.isDestroyed())return
    if(win.isMinimized())win.restore()
    win.show()
    win.focus()
  })
  // Integration tests can only select the owned, isolated replay window.
  const fixture=paidProof||deskTest||smoke&&process.argv.includes('--window-fixture')?
    new BrowserWindow({width:1280,height:720,frame:false,show:false,skipTaskbar:true,focusable:false,
      enableLargerThanScreen:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}}):undefined
  const canShare=()=>!testing||!!fixture&&!fixture.isDestroyed()
  const reader=new Reader()
  let warming:Promise<void>|undefined
  const trusted = (e:IpcMainInvokeEvent|IpcMainEvent) => e.sender===wc && e.senderFrame &&
    e.senderFrame===wc.mainFrame && e.senderFrame.url===page
  const logHome=testing&&!verify?'out':app.getPath('userData')
  const log=new RunLog(join(logHome,'logs'),()=>update())
  const send=(channel:string,data?:unknown)=>{if(!wc.isDestroyed()&&wc.getURL()===page)wc.send(channel,data)}
  const mark=()=>{log.mark();update()}
  const register=(accelerator:string,action:()=>void)=>{
    if(testing)return deskUi
    let last=-Infinity
    try{return globalShortcut.register(accelerator,()=>{
      const now=performance.now()
      if(now-last>550)action()
      last=now
    })}catch{return false}
  }
  const actions:Record<ShortcutName,()=>void>={keyPause:()=>send('diag:toggle'),keyMark:mark,keyPick:()=>send('desk:pick')}
  const shortcuts:Record<ShortcutName,boolean>={keyPause:false,keyMark:false,keyPick:false}
  function bindShortcuts(){
    if(!testing)globalShortcut.unregisterAll()
    const from=desk?settings.value:defaults
    for(const name of shortcutNames){
      shortcuts[name]=name!=='keyPick'||(desk&&from.autoOffer)
        ?register(from[name],actions[name]):false
    }
  }
  bindShortcuts()
  if(desk)log.record('快速选牌快捷键',{成功:shortcuts.keyPick})
  const info=()=>({name:log.name,count:log.count,lastMark:log.lastMark,ok:log.ok,started:log.started,toggle:shortcuts.keyPause,marker:shortcuts.keyMark})
  function update(){send('diag:update',info())}
  log.record('启动',{版本:app.getVersion(),系统:process.getSystemVersion(),Electron:process.versions.electron!,
    缩放:screen.getDisplayMatching(win.getBounds()).scaleFactor,已配置:configured,自检:testing,语音快捷键:shortcuts.keyPause,标记快捷键:shortcuts.keyMark})
  log.record('Veyra本机资料',{已启用:!!veyra,英雄:veyra?Object.keys(veyra.heroes).length:0,日期:veyra?.date??''})
  ipcMain.handle('diag:info',e=>trusted(e)?info():null)
  ipcMain.on('diag:mark',e=>{if(trusted(e))mark()})
  ipcMain.on('diag:event',(e,kind,values)=>{if(trusted(e))log.renderer(kind,values)})
  ipcMain.on('diag:reveal',e=>{if(!testing&&trusted(e))shell.showItemInFolder(log.path)})
  wc.on('render-process-gone',(_e,details)=>log.record('界面进程退出',{退出码:details.exitCode,原因:details.reason}))
  win.on('unresponsive',()=>log.record('界面无响应'))
  win.on('responsive',()=>log.record('界面恢复'))
  app.on('before-quit',()=>globalShortcut.unregisterAll())
  type Kind='window'|'screen'
  type Source={kind:Kind;id:string;name:string;display:string;label:string}
  const windows=new Map<string,Source>()
  let grant:(Source&{expires:number})|undefined
  let generation=0
  let screenGranted=false
  const defaultFolder=testing?join(app.getAppPath(),'out','record-test'):join(app.getPath('videos'),'MossBuddy')
  const recordings=new RecordingFiles(testing||!settings.value.folder?defaultFolder:settings.value.folder)
  let closing=false
  let saveText=false
  let keyBusy=false,keyChecked=false,micUntil=0
  ipcMain.handle('desk:notes',(e,value)=>{
    if(!desk||!trusted(e)||voice.busy||typeof value!=='boolean'||recordings.busy)return false
    saveText=value
    return true
  })
  ipcMain.handle('desk:folder',async e=>{
    if(!desk||!trusted(e)||testing)return false
    try{await mkdir(recordings.directory,{recursive:true});return !await shell.openPath(recordings.directory)}catch{return false}
  })
  ipcMain.handle('desk:heroes',e=>desk&&trusted(e)?library.roster:[])
  ipcMain.handle('desk:quick',async e=>{
    if(!desk||!trusted(e))return []
    if(!hasPack)return []
    const ids=['quick-0','quick-1','quick-2',4,5,6,7]
    return Promise.all(ids.map(async i=>{
      const file=await readFile(dataFile('window-voice/'+i+'.wav'))
      if(file.readUInt32LE(24)!==48000||file.readUInt16LE(34)!==16||file.readUInt32LE(40)!==file.length-44)throw Error('cue format')
      let end=file.length
      while(end>44&&Math.abs(file.readInt16LE(end-2))<80)end-=2
      return file.subarray(44,end+2400)
    })).catch(()=>[])
  })
  ipcMain.handle('desk:library',e=>{
    if(!desk||!trusted(e))return []
    return [
      ...(!hasPack?publicLibrary:[]),
      ...library.all.map(({name,effect})=>({name,effect})),
      ...library.roster.map(h=>{
        const kit=snapshot.rosters[h.id]
        const names=(ids:number[])=>ids.map(i=>snapshot.items[i].name).join(' → ')
        const special=kit.special.map(x=>snapshot.items[x.id].name+'（'+x.style+'）').join('、')
        const extra:string[]=[]
        if(veyra){
          const paired=veyraProfile(veyra,h.id).全轮共同持有[0]
          const route=buildStats(veyra,{...emptyGame(),hero:h.id},snapshot.items).Veyra流派路线[0]
          extra.push('Veyra · '+veyra.date)
          if(paired)extra.push(paired.组合.join(' ＋ ')+'  共同持有样本 '+paired.样本+' 局')
          if(route)extra.push(route.流派+'  '+route.顺序.join(' → ')+'（'+route.样本+' 局）')
        }
        return {name:h.name+' · '+h.title,keys:[h.alias,...Object.keys(shorthand).filter(k=>shorthand[k]===h.id)],
          effect:kit.core.map((r,i)=>'路线 '+(i+1)+'  '+names(r.ids)).join('\n')+'\n常见鞋子  '+library.builds.rows[h.id].boots.map(b=>b.items[0]).join('、')+
          (special?'\n命运之武器首件参考  '+special:'')+(extra.length?'\n'+extra.join('\n'):'')}
      }),
      ...lexicon.map(r=>({name:r.keys[0]+' · '+r.kind,keys:r.keys,effect:r.note}))
    ]
  })
  // Test runs answer key checks and voice listings from an in-memory gateway.
  const gateway=smoke&&deskTest?(await import('../../tests/gateway-stub.mjs')).stubFetch:undefined
  const vault=new Vault(app.isPackaged&&process.platform==='win32'?join(dirname(process.execPath),'MossBuddyConnection.exe'):undefined)
  const catalog=new VoiceCatalog(gateway)
  const account=():Account=>({ready:voice.available,source:voice.available?keySource:'none',checked:keyChecked})
  const prefs=():PrefsView=>({hasPack,settings:settings.value,account:account(),folder:recordings.directory,version:app.getVersion(),shortcuts:{...shortcuts}})
  const idle=()=>!voice.busy&&!recordings.busy&&!closing
  function applySettings(before=settings.value){
    const now=settings.value
    voice.model=now.model
    voice.style={...callStyle(now),review:hasPack&&now.autoOffer,publicReplay:!hasPack&&now.autoOffer}
    if(!testing&&idle())recordings.directory=now.folder||defaultFolder
    if(nativeTheme.themeSource!==now.theme)nativeTheme.themeSource=now.theme
    if(win.isAlwaysOnTop()!==now.pin)win.setAlwaysOnTop(now.pin)
    if(before.autoOffer!==now.autoOffer||shortcutNames.some(k=>before[k]!==now[k])){bindShortcuts();update()}
  }
  const change=(patch:unknown)=>{
    const before=settings.value
    if(!settings.update(patch))log.record('设置保存失败')
    applySettings(before)
    return prefs()
  }
  if(desk){
    ipcMain.handle('prefs:read',e=>trusted(e)?prefs():null)
    ipcMain.handle('prefs:write',(e,patch:unknown)=>{
      if(!trusted(e))return null
      // Only the native folder picker may choose a path.
      const {folder:_ignored,...rest}=patch&&typeof patch==='object'?patch as Record<string,unknown>:{}
      return change(!idle()?{...rest,autoOffer:settings.value.autoOffer}:rest)
    })
    ipcMain.handle('prefs:reset',e=>{
      if(!trusted(e)||!idle())return trusted(e)?prefs():null
      const before=settings.value
      settings.reset()
      applySettings(before)
      return prefs()
    })
    ipcMain.handle('prefs:folder',async(e,action)=>{
      if(!trusted(e))return null
      if(!idle()||testing)return prefs()
      if(action==='reset')return change({folder:''})
      const picked=await dialog.showOpenDialog(win,{title:'选择录像与文字的保存位置',defaultPath:recordings.directory,properties:['openDirectory','createDirectory']})
      return !picked.canceled&&picked.filePaths[0]&&idle()?change({folder:picked.filePaths[0]}):prefs()
    })
    const outcome=(ok:boolean,tone:KeyResult['tone'],message:string):KeyResult=>({ok,tone,message,account:account()})
    const guard=async(e:IpcMainInvokeEvent,work:()=>Promise<KeyResult>)=>{
      if(!trusted(e))return outcome(false,'bad','请求无效。')
      if(!idle()||keyBusy)return outcome(false,'warn',keyBusy?'正在处理上一次操作。':'请先挂断通话再修改。')
      keyBusy=true
      try{return await work()}finally{keyBusy=false}
    }
    ipcMain.handle('key:save',(e,value:unknown)=>guard(e,async()=>{
      const next=cleanKey(value)
      if(!next)return outcome(false,'bad','这不像一个完整的 API Key，请从平台重新复制。')
      const check=await checkKey(next,gateway)
      log.record('密钥验证',{结果:check.state})
      if(check.state==='rejected')return outcome(false,'bad','未保存。'+check.message)
      const stored=await vault.save(next)
      catalog.clear()
      key=next
      voice.setKey(key)
      keySource=stored&&vault.persistent?'vault':'session'
      keyChecked=check.state==='ok'
      if(!stored)return outcome(true,'warn','Key 本次可用，但没能写入 Windows 凭据管理器，重启后需要重新填写。')
      if(!vault.persistent)return outcome(true,check.state==='ok'?'good':'warn','仅本次运行有效。'+check.message)
      if(fromEnvironment)return outcome(true,'warn','已保存并启用。电脑里还设有 MOSS_API_KEY 环境变量，重启后会优先用它，不需要的话请删除该变量。')
      return check.state==='ok'?outcome(true,'good',check.message):outcome(true,'warn','已保存，但还没验证成功。'+check.message)
    }))
    ipcMain.handle('key:check',e=>guard(e,async()=>{
      if(!key)return outcome(false,'bad','还没有填写 API Key。')
      const check=await checkKey(key,gateway)
      keyChecked=check.state==='ok'
      log.record('密钥验证',{结果:check.state})
      return outcome(keyChecked,keyChecked?'good':check.state==='rejected'?'bad':'warn',check.message)
    }))
    ipcMain.handle('key:forget',e=>guard(e,async()=>{
      if(!await vault.forget())return outcome(false,'bad','没能移除，请打开 Windows 凭据管理器检查。')
      catalog.clear()
      key=''
      voice.setKey('')
      keyChecked=false
      keySource='none'
      return fromEnvironment?outcome(true,'warn','已停用。MOSS_API_KEY 环境变量仍在，重启后还会读取它。'):outcome(true,'good','已从这台电脑移除。')
    }))
    ipcMain.handle('voices:list',e=>!trusted(e)?null:!key?{ok:false,message:'先填写 API Key，再选音色。',list:[]}:catalog.list(key))
    ipcMain.handle('voices:preview',(e,id:unknown)=>trusted(e)?catalog.preview(id):null)
    ipcMain.handle('link:open',async(e,name:unknown)=>{
      if(!trusted(e)||typeof name!=='string'||!Object.hasOwn(links,name))return false
      if(testing)return true
      try{await shell.openExternal(links[name as keyof typeof links]);return true}catch{return false}
    })
    // One explicit local level check. Audio stays in the page.
    ipcMain.handle('mic:arm',e=>{
      if(!trusted(e)||testing&&!deskUi||voice.busy)return false
      micUntil=Date.now()+6000
      return true
    })
  }
  ipcMain.handle('record:start',e=>{
    if(!trusted(e)||!screenGranted||closing||desk&&!voice.busy)return ''
    const id=recordings.start()
    const size=qualities[desk?settings.value.quality:'high']
    log.record(id?'录制开始':'录制创建失败',id?{宽:size.width,高:size.height,目标帧率:30,目标视频码率:size.video}:{})
    return id
  })
  ipcMain.handle('record:append',(e,id,chunk)=>trusted(e)&&recordings.append(id,chunk))
  ipcMain.handle('record:finish',(e,id)=>{
    if(!trusted(e)||typeof id!=='string')return false
    const ok=recordings.finish(id)
    log.record(ok?'录制已保存':'录制未完整保存')
    if(!voice.busy)log.endArchive()
    if(closing&&!recordings.busy&&!voice.busy)setImmediate(()=>{if(!win.isDestroyed())win.close()})
    return ok
  })
  ipcMain.handle('record:save',(e,notes)=>trusted(e)&&recordings.notes(notes))
  ipcMain.on('record:reveal',e=>{if(trusted(e)&&!testing&&recordings.latest)shell.showItemInFolder(recordings.latest)})
  win.on('close',event=>{
    if(!recordings.busy&&(!desk||!voice.busy))return
    event.preventDefault()
    if(closing)return
    closing=true
    send('record:close')
    if(desk)voice.hangup()
    setTimeout(()=>{
      if(!win.isDestroyed()){voice.abort();recordings.finish();win.close()}
    },6000)
  })
  wc.on('render-process-gone',()=>recordings.finish())
  const clearVision=()=>{
    if(screenGranted)voice.unshare()
    screenGranted=false
    generation++
    warming=undefined
    windows.clear()
    grant=undefined
    reader.stop()
  }
  const sources=async(kind:Kind)=>{
    if(!canShare()||testing&&kind==='screen')return []
    if(deskUi)return [{id:'window:fixture',name:'League of Legends (TM) Client',display_id:''}]
    const list=await desktopCapturer.getSources({types:[kind],thumbnailSize:{width:0,height:0}})
    if(kind==='screen')return list.filter(s=>s.id.startsWith('screen:'))
    const own=(id:string,target:BrowserWindow)=>id.split(':')[1]===target.getMediaSourceId().split(':')[1]
    return list.filter(s=>s.id.startsWith('window:')&&!win.isDestroyed()&&!own(s.id,win)
      &&(!testing||!!fixture&&!fixture.isDestroyed()&&own(s.id,fixture)))
  }
  ipcMain.handle('vision:sources',async (e,kind:Kind='window')=>{
    if(!canShare()||!trusted(e)||!['window','screen'].includes(kind))return []
    clearVision()
    const ticket=generation
    // Warm Windows OCR on blank pixels while the user chooses a source.
    // No window capture starts until the picker has returned a grant.
    const start=performance.now()
    if(!desk)warming=reader.scan(32,32,new Uint8Array(1024)).then(result=>{
      if(ticket===generation)log.record('OCR预热',{耗时毫秒:Math.round(performance.now()-start),成功:!result.error})
    }).catch(()=>{}).finally(()=>{if(ticket===generation)warming=undefined})
    const list=await sources(kind)
    if(ticket!==generation||!trusted(e))return []
    for(const [idx,source] of list.entries()){
      if(kind==='window'&&!deskUi&&(source.id===win.getMediaSourceId()||!source.name.trim()))continue
      let label=source.name
      if(kind==='screen'){
        const display=screen.getAllDisplays().find(d=>String(d.id)===source.display_id)
        label='屏幕 '+(idx+1)
        if(display){
          const {width,height}=display.size,k=display.scaleFactor
          label+=(display.id===screen.getPrimaryDisplay().id?' · 主屏':' · 副屏')+' · '+Math.round(width*k)+' × '+Math.round(height*k)
          if(display.label)label+=' · '+display.label
        }else label+=' · '+source.name
      }
      windows.set(randomUUID(),{kind,id:source.id,name:source.name,display:source.display_id,label})
    }
    return [...windows].map(([token,s])=>({token,name:s.label.slice(0,140)}))
  })
  ipcMain.handle('vision:cues',async e=>{
    if(!trusted(e))return []
    try{
      return await Promise.all([0,1,2,3,4,5,6,7].map(i=>readFile(dataFile('window-voice/'+i+'.wav'))))
    }catch{return []}
  })
  const setWindowScope=(replay:unknown)=>{narrator.scope=replay==='compare'?'compare':replay===true?'replay':null}
  ipcMain.handle('vision:select',(e,token,replay)=>{
    const target=windows.get(token)
    if(!canShare()||!trusted(e)||!target)return false
    windows.clear()
    setWindowScope(replay)
    grant={...target,expires:Date.now()+5000}
    return true
  })
  const allowed=()=>canShare() && !!grant && Date.now()<grant.expires
  local.setDisplayMediaRequestHandler((request,callback)=>{
    if(!allowed()||request.frame!==wc.mainFrame||wc.getURL()!==page||!request.userGesture||
      request.audioRequested||!request.videoRequested)return callback(null)
    const selected=grant!
    grant=undefined
    const ticket=generation
    void sources(selected.kind).then(list=>{
      const video=list.find(s=>s.id===selected.id&&s.name===selected.name&&s.display_id===selected.display)
      if(ticket!==generation||!video||Date.now()>=selected.expires)return callback(null)
      log.record('采集授权',{来源:selected.kind==='screen'?'整屏':'窗口'})
      screenGranted=true
      callback({video:deskUi?fixture!.webContents.mainFrame:video})
    },()=>callback(null))
  })
  ipcMain.handle('vision:scan',async(e,w,h,pixels,columns)=>{
    if(!trusted(e))return null
    const ticket=generation
    if(warming)await warming
    if(generation!==ticket||!trusted(e))return null
    if(desk&&(!screenGranted||!voice.busy))return null
    const reply=await reader.scan(w,h,pixels,columns===4?4:columns==='offer'?'offer':undefined)
    if(smoke&&process.argv.includes('--ocr-debug'))console.log('OCR',w,h,reply.ids)
    return reply
  })
  ipcMain.on('vision:stop',(e,keepWindow)=>{
    if(!trusted(e))return
    if(keepWindow===true&&screenGranted){reader.stop();return}
    clearVision()
  })
  wc.on('did-start-navigation',clearVision)
  wc.on('render-process-gone',clearVision)
  win.on('close',clearVision)
  const dial=smoke&&fixture&&(deskTest||process.argv.includes('--av-bridge'))?(await import('../../tests/av-bridge.mjs')).localDial:undefined
  const voice = new LiveController(dial&&!deskUi?'fixture':key, event => {
    log.voice(event)
    if(desk){
      if(event.type==='state'&&event.phase==='active'){
        const file=recordings.beginCall(saveText,(ok,done)=>{
          if(done)log.record(ok?'文字已保存':'文字保存失败',{会话:event.id})
          if(!wc.isDestroyed()&&wc.getURL()===page)wc.send('desk:saved',ok,done)
        })
        log.beginArchive(recordings.directory,file)
        log.record('通话归档',{会话:event.id,文件前缀:file,文字:saveText,版本:app.getVersion()})
      }
      if(event.type==='caption')recordings.caption(event)
      if(event.type==='state'&&event.phase==='idle'){
        recordings.endCall()
        if(!recordings.busy)log.endArchive()
        if(closing&&!recordings.busy)setImmediate(()=>{if(!win.isDestroyed())win.close()})
      }
    }
    if (!wc.isDestroyed() && wc.getURL() === page) wc.send('voice:event',event.type==='caption'?{...event,text:redact(event.text)}:event)
  },dial,status=>log.record('语音网关拒绝',{HTTP:status}))
  if(desk)applySettings()
  const narrator=new Narrator(voice,(message,id)=>{
    if(!wc.isDestroyed()&&wc.getURL()===page)wc.send('review:message',message,id)
  },smoke)
  const stopReview=()=>{narrator.scope=null;narrator.stop()}
  const film=new FilmReader()
  let filmId=0,selectedFile=''
  let moments:Moment[]=[],complete=false,saving=false
  const closeFilm=()=>{filmId++;selectedFile='';film.stop();moments=[];complete=false}
  ipcMain.handle('film:save',async(e,id,notes)=>{
    if(!trusted(e)||id!==filmId||saving||narrator.scope!=='replay')return 'failed'
    saving=true
    try{
      if(!Array.isArray(notes)||notes.length>moments.length)return 'failed'
      const html=report(moments.slice(0,notes.length),notes,complete&&notes.length===moments.length)
      if(!html)return 'failed'
      const path=smoke?join('out','kiwi-test','review-export.html'):
        (await dialog.showSaveDialog(win,{title:'保存本机复盘报告',defaultPath:'MOSS-Live 海克斯复盘.html',
          filters:[{name:'HTML 复盘报告',extensions:['html']}]})).filePath
      if(!path||id!==filmId||!trusted(e))return 'cancelled'
      if(extname(path).toLowerCase()!=='.html'||(!smoke&&!/^[a-z]:[\\/][^:]+$/i.test(path)))return 'failed'
      if(smoke)await mkdir('out/kiwi-test',{recursive:true})
      await writeFile(path,html,'utf8')
      return 'saved'
    }catch{return 'failed'}finally{saving=false}
  })
  ipcMain.handle('film:open',async e=>{
    if(!trusted(e)||voice.busy)return 0
    closeFilm()
    const id=filmId
    const path=smoke?process.argv.find(arg=>arg.startsWith('--recording='))?.slice(12):
      (await dialog.showOpenDialog(win,{title:'选择已结束的个人回放',properties:['openFile'],
        filters:[{name:'本机录像',extensions:['mp4','m4s','mov','mkv','webm']}]})).filePaths[0]
    if(!path||filmId!==id||!trusted(e))return 0
    selectedFile=path
    return id
  })
  ipcMain.on('film:begin',(e,id)=>{
    if(!trusted(e)||filmId!==id||!selectedFile||voice.busy)return
    const path=selectedFile
    selectedFile=''
    narrator.scope='replay'
    void film.read(path,evt=>{
      if(id!==filmId||wc.isDestroyed()||wc.getURL()!==page)return
      if(evt.kind==='shot')moments.push({at:evt.at,ids:evt.ids})
      if(evt.kind==='done')complete=true
      wc.send('film:event',id,evt)
    })
  })
  ipcMain.on('film:stop',e=>{if(trusted(e))closeFilm()})
  wc.on('did-start-navigation',closeFilm)
  wc.on('render-process-gone',closeFilm)
  win.on('unresponsive',closeFilm)
  win.on('close',closeFilm)
  ipcMain.handle('vision:image',e=>{
    if(!trusted(e)||voice.busy)return false
    narrator.scope='image'
    return true
  })
  ipcMain.handle('review:explain',(e,pick)=>trusted(e)?narrator.explain(pick):null)
  ipcMain.handle('review:authorize',(e,limit)=>!!trusted(e)&&narrator.authorize(limit))
  let proofGranted=false
  ipcMain.handle('review:window',(e,limit,consent)=>{
    if(!trusted(e)||paidProof&&(proofGranted||limit!==3))return false
    const ok=narrator.authorizeWindow(limit,consent)
    if(ok)log.record('讲解授权',{上限:limit})
    if(paidProof&&ok)proofGranted=true
    return ok
  })
  ipcMain.handle('review:guide',(e,pick)=>trusted(e)?narrator.guide(pick):null)
  ipcMain.handle('review:speak',(e,pick,mode,consent,brief)=>trusted(e)?narrator.say(pick,mode,consent,brief===true):0)
  ipcMain.on('review:stop',(e,reset,revoke)=>{if(trusted(e))reset===true?stopReview():narrator.stop(revoke===true)})
  wc.on('did-start-navigation',stopReview)
  wc.on('render-process-gone',stopReview)
  win.on('unresponsive',stopReview)
  win.on('close',stopReview)
  local.setPermissionCheckHandler((sender,permission,_origin,details) =>
    sender===wc && wc.getURL()===page && (permission==='display-capture'?allowed():
    // For the desktop page this only reveals device names. Opening a device
    // still goes through the request handler below.
    permission==='media' && details.mediaType==='audio' && (desk||!testing&&voice.canRequestMic)))
  local.setPermissionRequestHandler((sender,permission,respond,details) => {
    respond(sender===wc && wc.getURL()===page && details.isMainFrame && (permission==='display-capture'?allowed():
      !testing && permission==='media' && (voice.canRequestMic||Date.now()<micUntil&&!voice.busy) && 'mediaTypes' in details && details.mediaTypes?.length===1 && details.mediaTypes[0]==='audio'))
  })
  ipcMain.handle('voice:available',e=>Boolean(trusted(e) && voice.available))
  ipcMain.handle('voice:diagnose',e=>Boolean(trusted(e) && !voice.busy && diagnostic()))
  ipcMain.handle('voice:command',(e,command:unknown)=>{
    if(!trusted(e)||keyBusy||closing)return 0
    if(desk&&!settings.value.autoOffer&&command&&typeof command==='object'&&'type' in command&&
        ['fast','offer','board'].includes(String(command.type)))return 0
    if(!screenGranted&&command&&typeof command==='object'&&('screen' in command||
      'type' in command&&(command.type==='frame'||command.type==='board'||command.type==='fast')))return 0
    return voice.handle(command)
  })
  ipcMain.handle('window:pin',(e,on:unknown)=>{
    if (!trusted(e) || typeof on!=='boolean') return false
    win.setAlwaysOnTop(on)
    return win.isAlwaysOnTop()
  })
  wc.on('did-start-navigation',()=>voice.abort())
  wc.on('render-process-gone',()=>voice.abort())
  win.on('unresponsive',()=>voice.abort())
  win.on('close',()=>{if(!desk)voice.abort()})
  function privacyStop(){
    log.record('锁屏或休眠')
    clearVision()
    narrator.stop(true)
    voice.abort()
    if(!wc.isDestroyed()&&wc.getURL()===page)wc.send('vision:privacy')
  }
  if(!smoke){
    powerMonitor.on('suspend',privacyStop)
    powerMonitor.on('lock-screen',privacyStop)
  }
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', event => event.preventDefault())
  const sample = process.argv.includes('--sample') || (smoke && process.argv.includes('--demo'))
  const practice = new Practice(view => {
    if (!wc.isDestroyed() && wc.getURL() === page) wc.send('practice:view', view)
  }, setTimeout, sample)
  ipcMain.handle('practice:action', (event, input: unknown) => {
    if (!trusted(event) || !validAction(input)) {
      throw new Error('Invalid practice action')
    }
    if (input.type==='reset' || input.type==='disconnect') voice.abort()
    practice.dispatch(input)
  })
  win.on('closed', () => {
    recordings.endCall()
    recordings.finish()
    for(const k of ['start','append','finish','save'])ipcMain.removeHandler('record:'+k)
    ipcMain.removeAllListeners('record:reveal')
    log.record('窗口已关闭')
    ipcMain.removeHandler('diag:info')
    ipcMain.removeHandler('desk:heroes')
    nativeTheme.removeAllListeners('updated')
    for(const channel of ['prefs:read','prefs:write','prefs:reset','prefs:folder','key:save','key:check','key:forget',
      'voices:list','voices:preview','link:open','mic:arm'])ipcMain.removeHandler(channel)
    for(const channel of ['diag:event','diag:mark','diag:reveal'])ipcMain.removeAllListeners(channel)
    powerMonitor.removeListener('suspend',privacyStop)
    powerMonitor.removeListener('lock-screen',privacyStop)
    ipcMain.removeHandler('film:open')
    ipcMain.removeHandler('film:save')
    ipcMain.removeHandler('review:authorize')
    ipcMain.removeHandler('review:window')
    ipcMain.removeHandler('review:guide')
    for(const channel of ['film:begin','film:stop'])ipcMain.removeAllListeners(channel)
    ipcMain.removeAllListeners('review:stop')
    for(const channel of ['vision:image','vision:cues','review:explain','review:speak'])ipcMain.removeHandler(channel)
    ipcMain.removeAllListeners('vision:stop')
    for(const channel of ['vision:sources','vision:select','vision:scan'])ipcMain.removeHandler(channel)
    for (const channel of ['practice:action','voice:available','voice:diagnose','voice:command','window:pin']) ipcMain.removeHandler(channel)
  })
  await win.loadURL(page)
  if(verify){
    const ok=await wc.executeJavaScript(`(async()=>{
      for(let n=0;n<120&&!document.body.dataset.ready;n++)await new Promise(r=>setTimeout(r,35))
      return !!document.body.dataset.ready&&document.querySelector('#begin').disabled&&
        !document.querySelector('#callPreview').srcObject&&!document.querySelector('#capture').checked&&
        !document.querySelector('#keepText').checked&&MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')&&
        (await window.desk.library()).some(row=>row.name.startsWith('珠光护手'))&&await window.voice.diagnose()
    })()`,true)
    log.record('EXE自检',{通过:!!ok,看屏工作台:true})
    win.close()
    app.exit(ok?0:2)
    return
  }
  if(deskTest&&fixture){
    try{deskUi?await (await import('../../tests/desk-ui.mjs')).deskUiCheck(win,fixture):
      await (await import('../../tests/desk.mjs')).deskCheck(win,fixture,deskPaid)}
    catch(error){
      if(!win.isDestroyed()){
        const ended=new Promise<void>(resolve=>win.once('closed',()=>resolve()))
        win.close()
        await ended
      }
      throw error
    }
    finally{fixture.destroy()}
    if(!win.isDestroyed())win.close()
    return
  }
  if (!testing) {
    if(process.argv.includes('--minimized')){
      win.showInactive()
      win.minimize()
    }else win.show()
    return
  }
  console.log('Electron', process.versions.electron, 'Node', process.versions.node,
    'scale', screen.getDisplayMatching(win.getBounds()).scaleFactor)
  const { run } = sample ? await import('../../tests/smoke.mjs') : await import('../../tests/kiwi-smoke.mjs')
  if(avTest){
    const {testCompanion}=await import('../../tests/av-smoke.mjs')
    await testCompanion(wc,setWindowScope,paidAV?key:undefined)
  }else if(fixture||process.argv.includes('--window-stream')){
    const {windowSmoke}=await import('../../tests/window-smoke.mjs')
    try{await windowSmoke(win,setWindowScope,fixture,paidProof)}
    finally{fixture?.destroy()}
  }else await run(win,setWindowScope)
  // Exercise the desktop shutdown path and let Chromium release the view before quitting.
  if (!win.isDestroyed()) win.close()
}
launch().catch(error => {
  if (testing) console.error(error)
  else if(app.isPackaged)dialog.showErrorBox('MossBuddy','桌面启动失败，请检查磁盘空间和应用文件。')
  else console.error('桌面启动失败，请重新构建。')
  app.exit(1)
})
