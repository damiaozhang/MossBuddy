import {mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {dirname} from 'node:path'
import {defaults,merge,type Settings} from '../settings.js'

// Plain preferences only. Credentials never pass through this file.
export class SettingsFile {
  value:Settings
  constructor(private file:string){
    let saved:unknown
    try{saved=JSON.parse(readFileSync(file,'utf8'))}catch{}
    this.value=merge(defaults,saved)
    // Migrate the previous factory name only. Preserve custom names.
    if(this.value.name==='\u5c0f\u83ab')this.value.name=defaults.name
  }
  update(patch:unknown){return this.store(merge(this.value,patch))}
  reset(){return this.store({...defaults})}
  private store(next:Settings){
    this.value=next
    try{
      mkdirSync(dirname(this.file),{recursive:true})
      writeFileSync(this.file+'.tmp',JSON.stringify(next,null,2))
      renameSync(this.file+'.tmp',this.file)
      return true
    }catch{return false}
  }
}
