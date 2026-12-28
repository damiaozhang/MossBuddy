// Preferences remember device names. Ids are looked up fresh for every use.
type Kind='audioinput'|'audiooutput'
export async function devices(kind:Kind){
  const all=await navigator.mediaDevices.enumerateDevices().catch(()=>[] as MediaDeviceInfo[])
  return all.filter(d=>d.kind===kind&&d.label&&d.deviceId!=='default'&&d.deviceId!=='communications')
}
export async function deviceId(kind:Kind,label:string){
  return label?(await devices(kind)).find(d=>d.label===label)?.deviceId:undefined
}
export interface MicOptions {mic:string;echo:boolean;noise:boolean;gain:boolean}
export async function micConstraints(o:MicOptions):Promise<MediaStreamConstraints>{
  const id=await deviceId('audioinput',o.mic)
  return {video:false,audio:{channelCount:1,echoCancellation:o.echo,noiseSuppression:o.noise,autoGainControl:o.gain,...(id?{deviceId:{exact:id}}:{})}}
}
// False means the chosen speaker is gone and the system default is in use.
export async function routeOutput(ctx:AudioContext,label:string){
  if(!label)return true
  const id=await deviceId('audiooutput',label)
  if(!id)return false
  try{await (ctx as AudioContext&{setSinkId(id:string):Promise<void>}).setSinkId(id);return true}catch{return false}
}
export const loudness=(percent:number)=>Math.pow(percent/100,1.6)
