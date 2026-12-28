import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {copyFileSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {join,resolve,basename,dirname,relative,sep} from 'node:path'

if(process.platform!=='win32'||process.arch!=='x64')throw Error('Build on Windows x64')
// Electron downloads its runtime on first use. Packaging may precede npm run dev.
if(!existsSync('node_modules/electron/dist/electron.exe')){
  execFileSync(process.execPath,['node_modules/electron/install.js'],{stdio:'inherit',windowsHide:true})
}
const runtime=[
  'electron.exe','electron_wer.dll','d3dcompiler_47.dll','dxcompiler.dll','ffmpeg.dll','icudtl.dat',
  'chrome_100_percent.pak','chrome_200_percent.pak','resources.pak','snapshot_blob.bin',
  'v8_context_snapshot.bin','vk_swiftshader.dll','vk_swiftshader_icd.json','vulkan-1.dll',
  'LICENSE','LICENSES.chromium.html','version','locales/en-US.pak','locales/zh-CN.pak','locales/zh-TW.pak'
]
const socketFiles=[
  'LICENSE','package.json','index.js','wrapper.mjs','browser.js',
  ...['buffer-util','constants','event-target','extension','limiter','permessage-deflate','receiver',
    'sender','stream','subprotocol','validation','websocket-server','websocket'].map(name=>'lib/'+name+'.js')
]
function copyFiles(source,target,files){
  for(const file of files){
    const input=join(source,file),output=join(target,file)
    if(!lstatSync(input).isFile())throw Error('Expected a regular dependency file')
    mkdirSync(dirname(output),{recursive:true})
    copyFileSync(input,output)
  }
}
const pkg=JSON.parse(readFileSync('package.json'))
const base=resolve('out')
mkdirSync(base,{recursive:true})
const work=mkdtempSync(join(base,'release-'))
const root=join(work,'bundle')
const app=join(root,'resources','app')
const output=resolve('out/MossBuddy.exe')
const run=(file,args)=>execFileSync(file,args,{cwd:work,stdio:'inherit',windowsHide:true})
const system=process.env.SystemRoot
const csc=join(system,'Microsoft.NET','Framework64','v4.0.30319','csc.exe')
if(!existsSync(csc))throw Error('.NET Framework compiler required')
function digest(file){
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}
try{
  copyFiles('node_modules/electron/dist',root,runtime)
  renameSync(join(root,'electron.exe'),join(root,'MossBuddyDesktop.exe'))
  mkdirSync(app,{recursive:true})
  writeFileSync(join(app,'package.json'),JSON.stringify({
    name:'mossbuddy-desktop',productName:'MossBuddy',version:pkg.version,
    type:'module',main:'app/src/main/index.mjs'
  }))
  copyFiles('node_modules/ws',join(app,'node_modules/ws'),socketFiles)
  // Ship production assets explicitly. Do not traverse out/, recordings,
  // the development profile, tests, or any credential/configuration files.
  if(digest('dist/app/data/mayhem.json')!=='438d7709e4b78f135218a2210e71515008d0ef775ad3024762ee7ead34ad4f25')throw Error('Unreviewed dataset')
  const assets=['app/data/mayhem.json','core/game-state.mjs','app/data/persona.txt','app/data/recognize.ps1','app/data/replay.py']
  // Resolve the static graph of the desktop entry points. Do not ship the old
  // training page, debug tools or dynamically imported test runners.
  const seen=new Set()
  function visit(file){
    if(seen.has(file))return
    if(!file.startsWith('app/src/')&&!file.startsWith('core/'))throw Error('Unexpected dependency')
    seen.add(file)
    const content=readFileSync(join('dist',file),'utf8')
    if(!assets.includes(file))assets.push(file)
    for(const [,specifier] of content.matchAll(/(?:from\s*|import\s*)['"](\.[^'"]+\.[cm]?js)['"]/g)){
      visit(join(file,'..',specifier).split(sep).join('/'))
    }
    for(const [,specifier] of content.matchAll(/new URL\(['"](\.\.?\/[^'"]+\.[cm]?js)['"]/g)){
      visit(join(file,'..',specifier).split(sep).join('/'))
    }
  }
  for(const entry of ['main/index.mjs','preload/index.cjs','renderer/desk.js'])visit('app/src/'+entry)
  assets.push('app/src/renderer/desk.html','app/src/renderer/desk.css')
  copyFileSync('../THIRD_PARTY_NOTICES.md',join(root,'MossBuddy-NOTICES.md'))
  copyFileSync('../LICENSE',join(root,'MossBuddy-LICENSE.txt'))
  for(const file of assets){
    const source=join('dist',file)
    if(/(?:\.[cm]?js|\.txt|\.json|\.html|\.ps1|\.py)$/.test(source)&&/sk-[\da-zA-Z]{24,}/.test(readFileSync(source,'utf8')))
      throw Error('Unexpected credential-like content in build inputs')
    copyFiles('dist',app,[file])
  }
  const source=readFileSync('scripts/session-key.ps1','utf8').match(/@'\r?\n([\s\S]*?)\r?\n'@/)[1]
  writeFileSync(join(work,'Session.cs'),source)
  run(csc,['/nologo','/target:winexe','/platform:x64','/codepage:65001','/optimize+',
    '/out:bundle/MossBuddyConnection.exe',resolve('scripts/Account.cs'),'Session.cs'])
  run(join(system,'System32','WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',resolve('scripts/pack-assets.ps1')])
  const files=readdirSync(root,{recursive:true,withFileTypes:true}).filter(item=>item.isFile()).map(item=>{
    const file=join(item.parentPath,item.name)
    return digest(file)+' '+relative(root,file).split(sep).join('/')
  }).sort()
  writeFileSync(join(work,'manifest.txt'),files.join('\n'))
  writeFileSync(join(work,'Version.cs'),'[assembly: System.Reflection.AssemblyVersion("'+pkg.version+'.0")]')
  run(csc,['/nologo','/target:winexe','/platform:x64','/codepage:65001','/optimize+',
    '/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll','/r:System.Windows.Forms.dll',
    '/resource:bundle.zip,Bundle','/resource:manifest.txt,Manifest','/win32icon:bundle/resources/app/icon.ico',
    '/out:MossBuddy.exe',resolve('scripts/Launcher.cs'),'Session.cs','Version.cs'])
  const built=join(work,'MossBuddy.exe')
  renameSync(built,output)
  console.log('Built',output,statSync(output).size,'bytes',files.length,'files',digest(output))
}finally{
  if(relative(base,work)===basename(work)&&/^release-[a-z0-9]{6}$/i.test(basename(work)))rmSync(work,{recursive:true,force:true})
}
