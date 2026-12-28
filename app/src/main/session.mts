import { ReplayState } from '../../../core/game-state.mjs'
import type { Action, Slot, Tier, View } from '../shared.js'
import { byId, byName, communityAvailable, compareAugments, library, resolveChampion } from '../data/augments.mjs'

const deck = ['月光', '青松', '日落', '星河', '海浪', '琥珀']
const slots = [0, 1, 2] as const
const tiers: Tier[] = ['gold','prismatic','silver']
const pools = Object.fromEntries(tiers.map(tier => [
  tier, library.all.filter(a => a.tier === tier).map(a => a.name)
])) as Record<Tier,string[]>
type Schedule = (callback: () => void, ms: number) => void

export function validAction(input: unknown): input is Action {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const a = input as Record<string, unknown>
  const count = Object.keys(a).length
  if (!Object.hasOwn(a, 'type')) return false
  switch (a.type) {
    case 'review': {
      if(count!==4||!Array.isArray(a.ids)||a.ids.length!==3||
        ![0,1,2].every(i=>a.ids instanceof Array && (a.ids[i]===null||byId.has(a.ids[i]))))return false
      const names=a.ids.filter(n=>n!==null)
      return !!names.length && new Set(names).size===names.length &&
        Number.isSafeInteger(a.epoch) && Number.isSafeInteger(a.revision)
    }
    case 'read': case 'deal': case 'reset': case 'disconnect': case 'connect':
    case 'interrupt': case 'query': case 'undo': return count === 1
    case 'place': case 'select': case 'reroll':
      if (!Object.hasOwn(a, 'slot') || !slots.some(i => i === a.slot)) return false
      if (a.type === 'reroll') return count === 2
      if (a.type === 'place' && (!Object.hasOwn(a,'id') || typeof a.id !== 'number' || !byId.has(a.id))) return false
      return count === (a.type === 'place' ? 5 : 4) && ['epoch','revision'].every(key =>
        Object.hasOwn(a, key) && Number.isSafeInteger(a[key]) && Number(a[key]) >= 0)
    case 'goal': case 'item': case 'flag': case 'hero':
      if (count !== 2 || !Object.hasOwn(a, 'value') || typeof a.value !== 'string') return false
      if (a.type === 'goal') return ['未说明', '整活', '求稳'].includes(a.value)
      if (a.type === 'hero') return a.value.length <= 64 && /^[\p{L}\p{N}\p{Zs}·.'’\-]*$/u.test(a.value)
      return a.value.length <= (a.type === 'item' ? 60 : 120) && !/[\x00-\x1f]/.test(a.value)
    default: return false
  }
}

export class Practice {
  private state = new ReplayState()
  private connected = true
  private exampleHero = true
  private changing = new Map<Slot, string>()
  private serial = 0
  private cursor = 0
  private offsets: Record<Tier, number> = { gold:0, silver:0, prismatic:0 }
  private round = 0
  private comparison: View['comparison']
  private pending = false
  private discarded = 0
  private status = '点击刷新换牌，或选中一张再确认。'

  constructor(private emit: (view: View) => void, private schedule: Schedule = setTimeout,
              private sample = false) {
    this.state.reset('格温')
    if (!sample) this.status = '点击图鉴可指定候选，刷新只更换当前一张。'
    this.deal()
  }

  get view(): View {
    return {
      comparison:this.comparison, communityAvailable,
      facts: this.state.snapshot, connected: this.connected, refreshing: [...this.changing.keys()],
      pending: this.pending, discarded: this.discarded, status: this.status
    }
  }

  private draw(exclude: (string | null)[], tier?: Tier) {
    const pool = tier ? pools[tier] : deck
    const picked = this.state.snapshot.picked
    // Prefer unseen cards, but a very long practice must never exhaust a tier.
    for (let i = 0; i < pool.length; i++) {
      const index = tier ? this.offsets[tier]++ : this.cursor++
      const next = pool[index % pool.length]!
      if (!exclude.includes(next) && (this.sample || !picked.includes(next))) return next
    }
    return pool.find(n => !exclude.includes(n))!
  }

  private deal() {
    this.changing = new Map()
    if (!this.sample && this.round === 0 && !this.state.snapshot.picked.length) {
      this.round++
      this.state.setCards(['虚幻武器','钢化你心','神射法师'])
      return
    }
    const tier = this.sample ? undefined : tiers[this.round++ % tiers.length]
    const left = this.draw([], tier)
    const middle = this.draw([left], tier)
    this.state.setCards([left, middle, this.draw([left,middle],tier)])
  }

  private publish(status: string, comparison?: View['comparison']) {
    this.comparison = comparison
    this.pending = false
    this.status = status
    this.emit(this.view)
  }

  private reroll(slot: Slot) {
    const cards = this.state.snapshot.cards
    if (!cards[slot] || this.changing.has(slot)) return
    const replacement = this.draw([...cards, ...this.changing.values()], byName.get(cards[slot])?.tier)
    const batch = this.changing
    batch.set(slot, replacement)
    cards[slot] = null
    this.state.setCards([cards[0], cards[1], cards[2]])
    this.publish('正在换牌，空白位置暂时不能选。')
    this.schedule(() => {
      if (batch !== this.changing || batch.get(slot) !== replacement) return
      batch.delete(slot)
      const next = this.state.snapshot.cards
      next[slot] = replacement
      this.state.setCards([next[0], next[1], next[2]])
      this.publish(['左侧', '中间', '右侧'][slot] + '已换成「' + replacement + '」。')
    }, 550)
  }

  private query() {
    if (this.pending || this.changing.size) return
    const facts = this.state.snapshot
    if (!this.sample && facts.cards.some(n => !n)) {
      return this.publish('请先补齐左、中、右三张候选。')
    }
    const id = 'Q' + ++this.serial
    const ticket = this.state.begin(id)!
    const { goal, cards } = facts
    this.comparison = undefined
    this.pending = true
    this.status = this.sample ? id + ' 查询中，试试换牌或改口。' : '正在本机核对海克斯…'
    this.emit(this.view)
    // Deliberately allow the first reply to arrive after the second.
    this.schedule(() => {
      if (!this.connected || ticket.epoch !== this.state.snapshot.epoch) return
      if (!this.state.consume(ticket)) {
        this.discarded++
        this.emit(this.view)
        return
      }
      if (this.sample) return this.publish(id + ' · ' + (cards.some(Boolean) ? cards.join(' / ') : '暂无候选') + ' · 目标' + goal)
      const result = compareAugments(facts)
      this.publish(result ? '已核对三张强化，按左、中、右展示。' : '候选未识别，请重新确认。', result)
    }, this.sample ? (this.serial % 2 ? 4500 : 650) : 120)
  }

  dispatch(a: Action) {
    if (a.type === 'read') return this.emit({...this.view, library:this.sample ? undefined : library})
    if (a.type === 'reset' || a.type === 'disconnect') {
      this.exampleHero=false
      this.changing = new Map()
      this.state.reset()
      this.serial = this.discarded = this.cursor = this.round = 0
      this.offsets = { gold:0, silver:0, prismatic:0 }
      this.connected = a.type === 'reset' && this.connected
      return this.publish(this.connected ? '新一局已清空，点击「发题」开始。' : '已断开，本局记录已清空。')
    }
    if (a.type === 'connect') {
      if (this.connected) return
      this.connected = true
      this.exampleHero=true
      this.state.reset('格温')
      this.deal()
      return this.publish('已重新开始本机模拟。')
    }
    if (!this.connected) return
    switch (a.type) {
      case 'review': {
        const facts=this.state.snapshot
        if (this.sample||a.epoch!==facts.epoch||a.revision!==facts.revision) return this.emit(this.view)
        this.changing=new Map()
        const cards=a.ids.map(id=>id===null?null:byId.get(id)?.name??null)
        if(this.exampleHero){
          this.state.setChampion('')
          this.exampleHero=false
        }
        this.state.setCards([cards[0],cards[1],cards[2]])
        return this.publish('已导入识别结果，空位可用图鉴补齐。')
      }
      case 'deal':
        this.deal()
        return this.publish('新题已发，已选强化保留。')
      case 'reroll': return this.reroll(a.slot)
      case 'place': {
        const {epoch, revision, cards} = this.state.snapshot
        const entry = byId.get(a.id)
        if (this.sample || !entry || this.changing.size || epoch !== a.epoch ||
            revision !== a.revision || cards.includes(entry.name)) return this.emit(this.view)
        cards[a.slot] = entry.name
        this.state.setCards([cards[0], cards[1], cards[2]])
        return this.publish('已更新候选「' + entry.name + '」，尚未确认选择。')
      }
      case 'hero': {
        const hero = resolveChampion(a.value)
        if (a.value.trim() && !hero) {
          return this.emit({...this.view, status:'未能唯一匹配，请输入完整英雄称号或英文 ID。'})
        }
        this.exampleHero=false
        this.state.setChampion(hero?.zh ?? '')
        return this.publish(hero ? '已确认英雄 · ' + hero.id : '已清除英雄。')
      }
      case 'select': {
        const facts = this.state.snapshot
        if (!facts.cards[a.slot] || a.epoch !== facts.epoch || a.revision !== facts.revision) {
          return this.emit(this.view)
        }
        this.changing = new Map()
        this.state.select(a.slot)
        return this.publish('已确认强化，点击「发题」继续。')
      }
      case 'undo':
        if (!this.state.snapshot.picked.length) return
        this.state.undoSelection()
        return this.publish('已撤销上一次选择，其他记录保持不变。')
      case 'goal':
        this.state.setGoal(a.value)
        return this.publish('目标已更新，装备和强化保留。')
      case 'item':
        this.state.setItems(a.value.split(/[,，、]/).map(s => s.trim()).filter(Boolean))
        return this.publish('已更新本局装备。')
      case 'flag':
        this.state.setFlag(a.value.trim())
        return this.publish(a.value.trim() ? '已记下本局约定。' : '已忘掉本局约定。')
      case 'interrupt':
        this.state.interrupt()
        return this.publish('已停止查询。')
      case 'query': return this.query()
    }
  }
}
