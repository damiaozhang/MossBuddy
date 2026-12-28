// Loaded in a dedicated AudioWorkletGlobalScope at the AudioContext's 16 kHz.
declare class AudioWorkletProcessor { readonly port:MessagePort }
declare function registerProcessor(name:string, processor: typeof AudioWorkletProcessor):void

class MonoInput extends AudioWorkletProcessor {
  private frame = new Int16Array(320)
  private cursor = 0
  process(inputs: Float32Array[][]) {
    const samples=inputs[0]?.[0]
    if (!samples) return true
    for (const sample of samples) {
      this.frame[this.cursor++]=Math.max(-32768,Math.min(32767,Math.round(sample*32768)))
      if (this.cursor===320) {
        this.port.postMessage(new Uint8Array(this.frame.buffer),[this.frame.buffer])
        this.frame=new Int16Array(320)
        this.cursor=0
      }
    }
    return true
  }
}
registerProcessor('mono-input',MonoInput)
