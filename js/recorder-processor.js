// OpenDX7 — FM Synthesizer (MIT License)
// Hands the master output to the page in chunks while recording.
class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false;
    this.fill = 0;
    this.buf = new Float32Array(8192); // interleaved stereo
    this.port.onmessage = (e) => {
      if (e.data) { this.on = true; this.fill = 0; return; }
      if (this.on) this.port.postMessage({ chunk: this.buf.slice(0, this.fill), done: true });
      this.on = false;
    };
  }
  process(inputs) {
    const [l, r = l] = inputs[0];
    if (!this.on || !l) return true;
    for (let i = 0; i < l.length; i++) {
      this.buf[this.fill++] = l[i];
      this.buf[this.fill++] = r[i];
    }
    if (this.fill >= this.buf.length) {
      this.port.postMessage({ chunk: this.buf.slice() });
      this.fill = 0;
    }
    return true;
  }
}
registerProcessor('recorder-processor', RecorderProcessor);
