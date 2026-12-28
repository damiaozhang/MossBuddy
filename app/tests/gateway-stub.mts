// In-memory answers in the shape of the public API reference. Never opens a socket.
export const goodKey='fixture-key-0123456789',deniedKey='fixture-key-rejected-00'
export const seen:{url:string;auth:string}[]=[]
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}})
const voices=[['v-nuan','暖暖','female',['温柔','自然']],['v-mumu','沐沐','male',['沉稳','叙述']],['v-qing','清野','female',['明快','游戏解说']],
  ['v-zhou','老周','male',['幽默','聊天']],['v-lan','阿岚','neutral',['冷静','新闻']]] as const
export async function stubFetch(url:string,init:RequestInit={}){
  const auth=new Headers(init.headers).get('authorization')??''
  seen.push({url,auth})
  await new Promise(r=>setTimeout(r,60))
  if(url.startsWith('https://samples.example/')){
    const wav=Buffer.alloc(44+9600)
    wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22)
    wav.writeUInt32LE(48000,24);wav.writeUInt32LE(96000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(9600,40)
    return new Response(wav,{status:200})
  }
  if(auth!=='Bearer '+goodKey)return reply(403,{error:{code:'102111001',type:'permission_error',message:'iam api key auth failed'}})
  if(url.endsWith('/models'))return reply(200,{object:'list',data:[{id:'moss-live-1.1'}]})
  return reply(200,{object:'list',has_more:false,data:voices.map(([id,name,gender,tags])=>({id,name,gender,tags,
    display_assets:{preview_audio_url:'https://samples.example/'+id+'.wav'}}))})
}
