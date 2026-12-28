import {strict as assert} from 'node:assert'
import type WebSocket from 'ws'
import {MockSocket,media,attached} from './voice-fixture.mjs'

// Exercise the production picker, IPC and session controller. Only the remote
// transport and physical microphone are replaced in this offline run.
export function localDial(){
  assert.ok(process.argv.includes('--smoke'))
  const socket=new MockSocket()
  let closing=false
  const send=socket.send.bind(socket)
  socket.send=p=>{
    send(p)
    const last=socket.sent.at(-1)
    if(process.argv.includes('--desk-ui')&&last?.action==='conversation.item.create'){
      const item=last.item as {type:string;call_id:string;output:string}
      if(item.type==='function_call_output'&&item.call_id==='reference'){
        assert.match(item.output,/珠光护手.*选取率/)
        setImmediate(()=>socket.event('conversation.item.created',{item}))
      }
    }
    if(!closing&&socket.sent.at(-1)?.action==='session.close'){
      closing=true
      setImmediate(()=>socket.event('session.closed',{usage:{audio_duration_ms:1000}}))
    }
  }
  setTimeout(()=>{
    socket.emit('open')
    socket.event('session_attached',attached)
    const config=socket.sent.find(p=>p.action==='session.update')?.session as {tools?:{name:string}[]}
    const tools=config?.tools?.map(t=>t.name)??[]
    if(process.argv.includes('--desk-ui'))assert.deepEqual(tools,['lookup_mayhem'])
    socket.event('session.updated',{error:'',tools,reply_language:'zh'})
    socket.event('media.configured',{...media,video:{stream:{codec:'vp8',fps:6,max_long_side:960,bitrate_kbps:1000,keyframe_interval_ms:2000}}})
    if((process.argv.includes('--desk-test')||process.argv.includes('--desk-ui'))&&!process.argv.includes('--replay-offers'))setTimeout(()=>{
      if(closing)return
      socket.event('input.transcript.updated',{turn:'u',text:'请问'})
      socket.event('input.transcript.done',{turn:'u',text:'我现在共享的画面里有什么？'})
      socket.event('output.transcript.done',{run_id:'answer',text:'这是模拟通话。画面中央显示着四位数字。'})
      socket.event('response.audio.context',{run_id:'answer',turn_id:'t',chunk_id:'part'})
      const data=Buffer.alloc(48000)
      for(let i=0;i<24000;i++)data.writeInt16LE(Math.round(5000*Math.sin(2*Math.PI*472*i/48000)),2*i)
      socket.emit('message',data,true)
      setTimeout(()=>{
        if(closing)return
        socket.event('input.speech.stopped',{})
        if(tools.includes('lookup_mayhem')){
          socket.event('response.function_call_arguments.done',{name:'lookup_mayhem',call_id:'reference',arguments:JSON.stringify({query:'珠光护手'})})
          return
        }
        socket.event('response.function_call_arguments.done',{name:'lookup_hextech',call_id:'fast',arguments:JSON.stringify({
          hero:'伊泽瑞尔',current:true,stage:1,names:['虚幻武器','弹跳蜜蜂','亮出你的剑']
        })})
      },900)
    },750)
  },30)
  return socket as unknown as WebSocket
}
