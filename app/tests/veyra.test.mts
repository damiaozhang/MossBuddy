import {hasPack} from '../src/data/local.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
const packTest=hasPack?test:test.skip
import {existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {snapshot,veyra,equipment,emptyGame} from '../src/data/match.mjs'
import {loadVeyra,parseVeyra} from '../src/data/veyra.mjs'
import {lookup} from '../src/main/hex-tools.mjs'
import {byId} from '../src/data/augments.mjs'
import {Companion} from '../src/main/companion.mjs'

const local=process.env.MOSSBUDDY_VEYRA??new URL('../../../../Veyra.local.json',import.meta.url)
const sample={skip:!existsSync(local)}
const query=(options:object)=>{
  const result=lookup(JSON.stringify({hero:'EZ',...options}),{hero:0,ids:[]})
  assert.ok(result.ok,result.output)
  return JSON.parse(result.output)
}
packTest('An absent or malformed sidecar cannot prevent an offline lookup',()=>{
  assert.equal(loadVeyra(snapshot.items,import.meta.url+'.absent'),undefined)
  assert.equal(loadVeyra(snapshot.items,new URL(import.meta.url)),undefined)
  assert.throws(()=>parseVeyra('{"schema":1,"patch":"wrong"}',snapshot.items))
  assert.ok(query({names:['弹跳蜜蜂']}).强化[0].单英雄.样本>1000)
})
packTest('Sidecar has a complete roster, a matching patch, valid IDs and an intact checksum',sample,()=>{
  assert.ok(veyra)
  assert.equal(Object.keys(veyra.heroes).length,173)
  assert.equal(veyra.patch,snapshot.source.version)
  const damaged=structuredClone(veyra)
  damaged.heroes[81].routes[0].core[0][0]=-5
  assert.throws(()=>parseVeyra(JSON.stringify(damaged),snapshot.items),/snapshot/)
  damaged.checksum=createHash('sha256').update(JSON.stringify(damaged.heroes)).digest('hex')
  assert.throws(()=>parseVeyra(JSON.stringify(damaged),snapshot.items),/hero 81/)
})
packTest('Only owned cards trigger a Veyra pair. Round results and hypothetical pairs stay separate',sample,()=>{
  const names=['亮出你的剑','弹跳蜜蜂']
  const first=query({names,stage:1})
  assert.equal(first.强化[1].Veyra双卡,undefined)
  assert.deepEqual(first.本局.已选,[])
  if(veyra?.date==='2026-12-25'){
    assert.doesNotMatch(JSON.stringify(first),/"(?:胜率|winRate)":/)
    assert.ok(first.强化[1].Veyra单卡.样本>0)
    assert.ok(query({names,stage:0}).强化[1].Veyra单卡.样本>0)
    assert.deepEqual(query({names:[names[1]],picked:[names[0]]}).强化[0].Veyra双卡,[{与已选:names[0],样本:16779}])
    assert.equal(query({names:names.toReversed()}).Veyra组合查询.样本,16779)
    assert.equal(query({names:[...names,'虚幻武器']}).Veyra组合查询,undefined)
  }
})
packTest('Owned components, route fallback and weak item signals respect recommendation constraints',sample,()=>{
  assert.ok(veyra)
  const options={topic:'build',items:['三相'],picked:['亮出你的剑'],style:'AD'}
  const result=query(options)
  assert.equal(result.下一件,'魔宗')
  if(veyra.date==='2026-12-25'){
    assert.equal(result.Veyra流派路线[0].下一件,'魔宗')
    assert.equal(result.Veyra装备联动,undefined)
    const link=query({...options,query:'死亡之舞'}).Veyra装备联动[0]
    assert.equal(link.联动差百分点,1.23)
    assert.ok(link.仅供查询)
  }
  let supplemented=0,withLinks=0
  for(const [id,h] of Object.entries(veyra.heroes)){
    for(const {core:[order]} of h.routes){
      const g={...emptyGame(),hero:+id,items:order.slice(0,2)}
      const data=equipment(g)
      if(data.下一件依据==='Veyra')supplemented++
      for(const r of data.Veyra流派路线??[])assert.ok(!g.items.some(i=>snapshot.items[i].name===r.下一件))
    }
    for(const [a,i,d,n] of h.links){
      if(d<300||n<200)continue
      const g={...emptyGame(),hero:+id,picked:[a]}
      const match=equipment(g).Veyra装备联动?.find(l=>l.装备===snapshot.items[i].name)
      if(!match)continue
      assert.equal(match.已选,byId.get(a)?.name)
      assert.ok(!equipment({...g,items:[i]}).Veyra装备联动?.some(l=>l.装备===match.装备))
      withLinks++
    }
  }
  assert.ok(supplemented>0&&withLinks>0)
})
packTest('Voice hint and F10 share the confirmed match and optional Veyra data',sample,()=>{
  assert.ok(veyra)
  const notes:string[]=[]
  const c=new Companion(1,{send(p){if('content' in p)notes.push(String(p.content))},show(){},dispose(){}},'ask',()=>{},'')
  c.ready({stream:{codec:'vp8',fps:6,max_long_side:960,bitrate_kbps:1000,keyframe_interval_ms:2000}})
  c.frame({type:'frame',id:1,key:true,ms:1,bytes:new Uint8Array([1])},false)
  c.receive('input.transcript.done',{turn:'a',text:'我玩EZ，我选了亮出你的剑。'})
  const cards=['虚幻武器','弹跳蜜蜂','易损'].map(name=>[...byId.values()].find(c=>c.name===name)!.id)
  c.fast(cards,true)
  if(veyra.date==='2026-12-25')assert.match(notes.at(-1)!,/Veyra 与已选亮出你的剑共同持有样本16779局/)
  c.receive('input.transcript.done',{turn:'b',text:'我已经出了三相之力，下一件出什么？'})
  assert.match(notes.at(-1)!,/Veyra路线/)
  assert.match(notes.at(-1)!,/魔宗/)
})
