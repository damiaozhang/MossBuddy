// Rebuild the checked-in CC BY snapshot from the four original JSON exports.
// No networking at runtime or during normal builds. Update pins only after reviewing the license and fields.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const folder=process.argv[2]
if(!folder)throw Error('Expected the directory of the reviewed arammayhem.com/data/ downloads')
const pins={
  champions:'a0c076115da0d44691504fd5d00c3f117b2e90d3ed5e26c14ddc6e1bfd7b2509',
  augments:'3a68592ccccadca45317f185bb8dfbe60a81fa6783ee59c43d2d7e8cb7159c96',
  items:'fd645af0328e8c8fd391356b96a185b294d385c8dda9ce4a97b10f9bd667d6de',
  combos:'b81c1195ec2c450d1bf483e446548232ecc1f7bf74bdba5813f2575f8a8c37b4'
}
const source='https://arammayhem.com/data/',license='https://creativecommons.org/licenses/by/4.0/'
const patch='26.24',date='2026-12-27',attribution='Data: arammayhem.com'
function load(kind){
  const bytes=readFileSync(join(folder,kind+'.json'))
  assert.equal(createHash('sha256').update(bytes).digest('hex'),pins[kind],'Unreviewed source '+kind)
  const d=JSON.parse(bytes)
  assert.equal(d.attribution,attribution)
  assert.equal(d.source,source)
  assert.equal(d.licenseUrl,license)
  if(['champions','augments'].includes(kind)){
    assert.equal(d.meta.patch,patch)
    assert.equal(d.meta.statsDate,date)
  }
  return d.rows
}
const zh=row=>row.name['zh-CN']
const heroes=load('champions').map(r=>[r.championId,zh(r),r.pickRate])
const augments=load('augments')
const cards=augments.map(r=>[zh(r),r.name.en,r.rarity,r.pickRate])
const items=load('items').map(r=>[zh(r),r.name.en,r.category,r.cost])
const cardIndex=new Map(augments.map((x,i)=>[x.augmentId,i]))
const champions=new Set(heroes.map(h=>h[0]))
// A combination is an editorial example, never an outcome. Exclude bugs and
// incomplete combinations, and keep cautions distinct from positive examples.
const combos=[]
for(const r of load('combos')){
  if(!champions.has(r.championId)||r.types.includes('bug'))continue
  const ids=r.augmentIds.map(id=>cardIndex.get(id))
  if(ids.some(i=>i===undefined))continue
  assert.ok(ids.every((i,j)=>cards[i][0]===r.augmentNames[j]['zh-CN']))
  combos.push([r.championId,ids,r.types])
}
assert.deepEqual([heroes.length,cards.length,items.length,combos.length],[173,234,201,423])
const data={source,license,attribution,patch,date,heroes,cards,items,combos}
mkdirSync('data',{recursive:true})
writeFileSync('data/mayhem.json',JSON.stringify(data)+'\n')
console.log('Wrote data/mayhem.json')
