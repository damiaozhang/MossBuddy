import assert from 'node:assert/strict'
import { ipcMain, type WebContents } from 'electron'
import type WebSocket from 'ws'
import { LiveController } from '../src/main/live.mjs'
import { attached, media, MockSocket } from './voice-fixture.mjs'

type Run = (value:string)=>Promise<unknown>

// Installed only in the last step of an offline smoke run. Real device access
// remains blocked in the main process. Both audio graphs are non-realtime.
export async function testVoiceUI(wc:WebContents, script:Run, click:Run, check:Run, capture:Run) {
  assert.ok(process.argv.includes('--smoke'))
  let socket=new MockSocket()
  let attempts=0
  const controller=new LiveController('local-test',e=>wc.send('voice:event',e),()=>{
    attempts++
    return socket as unknown as WebSocket
  })
  ipcMain.removeHandler('voice:available')
  ipcMain.removeHandler('voice:command')
  ipcMain.handle('voice:available',e=>e.sender===wc)
  ipcMain.handle('voice:command',(e,cmd)=>e.sender===wc?controller.handle(cmd):0)
  try {
    await wc.loadURL(wc.getURL())
    await check('document.querySelector("#message").textContent.includes("已检测")')
    await script(`(()=>{
      const t=window.fixture={access:'denied',requests:0,stops:0}
      Object.defineProperty(navigator,'mediaDevices',{value:{async getUserMedia(options){
        t.requests++
        if (options.video!==false || t.access==='denied') throw new DOMException('Denied','NotAllowedError')
        if (t.access==='delay') await new Promise(resolve=>t.allow=resolve)
        t.track={readyState:'live',enabled:true,stop(){t.stops++;this.readyState='ended'}}
        return {getTracks:()=>[t.track],getAudioTracks:()=>[t.track]}
      }}})
      window.AudioContext=class extends OfflineAudioContext {
        constructor({sampleRate}){
          super(1,sampleRate/10,sampleRate)
          if(sampleRate===16000)t.input=this
        }
        async resume(){}
        async close(){}
        getOutputTimestamp(){return {contextTime:0.088}}
        createMediaStreamSource(){
          const source=this.createConstantSource()
          source.offset.value=.125
          source.start()
          return source
        }
      }
    })()`)
    await click('#voiceTab')
    await click('#markTime')
    await check('document.querySelector("#markCount").textContent.includes("1")')
    await click('#logs')
    await check('document.querySelector("#logDialog").open && document.querySelector("#logInfo").textContent.includes(".log") && document.querySelector("#logInfo").textContent.includes("最近标记 #1")')
    await capture('log-info')
    await click('#closeLogs')
    await click('#limits button[data-min="5"]')
    await click('#startLive')
    await check('document.querySelector("#consent").open && document.querySelector("#minuteCount").textContent==="5"')
    await capture('consent')
    await click('#cancelCall')
    assert.equal(await script('fixture.requests'),0)
    assert.equal(attempts,0)
    const consent=async()=>{
      await click('#startLive')
      await click('#acceptCall')
    }
    await consent()
    await check('document.querySelector("#message").textContent.includes("权限被拒绝")')
    assert.equal(attempts,0)
    await script('fixture.access="delay"')
    await consent()
    await check('typeof fixture.allow==="function"')
    await click('#hang')
    await check('!document.querySelector("#setup").hidden')
    await script('fixture.allow()')
    await check('fixture.stops===1')
    assert.equal(attempts,0)
    await script('document.getElementById("keepNotes").checked=true')
    await script('fixture.access="allow"')
    await consent()
    await check('document.querySelector("#phase").textContent==="正在连接"')
    assert.equal(attempts,1)
    assert.equal(await script('fixture.track.enabled'),false)
    socket.emit('open')
    socket.event('session_attached',attached)
    socket.event('session.updated',{error:'',reply_language:'zh'})
    socket.event('media.configured',media)
    await check('fixture.track.enabled && document.querySelector("#practiceTab").disabled')
    await script('fixture.input.startRendering().then(()=>true)')
    await check('document.querySelector("#meter .lit")!==null')
    await click('#mute')
    await check('!fixture.track.enabled && document.querySelector("#micState b").textContent==="麦克风 关"')
    assert.equal(socket.sent.filter(p=>p.action==='mic' && p.length===641).length,5)
    await click('#mute')
    await check('fixture.track.enabled')
    socket.event('input.transcript.done',{turn:'u',text:'test'})
    socket.event('input.transcript.revised',{turn:'u',text:'revised'})
    socket.event('output.transcript.updated',{run_id:'r1',text:'<script>test</script>'})
    await check('document.querySelectorAll("#lines p").length===2 && !document.querySelector("#lines script") && document.querySelector("#lines").textContent.includes("revised")')
    socket.chunk('c1')
    await check('document.querySelector("#phase").textContent.includes("正在回答")')
    await script('window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))')
    await check('!document.querySelector("#phase").textContent.includes("正在回答")')
    assert.deepEqual(socket.sent.slice(-2).map(e=>e.action),['response.cancel','playback.stopped'])
    assert.equal(socket.sent.at(-1)?.played_audio_ms,80)
    await click('#showNotes')
    await check('notesPreview.textContent.includes("revised")&&!notesPreview.querySelector("script")')
    await click('#saveNotes')
    await check('!notesDialog.open&&noteStatus.textContent.includes("已导出")')
    await click('#clearCaptions')
    await check('!document.querySelector("#lines").childElementCount')
    await click('#hideCaptions')
    socket.event('input.transcript.done',{turn:'hidden',text:'private'})
    await check('document.querySelector("#clearCaptions").disabled')
    await click('#hideCaptions')
    socket.event('input.transcript.done',{turn:'u2',text:'test'})
    await check('document.querySelector("#lines").childElementCount===1 && document.querySelector("#lines").textContent.includes("test")')
    wc.send('diag:toggle')
    await check('fixture.stops===2 && !document.querySelector("#lines").childElementCount')
    assert.equal(socket.sent.at(-1)?.action,'session.close')
    socket.event('session.closed',{usage:{audio_duration_ms:3000}})
    await check('document.querySelector("#message").textContent.includes("3 秒") && !document.querySelector("#practiceTab").disabled')
    await check('!document.querySelector(".privacy .on") && document.querySelector("#startLive").textContent==="继续对话"')
    await check('noteStatus.textContent.includes("已自动保存")')
    await capture('paused')
    wc.send('diag:toggle')
    await click('#startLive')
    await click('#cancelCall')
    assert.equal(attempts,1)
    assert.equal(await script('fixture.requests'),3)
    socket=new MockSocket()
    await consent()
    await check('document.querySelector("#phase").textContent==="正在连接"')
    assert.equal(attempts,2)
    socket.emit('open')
    socket.event('session_attached',attached)
    socket.event('session.updated',{error:'',reply_language:'zh'})
    socket.event('media.configured',media)
    await check('fixture.track.enabled')
    await click('#hang')
    await check('fixture.stops===3')
    socket.event('session.closed',{usage:{audio_duration_ms:1000}})
    await check('document.querySelector("#startLive").textContent==="开始通话" && !document.querySelector(".privacy .on")')
    assert.equal(controller.busy,false)
    console.log('VOICE UI PASS · offline only · marker, consent, denial, late device, mute, captions, pause, reconnect, release')
  } finally {
    controller.abort()
    ipcMain.removeHandler('voice:available')
    ipcMain.removeHandler('voice:command')
  }
}
