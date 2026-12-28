const bucket=1440 // 30 ms at 48 kHz
type Chunk = {run:number;chunk:number;start:number;end:number;source:AudioBufferSourceNode;peaks:Float32Array}

// AudioContext.currentTime schedules future data. Output timestamps track the
// device clock, so buffered audio isn't acknowledged as already heard.
export class Playback {
  private queue: Chunk[]=[]
  private timer?:ReturnType<typeof setTimeout>
  constructor(private ctx:AudioContext,private report:(chunk:number)=>void,private backlogSeconds=12,private notBefore=0,private tap?:(ctx:AudioContext,src:AudioBufferSourceNode)=>void,private out:AudioNode=ctx.destination) {}
  private time() {
    const time=this.ctx.getOutputTimestamp().contextTime
    return time ?? Math.max(0,this.ctx.currentTime-this.ctx.baseLatency-this.ctx.outputLatency)
  }
  private drain(time:number) {
    while (this.queue.length && this.queue[0].end<=time) {
      const item=this.queue.shift()!
      item.source.disconnect()
      this.report(item.chunk)
    }
  }
  private poll=()=>{
    this.drain(this.time())
    this.timer=this.queue.length ? setTimeout(this.poll,10) : undefined
  }
  get playing() { return this.queue.length>0 }
  get level() {
    const current=this.queue[0]
    if (!current) return 0
    const offset=Math.floor((this.time()-current.start)*48000/bucket)
    return current.peaks[offset] ?? 0
  }
  add(run:number,chunk:number,pcm:Uint8Array) {
    const src=this.ctx.createBufferSource()
    const data=new Int16Array(pcm.buffer,pcm.byteOffset,pcm.byteLength/2)
    const buffer=this.ctx.createBuffer(1,data.length,48000)
    const samples=buffer.getChannelData(0)
    const peaks=new Float32Array(Math.ceil(data.length/bucket))
    for (let i=0;i<data.length;i++) {
      samples[i]=data[i]/32768
      const index=Math.floor(i/bucket)
      peaks[index]=Math.max(peaks[index],Math.abs(samples[i]))
    }
    // Keep contiguous chunks on the 48 kHz sample grid even in a long burst.
    const earliest=Math.ceil(this.ctx.currentTime*48000)+384
    const first=Math.max(earliest,Math.round((this.queue.at(-1)?.end??this.notBefore)*48000))
    const start=first/48000
    if (start-this.ctx.currentTime+buffer.duration>this.backlogSeconds) throw new Error('Audio backlog')
    src.buffer=buffer
    src.connect(this.out)
    this.tap?.(this.ctx,src)
    src.start(start)
    this.queue.push({run,chunk,start,end:(first+data.length)/48000,source:src,peaks})
    if (this.timer===undefined) this.poll()
  }
  stop(run:number) {
    const time=this.time()
    this.drain(time)
    const current=this.queue.find(item=>item.run===run)
    const partial=current ? Math.max(0,Math.round((time-current.start)*1000)) : 0
    this.queue=this.queue.filter(item=>{
      if (item.run!==run) return true
      item.source.stop()
      item.source.disconnect()
      return false
    })
    return partial
  }
  dispose() {
    clearTimeout(this.timer)
    for (const item of this.queue) {item.source.stop();item.source.disconnect()}
    this.queue=[]
  }
}
