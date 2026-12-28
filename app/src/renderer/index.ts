import type { Action, Bridge, Slot, View } from '../shared.js'
import { Book, icon, stats101, tiers } from './library.js'
import './diagnostics.js'
import './recorder.js'
import {mountBuilds} from './builds.js'
import './live.js'
import { mountScanner } from './scanner.js'

declare global { interface Window { practice: Bridge } }

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const button = (id: string) => get<HTMLButtonElement>(id)
const positions = ['左', '中', '右']
const art: Record<string, string> = {
  月光: '<path fill="#7166e7" d="M53 10A30 30 0 1 0 73 52 27 27 0 0 1 53 10"/><path fill="#9c91ff" d="M53 10A30 30 0 0 0 18 56Q14 23 53 10"/><path fill="#fff" d="m57 18 4 9 9 4-9 3-4 10-3-10-10-3 10-4zM32 38l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>',
  青松: '<circle cx="52" cy="24" r="14" fill="#ffce78"/><path d="M40 53v15" stroke="#27665c" stroke-width="7" stroke-linecap="round"/><path fill="#168a76" d="M40 8 21 34h8L15 49h9L10 62h60L56 49h9L51 34h8Z"/><path fill="#3cbea0" d="M40 8 21 34h8L15 49h9L10 62h30Z"/><path d="m40 8 12 17-8-2-4 5-4-5-8 2Z" fill="white"/>',
  日落: '<circle cx="40" cy="38" r="26" fill="#ff9045"/><path fill="#ffbe59" d="M14 38a26 26 0 0 1 52 0Z"/><path d="M9 46h62M12 53h56M20 60h40M30 67h20" stroke="#ef7544" stroke-width="5" stroke-linecap="round"/><path d="M6 42h68M11 50h58M16 57h48" stroke="#fff4df" stroke-width="3"/>',
  星河: '<circle cx="40" cy="40" r="24" fill="#7970e5"/><ellipse cx="40" cy="40" rx="38" ry="10" transform="rotate(-31 40 40)" fill="none" stroke="#a095ff" stroke-width="5"/><path fill="white" d="m35 18 3 10 10 3-10 3-3 10-3-10-10-3 10-3Z"/><circle cx="63" cy="58" r="5" fill="#fbb952"/>',
  海浪: '<circle cx="39" cy="40" r="30" fill="#84e1da"/><path fill="#279eac" d="M7 49C31 50 30 3 64 25 35 25 48 62 73 43Q46 92 7 49"/><path fill="#edffff" d="M7 46C30 46 28 0 64 25 32 14 41 64 7 46"/><circle cx="57" cy="35" r="4" fill="white"/>',
  琥珀: '<path fill="#f49734" d="M14 32 27 13h26l13 19-26 38Z"/><path fill="#ffca5c" d="M14 32 27 13h26l13 19Z"/><path fill="#ffeda0" d="m40 13 13 19H27Z"/><path fill="#ed7127" d="M53 32h13L40 70Z"/><path fill="#ffba46" d="M27 32h26L40 70Z"/>'
}

let view: View
let book: Book | undefined
let chosen: Slot | undefined
function send(action: Action) {
  window.practice.send(action).catch(() => { get('status').textContent = '操作未完成，请重试。' })
}

const controls = ([0, 1, 2] as const).map(slot => {
  const cell = document.createElement('div')
  cell.className = 'slot'
  cell.innerHTML = '<button class="card"><span class="side"></span><svg class="art" viewBox="0 0 80 80" aria-hidden="true"></svg><span class="name"></span></button><button class="reroll"><svg><use href="#refresh"/></svg></button>'
  const card = cell.querySelector<HTMLButtonElement>('.card')!
  const reroll = cell.querySelector<HTMLButtonElement>('.reroll')!
  cell.querySelector('.side')!.textContent = positions[slot]!
  reroll.title = '刷新' + ['左侧', '中间', '右侧'][slot] + '题卡 (' + (slot + 1) + ')'
  reroll.setAttribute('aria-label', reroll.title)
  reroll.onclick = () => send({ type: 'reroll', slot })
  card.onclick = () => {
    chosen = chosen === slot ? undefined : slot
    renderChoice()
  }
  get('slots').append(cell)
  return { card, reroll, slot, image: cell.querySelector('.art')!, name: cell.querySelector('.name')! }
})

function renderChoice() {
  for (const {card, slot} of controls) card.setAttribute('aria-pressed', String(slot === chosen))
  const entry = chosen !== undefined && book?.lookup(view.facts.cards[chosen])
  get('detail').hidden = !entry
  get('detail').textContent = entry ? entry.effect : ''
  get('detail101').hidden=!entry
  get('detail101').replaceChildren(...(entry&&book?[stats101(entry,book.data.qq)]:[]))
  const confirm = button('confirm')
  confirm.disabled = !view.connected
  if (!view.connected) confirm.textContent = '已断开'
  else if (!view.facts.cards.some(Boolean) && !view.refreshing.length) confirm.textContent = '发题'
  else if (chosen !== undefined) confirm.textContent = '确认选择 · ' + view.facts.cards[chosen]
  else {
    confirm.textContent = book ? '点选海克斯查看效果' : '请选择一张题卡'
    confirm.disabled = true
  }
}

const goals = [...document.querySelectorAll<HTMLButtonElement>('#goals button')]
function render(next: View) {
  if (!view && !next.library) button('practiceTab').setAttribute('aria-pressed','true')
  if (next.library && !book) {
    book = new Book(next.library, () => view, send)
    get('questionTitle').textContent = '海克斯三选一'
    get('queryTitle').textContent = '本地资料'
    document.body.classList.add('kiwi')
    mountScanner(next.library,()=>view)
    mountBuilds(next.library)
    button('scanTab').hidden=false
    button('scanTab').click()
  }
  const f = next.facts
  if (chosen !== undefined && (f.epoch !== view.facts.epoch || f.cards[chosen] !== view.facts.cards[chosen])) chosen = undefined
  view = next
  get('mode').textContent = next.connected ? '本机模拟' : '模拟已断开'
  get('mode').classList.toggle('off', !next.connected)
  button('connection').textContent = next.connected ? '断开' : '重新演练'
  for (const {card, slot, reroll, image, name} of controls) {
    const value = f.cards[slot]
    card.disabled = reroll.disabled = !value
    name.textContent = value ?? (next.refreshing.includes(slot) ? '换牌中' : '—')
    if (card.dataset.name !== (value ?? '')) {
      card.dataset.name = value ?? ''
      const aug = book?.lookup(value)
      card.dataset.tier = aug?.tier ?? ''
      card.classList.toggle('long', (value?.length ?? 0) > 5)
      image.innerHTML = aug ? icon(aug) : value ? art[value] ?? '' : ''
      card.title = aug ? tiers[aug.tier] + ' · ' + aug.effect : ''
      let badge = card.querySelector('.badge')
      if (aug && !badge) {
        badge = document.createElement('span')
        badge.className = 'badge'
        image.after(badge)
      }
      if (badge) badge.textContent = aug ? tiers[aug.tier] : ''
    }
  }
  renderChoice()
  for (const b of goals) {
    b.setAttribute('aria-pressed', String(b.textContent === f.goal))
    b.disabled = !next.connected
  }
  for (const id of ['reset', 'deal', 'item', 'flag']) button(id).disabled = !next.connected
  button('query').disabled = !next.connected || next.refreshing.length > 0
  button('browse').disabled = next.refreshing.length > 0
  button('query').textContent = next.pending ? '停止查询' : book ? '对比三张' : '发起查询'
  button('hero').disabled = !next.connected || !next.communityAvailable || !book
  get('hero').textContent = f.champion || (book && next.connected ? '选择英雄' : '')
  get('picked').textContent = f.picked.join('、')
  button('undo').hidden = f.picked.length === 0
  get('items').textContent = f.items.join('、')
  get('quote').textContent = f.flag
  get('status').textContent = next.status
  get('dropped').textContent = book ? 'KIWI · ' + book.data.version : '已丢弃 ' + next.discarded
  book?.update(next)
}

button('connection').onclick = () => send({type: view.connected ? 'disconnect' : 'connect'})
button('reset').onclick = () => send({type: 'reset'})
button('undo').onclick = () => send({type:'undo'})
button('deal').onclick = () => { chosen = undefined; send({type: 'deal'}) }
button('query').onclick = () => send({type: view.pending ? 'interrupt' : 'query'})
button('confirm').onclick = () => {
  if (chosen !== undefined) send({type: 'select', slot: chosen, epoch: view.facts.epoch, revision: view.facts.revision})
  else if (!view.facts.cards.some(Boolean)) send({type: 'deal'})
}
goals.forEach(b => b.onclick = () => send({type: 'goal', value: b.textContent as View['facts']['goal']}))

const dialog = get<HTMLDialogElement>('editor')
const entry = get<HTMLInputElement>('entry')
function edit(type: 'item' | 'flag' | 'hero') {
  const item = type === 'item'
  get('label').textContent = item ? '已购买装备' : '本局约定'
  entry.maxLength = item ? 60 : 120
  entry.value = item ? view.facts.items.join('、') : view.facts.flag
  entry.placeholder = item ? '多件装备用逗号分开' : '写下这局要记住的话'
  if (type === 'hero') {
    get('label').textContent = '本局英雄'
    entry.maxLength = 64
    entry.value = view.facts.champion
    entry.placeholder = '英雄称号、英文 ID 或外号，如剪刀妹'
  }
  dialog.returnValue = 'cancel'
  dialog.onclose = () => {
    if (dialog.returnValue !== 'cancel') send({type, value: dialog.returnValue === 'clear' ? '' : entry.value})
    entry.value = ''
  }
  dialog.showModal()
  entry.select()
}
button('item').onclick = () => edit('item')
button('hero').onclick = () => edit('hero')
button('flag').onclick = () => edit('flag')
for (const control of dialog.querySelectorAll<HTMLButtonElement>('button[type=button]')) {
  control.onclick = () => dialog.close(control.value)
}
window.addEventListener('keydown', e => {
  if (get('practicePage').hidden) return
  if (e.ctrlKey && e.key.toLowerCase() === 'k' && book && !document.querySelector('dialog[open]')) {
    e.preventDefault()
    button('browse').click()
  }
  if (!document.querySelector('dialog[open]') && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && /^[123]$/.test(e.key)) {
    controls[Number(e.key) - 1]!.reroll.click()
  }
})
window.practice.subscribe(render)
send({ type: 'read' })
