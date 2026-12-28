import {data,dataFile,hasPack} from './local.mjs'
import { createRequire } from 'node:module'
import { roster } from './hero101.mjs'
import type { Comparison, Facts, Library, Rank101, Source101 } from '../shared.js'

type Snapshot = Omit<Library,'qq'|'roster'|'builds'> & { mode: string; release: string }
const snapshot=data<Snapshot>('kiwi',{all:[],unmatched:[],mode:'',release:'',version:'',date:'',patch:''})
const qq=data<Source101 & {rows:Rank101[]}>('qq101',{rows:[],version:'',previous:'',date:'',heroes:{}})
const stats=new Map(qq.rows.map(r=>[r.id,r]))
const builds=data<Library['builds']>('builds101',{rows:{},date:'',namesVersion:'',version:''})
export const library: Library = {
  builds,
  roster,
  qq:{version:qq.version,previous:qq.previous,date:qq.date,heroes:qq.heroes},
  all: snapshot.all.filter(r => r.name.trim()).map(a=>({...a,qq:stats.get(a.id)})),
  unmatched: snapshot.unmatched,
  version: snapshot.version, patch: snapshot.patch, date: snapshot.date
}
export const byId = new Map(library.all.map(r => [r.id, r]))
export const byName = new Map(library.all.map(r => [r.name, r]))
const mapped = new Map(library.all.filter(a => a.communityId).map(a => [a.communityId!, a.name]))

type Hero = { id: string; zh: string }
type Combo = { hero_id: string; ids: string; category: string; tags: string }
type RecordNote = { names: string[]; warning: boolean; label: string }
const normalize = (s: string) => s.normalize('NFKC').replace(/\s+/gu,'').toLowerCase()

// Snapshot is optional. Never substitute a different release or use partial links.
function readCommunity() {
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite')
  const db = new DatabaseSync(dataFile('reference.sqlite3'), {readOnly:true})
  try {
    const source = db.prepare('SELECT * FROM source').get()
    if (source?.release_id !== snapshot.release || source.patch !== library.patch ||
        source.stats_date !== library.date || db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') {
      throw new Error('Different release')
    }
    const aliases = new Map<string, Hero[]>()
    const heroes = db.prepare('SELECT alias, id, zh FROM alias JOIN hero ON id=hero_id').all()
    for (const row of heroes) {
      const key = String(row.alias)
      const hits = aliases.get(key) ?? []
      hits.push({id:String(row.id), zh:String(row.zh)})
      aliases.set(key,hits)
    }
    const combos = new Map<string, RecordNote[]>()
    const records = db.prepare("SELECT hero_id, ids, category, tags FROM combo WHERE category IN ('editorial','warning') AND missing = '[]' ORDER BY id").all()
    for (const row of records as Combo[]) {
      const ids: string[] = JSON.parse(row.ids)
      if (!ids.length || ids.some(id => !mapped.has(id))) continue
      const tags: string[] = JSON.parse(row.tags)
      const warning = row.category === 'warning' || tags.includes('trap') || tags.includes('bug')
      const label = warning ? (tags.includes('bug') ? '疑似异常' : '搭配陷阱') :
        tags.includes('entertainment') ? '娱乐玩法' : tags.includes('blackTech') ? '特殊玩法' : '社区搭配'
      const group = combos.get(row.hero_id) ?? []
      group.push({ names:ids.map(id => mapped.get(id)!), warning, label })
      combos.set(row.hero_id,group)
    }
    // Separate unreviewed co-occurrences from labelled notes and warnings.
    const tentative=new Map<string,string[][]>()
    for(const row of db.prepare("SELECT hero_id, ids FROM combo WHERE category='unreviewed' AND missing='[]' ORDER BY id").all()){
      const ids:string[]=JSON.parse(String(row.ids))
      if(ids.length<2||ids.some(id=>!mapped.has(id)))continue
      const key=String(row.hero_id)
      const list=tentative.get(key)??[]
      list.push(ids.map(id=>mapped.get(id)!))
      tentative.set(key,list)
    }
    return { aliases, combos, tentative }
  } finally {
    db.close()
  }
}
const community = (() => {
  try { if(hasPack)return readCommunity() } catch { return undefined }
})()
export const communityAvailable = Boolean(community)
export function unreviewed(hero:string,picked:string[],choice:string){
  return community?.tentative.get(hero)?.filter(group=>group.includes(choice)&&
    group.every(name=>name===choice||picked.includes(name))).map(group=>group.join(' + ')).slice(0,2)
}

export function resolveChampion(input: string): Hero | undefined {
  const hits = community?.aliases.get(normalize(input))
  return hits?.length === 1 ? hits[0] : undefined
}

export function compareAugments(facts: Facts): Comparison[] | undefined {
  if (facts.cards.length !== 3 || facts.cards.some(n => !n || !byName.has(n))) return
  return communityHints(facts.champion, facts.picked, facts.cards as string[])
}
export function communityHints(champion:string,picked:readonly string[],cards:string[]):Comparison[]{
  const hero = resolveChampion(champion)
  const combos = hero ? community?.combos.get(hero.id) ?? [] : []
  return cards.map(card => {
    const name = card!
    const cautions: string[] = []
    const notes: string[] = []
    if (picked.includes(name)) cautions.push('本局已经选过这张强化')
    for (const combo of combos) {
      // Other offered cards cannot satisfy the conditions of a combination.
      if (!combo.names.includes(name) || !combo.names.every(n => n === name || picked.includes(n))) continue
      const line = combo.label + ' · ' + combo.names.join(' + ')
      if (combo.warning) cautions.push(line)
      else notes.push(line)
    }
    if (!byName.get(name)?.communityId) notes.push('未关联社区名称')
    else if (!hero) notes.push(community ? '未确认英雄，暂不匹配社区组合' : '社区库不可用')
    else if (!cautions.length && !notes.length) notes.push('暂无符合本局条件的社区记录')
    return { name, cautions, notes }
  })
}
