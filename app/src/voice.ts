export type Limit = 1 | 5 | 25 | 60
export type ScreenMode='auto'|'ask'
export type VideoConfig={codec:'vp8';fps:number;bitrate:number;side:number;keyMs:number}
export type Phase = 'idle' | 'permission' | 'connecting' | 'attaching' | 'setting' | 'media' | 'active' | 'closing'

export type VoiceCommand =
  | {type:'offer';id:number;hero:number;ids:number[];ms:number;leaving?:true}
  | {type:'fast';id:number;ids:number[];manual:boolean;ticket:number}
  | {type:'prepare', minutes:Limit, consent:true,screen?:ScreenMode,remember?:boolean}
  | {type:'share';id:number;screen:ScreenMode}
  | {type:'forget'}
  | {type:'frame';id:number;bytes:Uint8Array;key:boolean;ms:number}
  | {type:'board';id:number;hero:number;ids:number[];quick:boolean}
  | {type:'unshare';id:number}
  | {type:'connect'|'cancel'|'end'|'failed'|'cut', id:number}
  | {type:'mute', id:number, muted:boolean}
  | {type:'mic', id:number, pcm:Uint8Array}
  | {type:'played', id:number, chunk:number}
  | {type:'stopped', id:number, run:number, partial:number}

export type VoiceEvent = {id:number} & (
  | {type:'offer';hero:number;ids:number[];ms:number}
  | {type:'defaultVoice'}
  | {type:'scan';ticket:number}
  | {type:'answerTime';kind:'选牌'|'出装'|'资料'|'核对画面';step:'请求'|'首音'|'超时';ms:number;sinceStop:number}
  | {type:'memory';count:number}
  | {type:'quick';slot:number;count:number;label:string;requested:number;asked:number}
  | {type:'progress';kind:'confirmed'|'audio'|'played'|'queued'|'video';ms:number}
  | {type:'features';tools:boolean;video?:VideoConfig;requested:boolean}
  | {type:'shared';frames:number}
  | {type:'knowledge';kind:'lookup'|'missing'|'board'|'advice'|'cleared'|'confirmed'|'insufficient';count:number;slot?:number;choice?:number;card?:number;hero?:number;basis?:'overall'|'hero'|'close'}
  | {type:'state', phase:Phase, message:string, started:number}
  | {type:'caption', who:'me'|'model', text:string, turn:string}
  | {type:'speech', active:boolean}
  | {type:'audio', run:number, chunk:number, pcm:Uint8Array}
  | {type:'stop', run:number}
)

export interface VoiceBridge {
  available(): Promise<boolean>
  pin(on:boolean): Promise<boolean>
  diagnose(): Promise<boolean>
  command(cmd:VoiceCommand): Promise<number>
  subscribe(listener:(event:VoiceEvent)=>void):()=>void
}
