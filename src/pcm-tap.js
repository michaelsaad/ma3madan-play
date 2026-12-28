// The sound on its way to a phone (output.html): 40 ms pieces of plain 16-bit stereo, each with the
// moment (in frames of this audio context) it starts at.
class PcmTap extends AudioWorkletProcessor {
  constructor() { super(); this.n = Math.round(sampleRate * 0.04); this.buf = new Int16Array(this.n * 2); this.at = 0; }
  process([input]) {
    const l = input[0], r = input[1] || l, len = l ? l.length : 128;
    for (let i = 0; i < len; i++) {
      this.buf[this.at * 2] = l ? Math.max(-1, Math.min(1, l[i])) * 32767 : 0;
      this.buf[this.at * 2 + 1] = r ? Math.max(-1, Math.min(1, r[i])) * 32767 : 0;
      if (++this.at === this.n) {
        this.port.postMessage({ frame: currentFrame + i + 1 - this.n, pcm: this.buf.buffer }, [this.buf.buffer]);
        this.buf = new Int16Array(this.n * 2); this.at = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm-tap', PcmTap);
