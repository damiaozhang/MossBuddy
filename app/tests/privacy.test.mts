import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,readdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {redact} from '../src/privacy.js'
import {defaults,callStyle,merge} from '../src/settings.js'
import {SettingsFile} from '../src/main/settings.mjs'
import {RecordingFiles} from '../src/main/recording.mjs'
import {RunLog} from '../src/main/diagnostics.mjs'
import {CallHistory} from '../src/main/memory.mjs'
import {Companion} from '../src/main/companion.mjs'
import {VoiceCatalog} from '../src/main/account.mjs'
import {glossary} from '../src/data/commentary.mjs'
import {recordingFile} from '../src/main/film.mjs'

const fake='sk-'+'unit_test.'.repeat(4)+'=='
function temp(fn:(dir:string)=>void){
  const dir=mkdtempSync(join(tmpdir(),'mb-check-'))
  try{fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}
}
test('Fresh installations require opt-in for recordings, transcripts and review',()=>{
  assert.deepEqual([defaults.capture,defaults.keepText,defaults.autoOffer],[false,false,false])
  assert.equal(merge(defaults,{capture:true}).capture,true)
  assert.ok(glossary('让二追三').length>0)
})
test('Do not persist credential-shaped content pasted into ordinary settings',()=>temp(dir=>{
  const file=join(dir,'settings.json')
  const prefs=new SettingsFile(file)
  assert.ok(prefs.update({extra:'notes '+fake,mic:'Bearer '+fake,voiceName:fake,apiKey:fake,volume:50}))
  assert.equal(prefs.value.volume,50)
  assert.ok(!readFileSync(file,'utf8').includes(fake))
  assert.equal(prefs.value.extra,'')
}))
test('Redaction handles multiple credentials and leaves ordinary prose untouched',()=>{
  const token='A'.repeat(32)
  assert.equal(redact('选哪个？'),'选哪个？')
  for(const text of [fake,'Bearer '+token,'github_pat_'+token,'ghp_'+token]){
    assert.ok(!redact(text+'，再来一次 '+text).includes(token))
    assert.equal(redact(text),'[凭据已隐藏]')
  }
})
test('Credentials do not survive diagnostic events, notes or automatic transcript export',()=>temp(dir=>{
  const log=new RunLog(dir),files=new RecordingFiles(dir)
  const id=files.beginCall(true,()=>{})
  log.beginArchive(dir,id)
  log.record('模拟事件',{内容:fake})
  files.caption({id:1,type:'caption',turn:'1',who:'me',text:'test '+fake})
  files.endCall()
  assert.ok(files.notes('test '+fake))
  const all=readdirSync(dir)
  assert.ok(all.length>=4)
  for(const path of all)assert.ok(!readFileSync(join(dir,path),'utf8').includes(fake))
}))
test('Redaction also applies before restoring call history to the gateway',()=>{
  const history=new CallHistory(),sent:unknown[]=[]
  history.write(1,'user','1','test '+fake)
  history.restore({show(){},dispose(){},send(value){sent.push(value)}})
  assert.ok(sent.length>0&&!JSON.stringify(sent).includes(fake))
})
test('Regular calls never advertise selection tools or act on offers',()=>{
  const sent:unknown[]=[]
  const device=new Companion(4,{show(){},dispose(){},send(v){sent.push(v)}},'ask',()=>{},'')
  const config=device.styled({...callStyle(defaults),review:false})
  assert.deepEqual(config.tools.map(t=>t.name),['lookup_mayhem'])
  device.configured({tools:['lookup_hextech']})
  const before=sent.length
  device.receive('input.transcript.done',{text:'选哪个',turn_id:'1'})
  device.observeOffer(12,[1,2,3],21)
  device.fast([1,2,3],true)
  device.receive('response.function_call_arguments.done',{call_id:'1',name:'lookup_hextech',arguments:'{}'})
  assert.equal(sent.length,before)
})
test('Voice preview refuses redirects and caps untrusted streams without content length',async()=>{
  let cancelled=false
  const catalog=new VoiceCatalog(async(url,options)=>{
    if(url.startsWith('https://samples.example/')){
      assert.equal(options.redirect,'error')
      assert.equal(new Headers(options.headers).get('Authorization'),null)
      return new Response(new ReadableStream<Uint8Array>({
        pull(c){c.enqueue(new Uint8Array(1024*1024))},cancel(){cancelled=true}
      }))
    }
    return Response.json({data:[{id:'demo',name:'demo',preview_audio_url:'https://samples.example/demo'}]})
  })
  await catalog.list('mock')
  assert.equal(await catalog.preview('demo'),null)
  assert.equal(cancelled,true)
  catalog.clear()
  assert.equal(await catalog.preview('demo'),null)
})
test('A broken or missing optional pack cannot prevent ordinary use',()=>temp(dir=>{
  for(const name of ['hero101','kiwi','qq101','builds101','match'])writeFileSync(join(dir,name+'.json'),'{}')
  const output=execFileSync(process.execPath,['--input-type=module','-e',
    "const local=await import('./dist/app/src/data/local.mjs'); const {library}=await import('./dist/app/src/data/augments.mjs');console.log([local.hasPack,library.all.length].join(','))"],
    {env:{...process.env,MOSSBUDDY_DATA_DIR:dir},encoding:'utf8',windowsHide:true})
  assert.equal(output.trim(),'false,0')
}))
test('Local worker accepts the host path format and rejects remote or relative files',()=>temp(dir=>{
  const path=join(dir,'video.mp4')
  writeFileSync(path,'0000ftypisom')
  assert.ok(recordingFile(path))
  for(const bad of ['https://example.invalid/test.mp4','//share/test.mp4','../video.mp4'])assert.equal(recordingFile(bad),false)
}))
