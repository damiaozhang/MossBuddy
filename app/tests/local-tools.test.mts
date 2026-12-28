import {hasPack} from '../src/data/local.mjs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
const packTest=hasPack?test:test.skip
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {RecordingFiles} from '../src/main/recording.mjs'
import {match} from '../src/main/recognize.mjs'
import {library,byName,byId} from '../src/data/augments.mjs'
import {liveChoice,lookup,validBoard,boardMessage} from '../src/main/hex-tools.mjs'
import {explain,windowComparison,windowRequest} from '../src/data/hero101.mjs'
import {report} from '../src/main/report.mjs'
const names=['深红钴蓝闪光','屹立不倒','单曲红人','升级：耀光']
const ids=(hasPack?names.map(n=>byName.get(n)!.id):[]) as [number,number,number,number]
const board={hero:81,ids}
test('Call archive pairs clips with corrected text and respects the next call opting out',()=>{
  const dir=mkdtempSync('out/record-test-case-')
  try{
    const files=new RecordingFiles(dir)
    const results:boolean[]=[]
    const name=files.beginCall(true,(ok,done)=>{if(done)results.push(ok)})
    const turn={id:1,type:'caption',turn:'same',who:'me',text:'draft'} as const
    files.caption(turn)
    files.caption({...turn,text:'revised'})
    files.caption({...turn,who:'model',text:'response'})
    for(let i=0;i<2;i++){
      const id=files.start()
      assert.ok(id&&files.append(id,Buffer.from([26,69,223,163])))
      assert.ok(files.finish(id))
    }
    files.endCall()
    const note=readFileSync(dir+'/'+name+'.txt','utf8')
    assert.ok(!note.includes('draft')&&note.includes('revised')&&note.includes('response'))
    assert.deepEqual(results,[true])
    files.beginCall(false,()=>assert.fail('Should not write'))
    files.caption(turn)
    files.endCall()
    assert.deepEqual(readdirSync(dir).sort(),[name+'.webm',name+'-2.webm',name+'.txt'].sort())
  }finally{rmSync(dir,{recursive:true,force:true})}
})
packTest('All 173 local item builds resolve both in the offline page and the voice tool',()=>{
  assert.equal(Object.keys(library.builds.rows).length,173)
  for(const hero of library.roster){
    const r=lookup('{"topic":"build"}',{hero:hero.id,ids:[]})
    assert.ok(r.ok)
    const result=JSON.parse(r.output)
    assert.equal(result.英雄,hero.name)
    assert.ok(result.核心组合[0].装备.length===3&&result.鞋子[0].名称)
  }
  assert.match(lookup('{"hero":"Ezreal","topic":"build"}',{hero:0,ids:[]}).output,/魔宗.*三相之力.*朔极之矛.*明朗之靴/)
  assert.ok(!lookup('{"topic":"build"}',{hero:0,ids:[]}).ok)
  assert.ok(!lookup('{"topic":"unsupported"}',board).ok)
})
packTest('Four distinct titles include a valid fourth winner in the prompt, voice request, and saved report',()=>{
  assert.ok(validBoard(81,ids))
  assert.ok(!validBoard(81,[...ids,ids[0]]))
  assert.ok(!validBoard(81,[ids[0],ids[1],ids[1],ids[2]]))
  assert.equal(liveChoice(board)?.slot,3)
  assert.equal(explain(board,byId)?.slot,3)
  assert.match(windowComparison(board,byId)!.text,/第四张/)
  assert.match(windowRequest(board,byId)!.text,/耀光/)
  assert.match(lookup(JSON.stringify({names}),board).output,/第四张/)
  assert.match(boardMessage(board),/第四张升级：耀光/)
  const text=report([{at:1,ids}],[{mine:3,hero:81,star:false,via:'direct'}],true)
  assert.match(text!,/第四张 · 我的选择 · 建议/)
})
packTest('Four-column OCR leaves a gap for obscured cards and rejects duplicates',()=>{
  const read=(a:string[])=>match(a.map((s,i)=>[0,s,85+316*i,5,90,26]),1202,4).quartet
  assert.deepEqual(read(names),ids)
  assert.deepEqual(read([names[0],'',names[2],names[3]]),[ids[0],null,ids[2],ids[3]])
  assert.deepEqual(read([names[0],names[1],names[1],names[3]]),[null,null,null,null])
})
test('Manual recording rejects stale IDs, empty output and bad headers. Text export is separate.',()=>{
  const dir=mkdtempSync('out/record-test-case-')
  try{
    const files=new RecordingFiles(dir)
    const id=files.start()
    assert.ok(id)
    assert.equal(files.start(),'')
    assert.ok(!files.append('another',Buffer.from('abc')))
    assert.ok(!files.finish('another'))
    assert.ok(!files.append(id,Buffer.from('not-media')))
    assert.ok(!files.finish(id))
    assert.equal(readdirSync(dir).length,0)
    const next=files.start()
    assert.ok(!files.append(id,Buffer.from('late')))
    assert.ok(files.append(next,Buffer.from([26,69,223,163])))
    assert.ok(files.finish(next))
    assert.equal(readFileSync(files.latest).length,4)
    assert.ok(files.notes('本次测试文字'))
    assert.match(readFileSync(files.latest,'utf8'),/本次测试文字/)
  }finally{rmSync(dir,{recursive:true,force:true})}
})
