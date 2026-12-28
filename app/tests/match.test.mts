import {hasPack} from '../src/data/local.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
const packTest=hasPack?test:test.skip
import {lookup} from '../src/main/hex-tools.mjs'
import {bands,champion,snapshot} from '../src/data/match.mjs'
import {glossary,lexicon} from '../src/data/commentary.mjs'
import {GameMemory,heroId} from '../src/main/game-memory.mjs'
import {CallHistory} from '../src/main/memory.mjs'
import {validCommand,LiveSession} from '../src/main/protocol.mjs'
import {roster} from '../src/data/hero101.mjs'
import {resolveChampion,communityHints,library} from '../src/data/augments.mjs'
import {attached,media} from './voice-fixture.mjs'
import {match} from '../src/main/recognize.mjs'

const names=['虚幻武器','弹跳蜜蜂','亮出你的剑']
const ask=(p:unknown,g?:GameMemory)=>lookup(JSON.stringify(p),{hero:0,ids:[]},g)
const query=(p:unknown,g?:GameMemory)=>{
  const r=ask(p,g)
  assert.ok(r.ok,r.output)
  return JSON.parse(r.output)
}
test('A full hour of video is accepted and the call still has an enforced time limit',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  assert.ok(validCommand({type:'prepare',minutes:60,screen:'ask',consent:true,remember:true}))
  assert.ok(!validCommand({type:'prepare',minutes:61,consent:true}))
  const sent:any[]=[]
  const call=new LiveSession(1,60,{send:p=>sent.push(p),show(){},dispose(){}},'test','',false,'ask')
  call.prepare();call.connecting();call.opened()
  call.receive('session_attached',attached)
  call.receive('session.updated',{error:'',tools:['lookup_hextech'],reply_language:'zh'})
  call.receive('media.configured',{...media,video:{stream:{codec:'vp8',fps:6,max_long_side:960,bitrate_kbps:1000,keyframe_interval_ms:2000}}})
  t.mock.timers.tick(3599999)
  const packet={type:'frame' as const,id:1,key:true,ms:3599900,bytes:new Uint8Array([1,2,3])}
  assert.ok(validCommand(packet)&&call.video(packet,false))
  assert.ok(!validCommand({...packet,ms:3601001}))
  assert.equal(call.phase,'active')
  t.mock.timers.tick(1)
  assert.equal(sent.at(-1).action,'session.close')
  call.finish('')
})
packTest('Versioned snapshots cover the roster and use separate spell and augment samples',()=>{
  let warnings=0,known=0
  for(const h of roster){
    for(const band of bands){
      assert.equal(champion(h.id,band).英雄,h.name)
      assert.ok(snapshot.bands[band][h.id].base[0]>0)
    }
    for(const s of [1,2,3,4,255])assert.ok(Object.keys(snapshot.rosters[h.id].qq[s]).length)
    assert.ok(resolveChampion(h.alias))
    const cards=communityHints(h.alias,[],library.all.map(x=>x.name))
    warnings+=cards.flatMap(c=>c.cautions).length
    known+=cards.flatMap(c=>c.notes.filter(n=>n.includes(' · '))).length
  }
  assert.deepEqual([warnings,known],[29,183])
  assert.ok(query({topic:'hero',hero:'女警',band:'high'}).常用召唤师技能.length)
})
packTest('Round-specific comparison, quick cue, low-sample silence and warning evidence',()=>{
  const p={hero:'EZ',names,stage:1}
  const first=query(p),second=query({...p,stage:2})
  assert.equal(first.强化[1].单英雄.可靠收益,17.73)
  assert.equal(second.强化[1].单英雄.可靠收益,9.4)
  assert.equal(ask(p).cue?.slot,1)
  assert.equal(ask({...p,stage:4}).cue,undefined)
  assert.equal(ask({names}).cue,undefined)
  assert.equal(query({hero:'卡牌',names:['虚幻武器']}).强化[0].警示.length,1)
  assert.equal(query({hero:'卡特',names:['珠光护手','易损']}).强化[0].未验证同组仅供讨论.length,0)
  assert.equal(query({hero:'卡特',picked:['易损'],names:['珠光护手']}).强化[0].未验证同组仅供讨论.length,1)
})
packTest('Confirmed selections, corrections, transformations, source changes, memory isolation and new games',()=>{
  const h=new CallHistory(),m=h.match
  m.utterance('turn1','我玩的是伊泽瑞尔。第一轮看屏幕这三张，查本地数据选哪张？')
  assert.equal(m.game.hero,81)
  assert.equal(m.game.stage,1)
  m.utterance('turn2','我选了弹跳蜜蜂。')
  m.utterance('turn2','我选了虚幻武器。')
  m.utterance('turn3','如果我选了弹跳蜜蜂呢？')
  query({names,hero:'女警'},m)
  assert.deepEqual(query({topic:'match'},m).本局.已选,['虚幻武器'])
  assert.equal(m.game.hero,81)
  query({topic:'match',current:true,picked:['命运之武器'],style:'AP'},m)
  assert.equal(query({topic:'build'},m).下一件,'巫妖之祸')
  m.suspend()
  assert.ok(!ask({topic:'build'},m).ok)
  query({topic:'match',current:true,hero:'EZ'},m)
  assert.equal(m.game.picked[0],3081)
  m.utterance('turn4','新开一局')
  assert.ok(!m.known)
  m.utterance('turn5','我这局玩女警')
  assert.equal(m.game.hero,51)
  h.clear()
  assert.equal(m.known,false)
  assert.equal(heroId('unknownhero'),undefined)
})
packTest('Ordered builds skip owned gear, surface counters and avoid invented special recommendations',()=>{
  const m=new GameMemory()
  m.utterance('1','我玩EZ，我走AD。')
  m.utterance('2','我已经出了三相之力。')
  const answer=query({topic:'build',threats:['回复'],query:'三相'},m)
  assert.equal(answer.下一件,'魔宗')
  assert.ok(answer.单件.结算持有.样本>0)
  assert.ok(answer.常见成装备选[0].应对.includes('回复'))
  assert.equal(query({topic:'build',hero:'佛耶戈',picked:['命运之武器']}).下一件,undefined)
  assert.ok(!ask({topic:'build',hero:'EZ',current:true,items:['不认识']},m).ok)
  assert.equal(m.game.items[0],3078)
  assert.ok(!ask({names,stage:7,current:true,newGame:true},m).ok)
  assert.equal(m.game.hero,81)
})
test('The offline lexicon distinguishes a series, a tactical call, slang and a match fact',()=>{
  assert.ok(lexicon.length>=150&&lexicon.every(r=>r.keys[0]&&r.note))
  assert.match(query({topic:'term',query:'什么是让二追三'}).本地词条[0].说明,/TES/)
  assert.equal(glossary('拆火')[0].类别,'战术')
  assert.equal(glossary('红温')[0].类别,'社区')
  assert.match(glossary('EDG夺冠')[0].说明,/冰岛/)
  assert.ok(!ask({topic:'term',query:'荒唐的未知数据'}).ok)
})
packTest('A partially visible fourth card never moves the remaining three into other slots',()=>{
  const words=(xs:number[])=>xs.map((x,i)=>[i,[...names,'易损'][i],x-30,50,60,25] as [number,string,number,number,number,number])
  assert.equal(match(words([210,400,600,790]),1000,'offer').quartet?.length,4)
  assert.ok(match(words([210,400,600]),1000,'offer').ids.every(x=>x===null))
  assert.ok(match(words([310,500,690]),1000,'offer').ids.every(Boolean))
})
