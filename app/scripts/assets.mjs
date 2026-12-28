import {copyFileSync,mkdirSync} from 'node:fs'
import {dirname} from 'node:path'

// Only authored static resources. Local data, recordings and secrets stay outside builds.
for(const [from,to] of [
  ...['index.html','style.css','desk.html','desk.css'].map(n=>['src/renderer/'+n,'src/renderer/'+n]),
  ['data/mayhem.json','data/mayhem.json'],
  ['../config/persona.txt','data/persona.txt'],
  ['src/main/recognize.ps1','data/recognize.ps1'],
  ['src/main/replay.py','data/replay.py']
]){
  const target='dist/app/'+to
  mkdirSync(dirname(target),{recursive:true})
  copyFileSync(from,target)
}
