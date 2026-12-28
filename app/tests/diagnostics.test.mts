import {hasPack} from '../src/data/local.mjs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
const packTest=hasPack?test:test.skip
import {mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {RunLog} from '../src/main/diagnostics.mjs'
import {library} from '../src/data/augments.mjs'

function withDir(fn:(dir:string)=>void){
  mkdirSync('out',{recursive:true})
  const dir=mkdtempSync('out/diagnostic-test-')
  try{fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}
}

packTest('Diagnostic events accept only the schema, use official names, omit raw messages, secrets and audio',()=>withDir(dir=>{
  const log=new RunLog(dir)
  const hero=library.roster[0],cards=library.all.slice(0,3)
  log.mark()
  log.renderer('识别结果',[hero.id,...cards.map(c=>c.id),1,137,2])
  log.renderer('识别结果',[999999,...cards.map(c=>c.id),1,137,2])
  log.renderer('手选英雄',['private'])
  log.renderer('麦克风恢复',['private'])
  log.renderer('__proto__',[])
  log.renderer('private',[])
  log.renderer('位置入队',[NaN])
  log.renderer('请求讲解',[{}])
  log.renderer('画面全黑',[])
  log.voice({type:'state',id:1,phase:'connecting',message:'private',started:0})
  log.voice({type:'caption',id:1,who:'me',text:'private',turn:'private'})
  for(let i=0;i<8;i++)log.voice({type:'audio',id:1,run:1,chunk:i,pcm:Buffer.from('private')})
  log.voice({type:'state',id:1,phase:'idle',message:'private 403 private',started:0})
  log.mark()
  const raw=readFileSync(log.path,'utf8')
  assert.doesNotMatch(raw,/private|__proto__|999999|NaN|112,114,105/)
  const rows=raw.trim().split('\n').map(line=>JSON.parse(line))
  assert.deepEqual(rows.map(row=>row.事件),['手动标记','识别结果','画面全黑','语音状态','收到首段音频','语音状态','手动标记'])
  assert.equal(rows[1].英雄,hero.name)
  assert.deepEqual([rows[1].左,rows[1].中,rows[1].右],cards.map(c=>c.name))
  assert.equal(rows[1].位置,'中')
  assert.equal(rows[5].结果,'403')
  assert.equal(rows[6].编号,2)
  assert.ok(rows.every(r=>typeof r.启动后毫秒==='number'&&r.时间.length===23))
}))
test('Log rotation keeps the latest 20 runs and leaves unrelated files alone',()=>withDir(dir=>{
  const prefix='MossBuddy-'+new Date(0).toISOString().slice(0,10).replaceAll('-','')+'-1502000'
  for(let n=10;n<=30;n++)writeFileSync(join(dir,prefix+n+'-a0bcdef1.log'),'')
  writeFileSync(join(dir,'MossBuddy-note.log'),'preserve')
  const log=new RunLog(dir)
  assert.ok(log.ok)
  const files=readdirSync(dir)
  assert.equal(files.length,21)
  assert.ok(files.includes('MossBuddy-note.log')&&files.includes(log.name))
  assert.ok(!files.some(name=>name.startsWith(prefix+'10')))
}))
test('File errors leave the desktop usable',()=>withDir(dir=>{
  const blocker=join(dir,'file')
  writeFileSync(blocker,'keep')
  const log=new RunLog(blocker)
  log.mark()
  log.renderer('开启讲解',[])
  assert.equal(log.ok,false)
  assert.equal(readFileSync(blocker,'utf8'),'keep')
}))
