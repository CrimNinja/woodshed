// Groups the mic signal into 1024-sample blocks stamped with the audio clock.
class MicBlocks extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(1024);
    this.filled = 0;
  }
  process([input]) {
    const channel = input[0];
    if (!channel) return true;
    if (this.filled === 0) this.start = currentTime;
    this.block.set(channel, this.filled);
    this.filled += channel.length;
    if (this.filled === this.block.length) {
      this.port.postMessage({ block: this.block, time: this.start });
      this.filled = 0;
    }
    return true;
  }
}
registerProcessor('mic-blocks', MicBlocks);
