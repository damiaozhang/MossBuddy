import { BrowserWindow, type Session } from 'electron'
import assert from 'node:assert/strict'

// These checks exercise the original local pages. No devices or real permissions.
export async function checkPages(local: Session) {
  const probe = new BrowserWindow({
    show: false,
    webPreferences: { session: local, sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  const js = (source: string) => probe.webContents.executeJavaScript(source)
  try {
    await probe.loadURL(new URL('../../../../tools/device.html', import.meta.url).href)
    await js(`
      window.calls = []
      window.AudioContext = class { resume(){} close(){} }
      Object.defineProperty(navigator, 'mediaDevices', {value: {
        async getUserMedia(){ calls.push('mic'); throw new DOMException('', 'NotAllowedError') },
        async getDisplayMedia(){ calls.push('share'); throw new DOMException('', 'AbortError') }
      }})
    `)
    for (const [control, error] of [['mic', 'NotAllowedError'], ['share', 'AbortError']]) {
      const result = await js(`(async () => {
        const button = document.getElementById('${control}')
        await button.onclick()
        return !button.disabled && document.querySelector('#err').textContent.includes('${error}')
      })()`)
      assert.ok(result)
    }
    await js('document.querySelector("#stop").click()')
    assert.equal(await js('calls.join(",")'), 'mic,share')
    assert.ok(await js('document.querySelector("video").srcObject === null && document.querySelector("#meter").value === 0'))
    await probe.loadURL(new URL('../../../../tools/cards.html', import.meta.url).href)
    const words = 'Array.from(document.querySelectorAll("main strong"), n => n.textContent)'
    const initial = await js(words)
    await js('for (const key of ["1", "2"]) window.dispatchEvent(new KeyboardEvent("keydown", {key}))')
    const next = await js(words)
    assert.equal(next.length, 3)
    assert.notEqual(next[0], initial[0])
    assert.notEqual(next[1], initial[1])
    assert.equal(next[2], initial[2])
    console.log('D0 MOCK PASS: permission denial, cancel, stop, separate card page')
  } finally {
    probe.destroy()
  }
}
