import type { BrowserWindow } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { checkPages } from './device.mjs'

export async function run(win: BrowserWindow) {
  const wc = win.webContents
  const js = (code: string) => wc.executeJavaScript(code)
  const check = async (expression: string) => {
    for (let i = 0; i < 60; i++) {
      if (await js(expression)) return
      await delay(50)
    }
    assert.fail('Timed out: ' + expression)
  }
  const click = (selector: string) => js('document.querySelector(' + JSON.stringify(selector) + ').click()')
  const text = (selector: string) => 'document.querySelector(' + JSON.stringify(selector) + ').textContent'
  const cards = 'Array.from(document.querySelectorAll(".name"), el => el.textContent).join(",")'
  await check(cards + ' === "月光,青松,日落"')
  assert.equal(await js('typeof require'), 'undefined')
  assert.equal(await js('typeof process'), 'undefined')
  await checkPages(wc.session)
  const demo = process.argv.includes('--demo')
  if (demo) {
    mkdirSync('out/demo', {recursive: true})
    wc.invalidate()
    await delay(500)
  }
  const start = performance.now()
  let frame = 0
  async function until(seconds: number) {
    if (!demo) return
    while (frame < seconds * 5) {
      await delay(Math.max(0, start + frame * 200 - performance.now()))
      const image = await wc.capturePage()
      assert.ok(!image.isEmpty())
      writeFileSync('out/demo/' + String(frame++).padStart(3, '0') + '.png', image.toPNG())
    }
  }
  await until(2)
  await click('#query')
  await check(text('#query') + ' === "停止查询"')
  await until(3)
  await click('.reroll')
  await check(cards + ' === "换牌中,青松,日落"')
  await until(4)
  await check(cards + ' === "星河,青松,日落"')
  await click('.slot:nth-child(2) .reroll')
  await until(5)
  await check(cards + ' === "星河,海浪,日落"')
  await click('#query')
  await until(8)
  await check(text('#status') + '.startsWith("Q2 · 星河 / 海浪 / 日落")')
  if (demo) await check(text('#dropped') + ' === "已丢弃 1"')
  await click('.slot:nth-child(3) .card')
  await until(10)
  await click('#confirm')
  await check(text('#picked') + ' === "日落"')
  await until(12)
  await click('#deal')
  await check(cards + ' === "琥珀,月光,青松"')
  await until(13)
  for (const [id, value, output, time] of [
    ['item', '纳什', 'items', 15], ['flag', '赢一把就睡', 'quote', 18]
  ] as const) {
    await click('#' + id)
    await js('document.querySelector("#entry").value = ' + JSON.stringify(value))
    await until(time)
    await click('button[value=save]')
    await check(text('#' + output) + ' === ' + JSON.stringify(value))
    await until(time + 1)
  }
  await click('#goals button:last-child')
  await until(21)
  await click('#goals button:nth-child(2)')
  await check('document.querySelector("#goals button:nth-child(2)").ariaPressed === "true"')
  await check(text('#items') + ' === "纳什" && ' + text('#picked') + ' === "日落"')
  await until(23)
  await click('#query')
  await until(24)
  await click('#reset')
  await check(cards + ' === "—,—,—"')
  await check('["#picked","#hero","#items","#quote"].every(s => !document.querySelector(s).textContent)')
  await until(27)
  await click('#connection')
  await check(text('#mode') + ' === "模拟已断开"')
  await until(30)
  await click('#connection')
  await check(cards + ' === "月光,青松,日落"')
  console.log('DESKTOP PASS', frame, 'demo frames')
}
