// SPDX-License-Identifier: Apache-2.0
// A simulated adapter, for ?demo and the tests. It checks an update as Telink's library does.
import { AtChannel } from "./at.js";
import { crc16, crc32, inspect, ORIGINAL_SIZE } from "./image.js";

export function fakeImage(kind, version = "1.5", size = kind === "original" ? ORIGINAL_SIZE : 44532) {
  const d = new Uint8Array(size), put = (s, at) => { for (let i = 0; i < s.length; i++) d[at + i] = s.charCodeAt(i); };
  for (let i = 32; i < size; i++) d[i] = i * 7 + (i >> 8);
  d[6] = 0x5d; d[7] = 2; put("KNLT", 8); new DataView(d.buffer).setUint32(24, size, true);
  put(kind === "original" ? "YHD BLE SLAVE Module VerLT807\0" : `+VERSION: K1 KISS ${version}\0`, 256);
  new DataView(d.buffer).setUint32(size - 4, crc32(d.subarray(0, size - 4)), true);
  return d;
}

export class FakeKit {
  constructor(image, { ms = 0, window = 0, drop = -1, gaps = 0, queued = false } = {}) {
    Object.assign(this, { image: inspect(image), other: null, ms, seconds: window, drop, gaps, queued, set: { name: "K1 KISS", baud: 38400, off: 60 }, sent: 0 });
  }
  get name() { return this.image.kind === "original" ? "TIDRADIO KIT" : this.set.name; }
  wait() { return this.ms ? new Promise(r => setTimeout(r, this.ms)) : Promise.resolve(); }

  async connect() {
    if (this.link && !this.link.lost) this.link.close();
    let lostNow, rx = null;
    const link = { lost: false, model: this.image.kind === "original" ? "BT425" : null, waitLost: new Promise(r => { lostNow = r; }) };
    link.close = () => { link.lost = true; lostNow(); };
    this.link = link;
    const at = new AtChannel(async d => { await this.wait(); this.command(new TextDecoder().decode(d).trim(), s => {
      const b = new TextEncoder().encode(s); for (let i = 0; i < b.length; i += 20) at.heard(b.slice(i, i + 20));
    }, d => at.heard(d)); }, link);
    link.at = c => at.command(c); link.dump = p => at.dump(p);
    let last = Promise.resolve();                // queued: accepted at once, sent later, as browsers do
    link.ota = async p => {
      if (!this.queued) return packet(p);
      last = last.then(() => new Promise(r => setImmediate(r))).then(() => { if (!link.lost) return packet(p); }).catch(() => {});
    };
    link.sync = async () => { await last; if (link.lost) throw new Error("GATT Server is disconnected."); };
    const packet = async p => {
      if (this.ms) await this.wait();
      if (link.lost) throw new Error("GATT Server is disconnected.");
      if (this.sent++ === this.drop) { link.close(); throw new Error("GATT Server is disconnected."); }
      if (this.image.kind === "kiss" && (this.other || !this.seconds && !rx)) return;      // ignored: window closed
      const op = p[0] | p[1] << 8;
      if (op === 0xff01) rx = { data: [], next: 0 };
      else if (!rx) link.close();
      else if (op === 0xff02) {
        const last = p[2] | p[3] << 8;
        try {
          if ((last ^ (p[4] | p[5] << 8)) !== 0xffff || last !== rx.next - 1) throw 0;
          const old = this.image; this.image = inspect(Uint8Array.from(rx.data));
          this.other = old.kind === "original" && this.image.version >= "1.5" ? old.data : null;    // 1.4 erased it
        } catch { /* refused: the previous firmware starts again */ }
        this.seconds = 0; link.close();
      } else if (op !== rx.next || crc16(p.subarray(0, 18)) !== (p[18] | p[19] << 8)) link.close();
      else { rx.data.push(...p.subarray(2, 18)); rx.next++; }
    };
    return link;
  }

  command(c, say, raw) {
    const ok = s => say(s ? `\r\n${s}\r\n\r\nOK\r\n` : "\r\nOK\r\n"), i = this.image, timed = i.version >= "1.4";
    if (c === "AT+GMR") return ok(i.kind === "original" ? "+VERSION: YHD BLE SLAVE Module VerLT807" : `+VERSION: K1 KISS ${i.version}`);
    if (i.kind === "original") return say("\r\nERROR\r\n");
    if (c === "AT+NAME?") return ok(`+NAME: ${this.set.name}`);
    if (c === "AT+BAUD?") return ok(`+BAUD: ${this.set.baud}bps`);
    if (c.startsWith("AT+NAME=")) { this.set.name = c.slice(8); return ok(); }
    if (c.startsWith("AT+BAUD=")) { this.set.baud = { 2: 9600, 4: 19200, 5: 38400, 6: 57600, 7: 115200 }[c.slice(8)]; return ok(); }
    if (i.version >= "1.6" && c === "AT+AUTOOFF?") return ok(`+AUTOOFF: ${this.set.off}`);
    if (i.version >= "1.6" && c.startsWith("AT+AUTOOFF=")) { this.set.off = Number(c.slice(11)); return ok(); }
    if (c === "AT+RST") { ok(); return this.link.close(); }
    if (timed && c === "AT+OTA?") return ok(`+OTA: ${this.seconds},${this.other ? 1 : 0}`);
    if (timed && this.other && c === "AT+FREE") { this.other = null; ok(); return this.link.close(); }
    if (timed && this.other && c === "AT+DUMP") {
      ok(`+DUMP: ${ORIGINAL_SIZE}`); const kept = Uint8Array.from(this.other); kept.fill(0, 8, 12);      // as the library does
      const skip = this.gaps-- > 0;
      setTimeout(() => {
        for (let n = 0; 16 * n < kept.length; n++) {
          const b = new Uint8Array(18).fill(0xff); b[0] = n; b[1] = n >> 8; b.set(kept.subarray(16 * n, 16 * n + 16), 2);
          if (!skip || n % 1000 !== 500) raw(b);
        }
      });
      return;
    }
    say("\r\nERROR\r\n");
  }
}
