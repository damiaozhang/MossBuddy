// Scan the Git index, including staged changes hidden by a different working copy.
// Never print matching text or rejected paths. Run from a Git clone after staging.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const cwd=fileURLToPath(new URL('../../',import.meta.url))
const git=(args,input)=>execFileSync('git',args,{cwd,input,maxBuffer:16*1024*1024,windowsHide:true})
const allowed=/^(?:README\.md|SECURITY\.md|LICENSE|THIRD_PARTY_NOTICES\.md|\.gitignore|\.gitattributes|config\/persona\.txt|core\/game-state\.mts|app\/(?:package(?:-lock)?\.json|tsconfig\.json|(?:scripts|src|tests)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\.test)?\.(?:ts|mts|cts|mjs|css|html|cs|py|ps1)))$/
const rules=[
  ['credentials',/(?:sk-[a-z0-9_./+=~-]{12,}|gh[porsu]_\w{20,}|github_pat_\w{20,}|AKIA[A-Z0-9]{16}|bearer\s+[a-z0-9_.+/=-]{14,}|-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----)/i],
  ['secret assignment',/(?:api_?key|password|auth_?token|secret|access_?token)['"]?\s*[:=]\s*['"][\w.+/=~-]{12,}['"]/i],
  ['local path',/(?:[a-z]:[\\/]+(?:users|downloads|desktop|onedrive)[\\/]+|\/(?:Users|home)\/[\w.-]+\/|OneDrive[\\/])/i],
  ['personal identifiers',/(?:\b1[3-9]\d{9}\b|TJ\d{2,}-\d{7,}|MossBuddy-\d{8}-\d{6}|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b)/i],
  ['embedded credentials',/https?:\/\/[^/\s@]+:[^/\s@]+@/i],
  ['embedded data',/[a-z0-9+/]{512,}={0,2}/i]
]
const entries=git(['ls-files','--stage','-z']).toString().split('\0').filter(Boolean)
if(!entries.length)throw Error('No staged or tracked files to inspect')
const batch=git(['cat-file','--batch'],entries.map(row=>row.split(' ')[1]+'\n').join(''))
let issues=0,total=0,offset=0
for(const [index,row] of entries.entries()){
  const [meta,path]=row.split('\t',2)
  const [mode,oid,stage]=meta.split(' ')
  const header=batch.indexOf(10,offset)
  const [hash,type,size]=batch.toString('ascii',offset,header).split(' ')
  if(hash!==oid||type!=='blob'||!/^\d+$/.test(size))throw Error('Invalid Git object')
  const buf=batch.subarray(header+1,header+1+Number(size))
  offset=header+2+Number(size)
  if(buf.length!==Number(size)||batch[offset-1]!==10)throw Error('Truncated Git data')
  const flag=message=>{issues++;console.error('Entry #'+(index+1)+' failed: '+message)}
  const preview=path==='docs/welcome.png'
  const dataset=path==='app/data/mayhem.json'
  if(dataset&&createHash('sha256').update(buf).digest('hex')!=='438d7709e4b78f135218a2210e71515008d0ef775ad3024762ee7ead34ad4f25')flag('dataset needs license and content review')
  if((!allowed.test(path)&&!preview&&!dataset)||row.split('\t').length!==2||mode!=='100644'||stage!=='0'){
    flag('unsupported file, permissions or conflict')
    continue
  }
  if(buf.length>512*1024){flag('file too large');continue}
  total+=buf.length
  // Only the reviewed, disconnected fixture with no desktop or EXIF data.
  if(preview){
    if(createHash('sha256').update(buf).digest('hex')!=='17285e63ba0338219ae3b66aa5e44fe25b16d54d190ce455a5b8d687e79aefa8')flag('unreviewed screenshot')
    continue
  }
  let source
  try{source=new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch{flag('invalid UTF-8');continue}
  if(source.includes('\0'))flag('binary content')
  for(const [label,re] of rules){
    const match=re.exec(source)
    if(match)flag(label+' at line '+source.slice(0,match.index).split('\n').length)
  }
  if(path==='app/package-lock.json'){
    for(const dep of Object.values(JSON.parse(source).packages)){
      if(dep.resolved&&(!dep.resolved.startsWith('https://registry.npmjs.org/')||!dep.integrity))flag('unexpected package source')
    }
  }
}
console.log('Inspected '+entries.length+' entries, '+total+' bytes, '+issues+' problems')
if(issues)process.exitCode=1
