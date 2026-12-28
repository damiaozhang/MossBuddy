import type { ReplayState } from '../../core/game-state.mjs'

export type Facts = ReplayState['snapshot']
export type Slot = 0 | 1 | 2
export interface Moment {
  at:number
  ids:BoardIDs
}
export interface ReviewNote {
  hero:number|null
  via:'direct'|'recent'|'manual'|'unknown'
  mine:Slot|3|null
  star:boolean
}
export type FilmEvent =
  | {kind:'start';total:number}
  | {kind:'progress';at:number}
  | {kind:'hud';at:number;image:string}
  | {kind:'shot';at:number;ids:BoardIDs;image:string}
  | {kind:'done';at:number;frames:number}
  | {kind:'error';message:string}
export interface FilmBridge {
  auto:boolean
  open():Promise<number>
  begin(id:number):void
  save(id:number,notes:ReviewNote[]):Promise<'saved'|'cancelled'|'failed'>
  stop():void
  listen(callback:(id:number,event:FilmEvent)=>void):void
}
export interface ScanResult {
  quartet?:(number|null)[]
  self?:number
  ids: [number|null,number|null,number|null]
  row?:{y:number;height:number}
  error?: 'offline'|'language'|'invalid'
}
export interface ReplayHero {id:number; name:string; title:string; alias:string; feature:string}
export type BoardIDs=ScanResult['ids']|[number,number,number,number]
export interface ReplayPick { hero:number; ids:BoardIDs }
export interface Explanation { text:string; brief?:string; evidence:string; slot?:number; gains?:Array<number|null>; close?:boolean }
export interface ExplainBridge {
  authorizeWindow(limit:number,consent:true):Promise<boolean>
  guide(pick:ReplayPick):Promise<{id:number;remaining:number}|null>
  authorize(limit:1|3|5):Promise<boolean>
  explain(pick:ReplayPick):Promise<Explanation|null>
  speak(pick:ReplayPick,mode:'local'|'moss',consent:true,brief?:boolean):Promise<number>
  stop(reset?:boolean,revoke?:boolean):void
  listen(callback:(message:string,id:number)=>void):void
}
export interface VisionBridge {
  chooseGame:boolean
  onPrivacyStop(callback:()=>void):void
  sources(kind?:'screen'|'window'):Promise<{token:string;name:string}[]>
  select(token:string,replay:boolean|'compare'):Promise<boolean>
  cues():Promise<Uint8Array[]>
  image():Promise<boolean>
  scan(width:number,height:number,gray:Uint8Array,columns?:4|'offer'):Promise<ScanResult>
  stop(keepWindow?:boolean):void
}
export type Tier = 'silver' | 'gold' | 'prismatic'
export interface Rank101 {
  id:number
  name:string
  tier:Tier
  rank:number
  prior:number|null
  reliable:number
  winRate:number
  pickRate:number
  sample:number
  recommended:number[]
  heroDate:string|null
}
export interface Source101 {
  version:string
  previous:string
  date:string
  heroes:Record<number,{name:string; title:string; alias:string}>
}
export interface Augment {
  qq?:Rank101
  id: number
  key: string
  name: string
  tier: Tier
  tags: string[]
  effect: string
  communityId?: string
  en?: string
}
export type BuildRow={items:string[];sample:number;pick:number}
export type Builds={version:string;date:string;namesVersion:string;rows:Record<number,{core:BuildRow[];boots:BuildRow[]}>}
export interface Library {
  builds:Builds
  roster:ReplayHero[]
  qq:Source101
  all: Augment[]
  unmatched: Pick<Augment,'name'|'tier'|'en'|'communityId'>[]
  patch: string
  version: string
  date: string
}
export interface Comparison {
  name: string
  cautions: string[]
  notes: string[]
}
export type Action =
  | { type: 'read' | 'deal' | 'reset' | 'disconnect' | 'connect' | 'interrupt' | 'query' | 'undo' }
  | { type: 'reroll', slot: Slot }
  | { type: 'review', ids: ScanResult['ids'], epoch:number, revision:number }
  | { type: 'select', slot: Slot, epoch: number, revision: number }
  | { type: 'place', slot: Slot, epoch: number, revision: number, id: number }
  | { type: 'hero', value: string }
  | { type: 'goal', value: Facts['goal'] }
  | { type: 'item' | 'flag', value: string }

export interface View {
  library?: Library
  comparison?: Comparison[]
  communityAvailable: boolean
  facts: Facts
  connected: boolean
  refreshing: Slot[]
  pending: boolean
  discarded: number
  status: string
}

export interface Bridge {
  send(action: Action): Promise<void>
  subscribe(callback: (state: View) => void): void
}
