// SPDX-License-Identifier: Apache-2.0
// AT commands and their answers, one at a time.
import { ORIGINAL_SIZE } from "./image.js";
const BLOCKS = Math.ceil(ORIGINAL_SIZE / 16);

export class AtChannel {
  constructor(write, link) { this.write = write; this.link = link; this.on = () => {}; }
  heard(data) { this.on(data); }

  async command(cmd, ms = 4000) {              // returns the answer without its final OK
    let text = "", done;
    const answer = new Promise(r => { done = r; }), timer = setTimeout(() => done(null), ms);
    this.on = d => { text += new TextDecoder("latin1").decode(d); if (/\r\n(OK|ERROR)\r\n$/.test(text)) done(text); };
    try {
      await this.write(new TextEncoder().encode(cmd + "\r\n"));
      const t = await Promise.race([answer, this.link.waitLost.then(() => null)]);
      if (t === null) throw new Error(this.link.lost ? "The connection dropped." : "The adapter doesn't answer.");
      if (t.endsWith("ERROR\r\n")) throw Object.assign(new Error(`The adapter refused ${cmd}.`), { refused: true });
      return t.replace(/\r\nOK\r\n$/, "").trim();
    } finally { clearTimeout(timer); this.on = () => {}; }
  }

  // The original firmware kept in the other slot, in numbered blocks. A second pass fills any gap.
  async dump(progress) {
    const image = new Uint8Array(BLOCKS * 16), have = new Set();
    for (let pass = 0; pass < 3 && have.size < BLOCKS; pass++) {
      let last = Date.now(), ended = false;
      this.on = d => {
        last = Date.now();
        if (d.length !== 18) return;           // the text before the blocks: 20 + 4 bytes
        const n = d[0] | d[1] << 8;
        if (n < BLOCKS) { image.set(d.subarray(2), 16 * n); have.add(n); progress(have.size / BLOCKS); }
        if (n === BLOCKS - 1) ended = true;
      };
      try {
        await this.write(new TextEncoder().encode("AT+DUMP\r\n"));
        while (!ended && Date.now() - last < 4000) {
          if (this.link.lost) throw new Error("The connection dropped.");
          await new Promise(r => setTimeout(r, 50));
        }
      } finally { this.on = () => {}; }
    }
    if (have.size < BLOCKS) throw new Error("The original firmware couldn't be read completely.");
    image.set([0x4b, 0x4e, 0x4c, 0x54], 8);    // "KNLT": the update clears it to retire the old image
    return image.slice(0, ORIGINAL_SIZE);
  }
}
