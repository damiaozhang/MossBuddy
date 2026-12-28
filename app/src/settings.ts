import {hasSecret} from './privacy.js'
// Shared by the main process, the settings panel and the tests. No I/O here.
export const models=['moss-live-1.1','moss-live-1.1-2026-12-03'] as const
export const tones=['buddy','coach','lively','quiet'] as const
export const initiatives=['cautious','normal','eager'] as const
export const minuteChoices=[1,5,25,60] as const
export const themes=['dark','light','system'] as const
export const glows=['moss','frost','hex'] as const
export const captionSizes=['small','medium','large'] as const
export const shortcutNames=['keyPause','keyMark','keyPick'] as const

// Recording presets. Bitrates drive both MediaRecorder and the size estimate.
export const qualities={
  high:{width:1920,height:1080,video:10_000_000},
  balanced:{width:1920,height:1080,video:6_000_000},
  light:{width:1280,height:720,video:3_500_000}
} as const
export type Quality=keyof typeof qualities
export const gigabytesPerHour=(q:Quality)=>(qualities[q].video+128_000)*3600/8/1e9

export interface Settings {
  model:typeof models[number]
  voice:string
  voiceName:string
  name:string
  tone:typeof tones[number]
  extra:string
  initiative:typeof initiatives[number]
  autoOffer:boolean
  remember:boolean
  minutes:typeof minuteChoices[number]
  // Device labels, not ids. Chromium re-salts device ids on every launch.
  mic:string
  speaker:string
  volume:number
  echo:boolean
  noise:boolean
  gain:boolean
  capture:boolean
  keepText:boolean
  quality:Quality
  folder:string
  theme:typeof themes[number]
  glow:typeof glows[number]
  captions:typeof captionSizes[number]
  pin:boolean
  calm:boolean
  keyPause:string
  keyMark:string
  keyPick:string
}
export type ShortcutName=typeof shortcutNames[number]

export const defaults:Readonly<Settings>=Object.freeze({
  model:'moss-live-1.1',voice:'',voiceName:'',name:'moss',tone:'buddy',extra:'',initiative:'normal',
  autoOffer:false,remember:true,minutes:5,
  mic:'',speaker:'',volume:100,echo:true,noise:true,gain:true,
  capture:false,keepText:false,quality:'high',folder:'',
  theme:'dark',glow:'moss',captions:'medium',pin:false,calm:false,
  keyPause:'Control+Shift+F8',keyMark:'Control+Shift+F9',keyPick:'Control+Shift+F10'
})

const flag=(v:unknown)=>typeof v==='boolean'
const text=(max:number)=>(v:unknown)=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v)
const one=(list:readonly unknown[])=>(v:unknown)=>list.includes(v)
// At least one real modifier, so a global shortcut never swallows ordinary typing or game keys.
export const validShortcut=(v:unknown)=>typeof v==='string'&&
  /^(?:Control\+Alt\+Shift|Control\+Alt|Control\+Shift|Alt\+Shift|Control|Alt)\+(?:[A-Z0-9]|F(?:[1-9]|1[0-2]))$/.test(v)

const rules:{[K in keyof Settings]:(v:unknown)=>boolean}={
  model:one(models),voice:v=>v===''||typeof v==='string'&&/^[\w-]{1,128}$/.test(v),voiceName:text(80),
  name:v=>text(12)(v)&&!!(v as string).trim()&&!/[\r\n]/.test(v as string),tone:one(tones),extra:text(300),initiative:one(initiatives),
  autoOffer:flag,remember:flag,minutes:one(minuteChoices),mic:text(200),speaker:text(200),
  volume:v=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=150,
  echo:flag,noise:flag,gain:flag,capture:flag,keepText:flag,quality:one(Object.keys(qualities)),folder:text(500),
  theme:one(themes),glow:one(glows),captions:one(captionSizes),pin:flag,calm:flag,
  keyPause:validShortcut,keyMark:validShortcut,keyPick:validShortcut
}

// Unknown fields and invalid values fall back to the base, one field at a time.
export function merge(base:Readonly<Settings>,patch:unknown):Settings{
  const next:Record<string,unknown>={...base}
  if(patch&&typeof patch==='object'&&!Array.isArray(patch)){
    for(const [key,value] of Object.entries(patch)){
      if(typeof value==='string'&&hasSecret(value))continue
      if(Object.hasOwn(rules,key)&&rules[key as keyof Settings](value))next[key]=value
    }
  }
  const s=next as unknown as Settings
  const keys=shortcutNames.map(k=>s[k])
  if(new Set(keys).size<keys.length)for(const k of shortcutNames)next[k]=base[k]
  return s
}

const manners:Record<Settings['tone'],string>={
  buddy:'你是陪用户聊游戏的中文语音搭子。语气简洁自然，尊重用户的情绪。',
  coach:'你是冷静的中文游戏教练。先给结论，再给一个关键理由，不闲聊，不说教。',
  lively:'你是爱接梗的中文游戏搭子。语气轻快，偶尔开一句玩笑，对方着急或沮丧时立刻收住。',
  quiet:'你是安静的中文游戏搭子。被问到才开口，每次尽量只说一句话。'
}
export interface CallStyle {review?:boolean;publicReplay?:boolean;voice:string;name:string;prompt:string;preset:Settings['initiative']}
export function callStyle(s:Settings):CallStyle{
  const extra=s.extra.trim()
  return {voice:s.voice,name:s.name.trim(),preset:s.initiative,
    prompt:manners[s.tone]+(extra?'\n用户希望你：'+extra:'')}
}

// The renderer names a destination. Only the main process knows the address.
export const links={
  mayhem:'https://arammayhem.com/data/',
  attribution:'https://creativecommons.org/licenses/by/4.0/',
  official:'https://www.moss.cn/models/moss-live',
  keys:'https://platform.moss.cn/app/api-keys/',
  playground:'https://platform.moss.cn/app/playground?model=moss-live-1.1',
  docs:'https://platform.moss.cn/docs/reference/moss-live/',
  pricing:'https://platform.moss.cn/pricing',
  usage:'https://platform.moss.cn/app/usage',
  voices:'https://create.moss.cn/voice/library',
  github:'https://github.com/OpenMOSS/MOSS-Live'
} as const
export type LinkName=keyof typeof links

export type KeySource='none'|'vault'|'environment'|'session'
export interface Account {ready:boolean;source:KeySource;checked:boolean}
export interface KeyResult {ok:boolean;tone:'good'|'warn'|'bad';message:string;account:Account}
export interface VoiceChoice {id:string;name:string;detail:string;preview:boolean}
export interface PrefsView {hasPack?:boolean;
  settings:Settings
  account:Account
  folder:string
  version:string
  shortcuts:Record<ShortcutName,boolean>
}
export interface PrefsBridge {
  read():Promise<PrefsView>
  write(patch:Partial<Settings>):Promise<PrefsView>
  reset():Promise<PrefsView>
  folder(action:'choose'|'reset'):Promise<PrefsView>
  saveKey(value:string):Promise<KeyResult>
  checkKey():Promise<KeyResult>
  forgetKey():Promise<KeyResult>
  voices():Promise<{ok:boolean;message:string;list:VoiceChoice[]}>
  preview(id:string):Promise<Uint8Array|null>
  open(link:LinkName):Promise<boolean>
  armMic():Promise<boolean>
}
