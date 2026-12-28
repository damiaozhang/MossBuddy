// 纯本地状态样例。所有确认均来自测试或人工输入，未接游戏及网络。
type Three = [string | null, string | null, string | null]
type Goal = "求稳" | "整活" | "未说明"
type Ticket = Readonly<{epoch: number; revision: number; callId: string}>
export class ReplayState {
  #epoch = 0
  #revision = 0
  #seen = new Set<string>()
  #pending = new Map<string, Ticket>()
  #champion = ""
  #picked: string[] = []
  #items: string[] = []
  #cards: Three = [null, null, null]
  #goal: Goal = "未说明"
  #flag = ""
  get snapshot() {
    return {epoch:this.#epoch,revision:this.#revision,champion:this.#champion,
      items:[...this.#items],picked:[...this.#picked],cards:[...this.#cards],
      goal:this.#goal,flag:this.#flag}
  }
  #update(){ this.#revision++; this.#pending.clear() }
  reset(hero = "") {
    this.#epoch++; this.#revision=0; this.#pending.clear(); this.#seen.clear()
    this.#champion=hero; this.#items=[]; this.#picked=[]; this.#flag=""
    this.#goal="未说明"; this.#cards=[null,null,null]
  }
  setCards(triple: Three){
    if (!Array.isArray(triple) || triple.length!==3 || !Array.from(triple).every(v=>v===null || (typeof v==='string' && v.trim().length>0))) throw new Error('three slots required')
    this.#cards=[...triple]; this.#update()
  }
  select(slot: 0 | 1 | 2) {
    const card=this.#cards[slot]
    if(!card) throw new Error('confirm the slot first')
    this.#picked.push(card); this.setCards([null,null,null])
  }
  setItems(confirmed: string[]){ this.#items=[...confirmed];this.#update() }
  setChampion(champion: string){ this.#champion=champion;this.#update() }
  undoSelection(){
    if (!this.#picked.length) return
    this.#picked.pop()
    this.#update()
  }
  setGoal(goal: Goal){ this.#goal=goal;this.#update() }
  setFlag(quote: string){ this.#flag=quote.slice(0,120);this.#update() }
  interrupt(){this.#update()}
  begin(callId: string): Ticket | null {
    if(!callId.trim() || this.#seen.has(callId)) return null
    const t=Object.freeze({epoch:this.#epoch,revision:this.#revision,callId})
    this.#seen.add(callId);this.#pending.set(callId,t);return t
  }
  current(t: Ticket){return t.epoch===this.#epoch && t.revision===this.#revision}
  consume(t: Ticket){
    if(!this.current(t)||this.#pending.get(t.callId)!==t) return false
    this.#pending.delete(t.callId);return true
  }
}
