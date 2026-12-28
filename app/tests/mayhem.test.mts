import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {hasPack} from '../src/data/local.mjs'
import {publicCards,publicLibrary,boardFacts,publicFacts,referenceResult,spokenHero} from '../src/data/mayhem.mjs'
import {Companion} from '../src/main/companion.mjs'
import {match} from '../src/main/recognize.mjs'
import {validCommand} from '../src/main/protocol.mjs'
import {SettingsFile} from '../src/main/settings.mjs'
import {callStyle,defaults} from '../src/settings.js'

const ids=(...names:string[])=>names.map(name=>publicCards.find(x=>x.name===name)!.id)
const three=ids('珠光护手','虚幻武器','台风')
const four=ids('循环往复','利刃华尔兹','大法师','巨人杀手')
function fixture(replay=false){
  const packets:Record<string,unknown>[]=[]
  const call=new Companion(1,{send(value){if(!(value instanceof Uint8Array))packets.push(value)},show(){},dispose(){}},'ask',()=>{},'')
  const config=call.styled({...callStyle(defaults),review:false,publicReplay:replay})
  assert.deepEqual(config.tools.map(x=>x.name),['lookup_mayhem'])
  call.configured({tools:['lookup_mayhem']})
  call.ready({stream:{codec:'vp8',fps:6,max_long_side:960,bitrate_kbps:1000,keyframe_interval_ms:2000}})
  call.frame({type:'frame',id:1,key:true,ms:1,bytes:new Uint8Array([42])},false)
  return {packets,call}
}

test('Public catalog contains only reviewed historical facts and distinguishes caution tags',()=>{
  assert.equal(publicLibrary.length,234+173+201)
  assert.equal(new Set(publicCards.map(x=>x.name)).size,234)
  assert.match(publicFacts('珠光护手')!.资料[0].资料,/棱彩.*选取率/)
  assert.match(publicFacts('三相之力')!.资料[0].资料,/金币/)
  assert.match(publicFacts('诺手')!.资料[0].资料,/避坑提醒.*利刃华尔兹/)
  assert.equal(publicFacts('EZ')!.资料[0].名称,'探险家')
  assert.equal(publicFacts('阿卡丽')!.资料[0].名称,'离群之刺')
  assert.equal(publicFacts('让二追三')!.术语[0].词条,'让二追三')
  assert.doesNotMatch(JSON.stringify(publicLibrary),/胜率|winRate/)
  assert.equal(boardFacts([three[0],three[0],three[2]]),undefined)
  assert.equal(boardFacts([three[0],three[1],-1]),undefined)
  assert.equal(boardFacts(three,'Ezreal')?.相关示例.some(x=>x.includes('虚幻武器')),true)
  assert.equal(spokenHero('我玩的是诺手。'),'Darius')
  assert.equal(spokenHero('对面玩的是诺手。'),undefined)
})
test('Normal call retrieves facts by speech and synchronous lookup, without selecting a card',async t=>{
  const {call,packets}=fixture()
  t.after(()=>call.close(false))
  call.receive('input.transcript.done',{turn:1,text:'珠光护手的选取率呢？'})
  assert.match(JSON.stringify(packets),/珠光护手.*选取率/)
  const request={name:'lookup_mayhem',call_id:'test',arguments:JSON.stringify({query:'诺手'})}
  call.receive('response.function_call_arguments.done',request)
  call.receive('response.done',{output:[{type:'function_call',...request}]})
  await Promise.resolve()
  assert.equal(packets.filter(x=>x.action==='conversation.item.create').length,1)
  assert.match(JSON.stringify(packets.at(-1)),/诺克萨斯之手/)
  call.receive('conversation.item.created',{item:{type:'function_call_output',call_id:'test'}})
  assert.equal(packets.at(-1)?.action,'response.create')
  const n=packets.length
  call.observeOffer(0,three,100)
  call.fast(three,true)
  assert.equal(packets.length,n)
  for(const bad of ['{','{}','{"query":"珠光护手","path":"secret"}',JSON.stringify({query:'x'.repeat(101)})])
    assert.equal(referenceResult(bad).ok,false)
})
test('Public replay uses complete new panels, ignores duplicates and drops stale sources',t=>{
  const {call,packets}=fixture(true)
  t.after(()=>call.close(false))
  call.receive('input.transcript.done',{turn:1,text:'我玩的是诺手。'})
  call.observeOffer(0,three,50)
  assert.match(JSON.stringify(packets),/诺克萨斯之手.*台风/)
  const replies=()=>packets.filter(p=>p.action==='response.create').length
  assert.equal(replies(),1)
  call.observeOffer(0,three,80)
  assert.equal(replies(),1)
  call.observeOffer(0,four,120)
  assert.equal(replies(),2)
  const latest=packets.filter(x=>x.action==='session.thinking.append').at(-1)
  assert.match(JSON.stringify(latest),/循环往复.*利刃华尔兹.*大法师.*巨人杀手.*避坑提醒/)
  assert.doesNotMatch(JSON.stringify(latest),/台风/)
  call.unshare()
  call.fast(four,true)
  assert.equal(replies(),2)
})
test('Public OCR recognizes three or four titles and cannot address private board functions',()=>{
  if(hasPack){
    assert.equal(validCommand({type:'offer',id:1,hero:0,ids:three,ms:0}),false)
    return
  }
  for(const expected of [three,four]){
    const result=match(expected.map((id,i)=>[i,publicCards[id-100000].name,100+i*300,20,100,36]),expected.length*300,expected.length===4?4:undefined)
    assert.deepEqual(result.quartet??result.ids,expected)
    assert.ok(validCommand({type:'offer',id:1,hero:0,ids:expected,ms:15}))
    assert.ok(validCommand({type:'fast',id:1,ids:expected,manual:true,ticket:0}))
    assert.equal(validCommand({type:'board',id:1,hero:0,ids:expected,quick:true}),false)
  }
})
test('Public replay waits until the user finishes speaking and only announces the latest panel',t=>{
  const {call,packets}=fixture(true)
  t.after(()=>call.close(false))
  call.receive('input.speech.started',{})
  call.observeOffer(0,three,50)
  call.observeOffer(0,four,60)
  assert.equal(packets.some(x=>x.action==='response.create'),false)
  call.receive('input.speech.stopped',{})
  assert.equal(packets.filter(x=>x.action==='response.create').length,1)
  assert.doesNotMatch(JSON.stringify(packets),/珠光护手/)
})
test('moss is the factory name, old defaults migrate and custom names survive',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mb-name-'))
  try{
    const path=join(dir,'settings.json')
    assert.equal(new SettingsFile(path).value.name,'moss')
    for(const [name,want] of [['\u5c0f\u83ab','moss'],['小海','小海']]){
      writeFileSync(path,JSON.stringify({name}))
      assert.equal(new SettingsFile(path).value.name,want)
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
})
