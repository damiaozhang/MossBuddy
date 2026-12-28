import { EventEmitter } from 'node:events'

export const ref={run_id:'r1',turn_id:'t1'}
export const pcm={format:'pcm16',channels:1,framing:'s16le'}
export const media={playback:'client',input_audio:{...pcm,sample_rate:16000},output_audio:{...pcm,sample_rate:48000}}
export const attached={session_id:'local-session',delegation:'none',memory_scope:'session'}

export class MockSocket extends EventEmitter {
  sent:Record<string,unknown>[]=[]
  readyState=1
  bufferedAmount=0
  send(packet:string|Uint8Array) {
    this.sent.push(typeof packet==='string'?JSON.parse(packet):{action:'mic',length:packet.length})
  }
  terminate(){this.readyState=3}
  event(action:string,data:unknown={}){this.emit('message',Buffer.from(JSON.stringify({action,data})),false)}
  chunk(key:string,ids=ref){
    this.event('response.audio.context',{...ids,chunk_id:key})
    this.emit('message',Buffer.alloc(9600),true)
  }
}
