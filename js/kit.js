// SPDX-License-Identifier: Apache-2.0
// What the page does with an adapter, without the page. Works on the real one and on fake.js's.
import { inspect, packets } from "./image.js";
export const BAUDS = { 9600: 2, 19200: 4, 38400: 5, 57600: 6, 115200: 7 };
// BlueZ keeps the services of the previous firmware for 30 s after the last connection, and up to 5.82 at least loses those that
// moved. Only versions before 1.7 have services at other places than the original firmware.
const LINUX = /Linux/.test(globalThis.navigator?.userAgent ?? "") && !/Android/.test(navigator.userAgent) ?
  " On Linux, close this page for a minute, then open it and connect again." : "";
export const AUTO_OFF = { 0: "Never", 10: "10 minutes", 30: "30 minutes", 60: "1 hour", 120: "2 hours" };
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export class Kit {
  constructor(device, log = () => {}, pause = sleep) { Object.assign(this, { device, log, pause, link: null, info: null }); }
  close() { this.link?.close(); this.link = null; }

  async open(tries = 5) {
    if (this.link && !this.link.lost) return this.link;
    for (let t = 1; ; t++) {
      try { return this.link = await this.device.connect(); }
      catch (e) {
        this.log(`connecting, try ${t}: ${e.message}`);
        if (t >= tries) throw Object.assign(new Error(`Can't connect. ${e.message} Is the adapter on, close by, and not connected to anything else?${LINUX}`), { unreachable: true });
        await this.pause(3000);
      }
    }
  }

  // info: {kiss: version or null, original: bool, known, kept, name, baud}
  async identify(tries) {
    for (let t = 1; ; t++) {
      try { return await this.ask(tries); }
      catch (e) {
        this.log(`reading, try ${t}: ${e.message}`); this.close();
        if (e.unreachable || t === 3) throw e;
        await this.pause(3000);              // a faster connection would get the old link, about to drop
      }
    }
  }
  async ask(tries) {
    const link = await this.open(tries), ask = async c => (await link.at(c)).split(": ").slice(1).join(": ").trim();
    const version = await ask("AT+GMR"), kiss = /^K1 KISS ([\d.]+)/.exec(version)?.[1] ?? null;
    const original = !kiss && /LT807/.test(version) && link.model === "BT425";
    const info = { version, kiss, original, known: !!kiss || original, kept: false, timed: false, name: this.device.name, baud: null, autoOff: null };
    if (kiss) {
      info.name = await ask("AT+NAME?"); info.baud = parseInt(await ask("AT+BAUD?"), 10);
      try { info.autoOff = parseInt(await ask("AT+AUTOOFF?"), 10); } catch (e) { if (!e.refused) throw e; }     // before 1.6
      const w = await this.window(); info.timed = w !== null; info.kept = !!w?.kept;
    }
    return this.info = info;
  }

  async window() {                             // null before version 1.4
    try { const [, s, k] = /(\d+),(\d)/.exec(await (await this.open()).at("AT+OTA?")); return { seconds: Number(s), kept: k === "1" }; }
    catch (e) { if (e.refused) return null; throw e; }
  }

  // Our firmware takes an update only after a 3 s press. `confirm` is asked on versions that can't tell.
  async waitButton(confirm) {
    if (this.info.original) return;
    if (!this.info.timed) return confirm();
    for (let i = 0; i < 600; i++) {
      if ((await this.window()).seconds > 60) return;
      await this.pause(500);
    }
    throw new Error("The button wasn't held. Nothing was changed.");
  }

  async send(image, progress) {
    const link = await this.open(), all = packets(image.data), started = Date.now();
    try {
      for (const [n, p] of all.entries()) {
        if (link.lost) throw new Error("lost");
        // The browser takes packets faster than it sends them: a read comes back only after those before it.
        if (n % 64 === 1 || n === all.length - 1) { await link.sync(); progress(n / all.length); }
        await link.ota(p);
        if (!n) await this.pause(300);
      }
    } catch (e) {
      this.log(e.message); this.close();
      throw new Error("The transfer was interrupted. The adapter keeps its previous firmware: connect again and retry.");
    }
    await Promise.race([link.waitLost, this.pause(15000)]);
    if (!link.lost) this.log("the adapter didn't restart by itself");
    this.log(`sent in ${Math.round((Date.now() - started) / 1000)} s`);
    this.close(); await this.pause(3000);
    let i;
    try { i = await this.identify(6); }
    catch (e) { this.log(e.message); throw new Error("The firmware was sent, but this page can't read which one runs now. Reload the page and connect again: it then goes on from there." + LINUX); }
    if (image.kind === "kiss" ? i.kiss !== image.version : !i.original) throw new Error("The adapter refused the new firmware and keeps its previous one.");
    return i;
  }

  async backup(progress) {
    const data = await (await this.open()).dump(progress), i = inspect(data);
    if (i.kind !== "original") throw new Error("What the adapter kept isn't the original firmware.");
    return data;
  }

  async restart(command) {
    const link = await this.open(); await link.at(command);
    await Promise.race([link.waitLost, this.pause(3000)]); this.close(); await this.pause(3000);
    return this.identify(6);
  }
  free() { return this.restart("AT+FREE"); }

  async settings({ name, baud, autoOff = null }) {
    const link = await this.open(), i = this.info; let changed = false, now = false;
    if (name !== i.name) {
      if (!/^[ -~]{1,18}$/.test(name)) throw new Error("The name must have 1 to 18 plain characters.");
      await link.at(`AT+NAME=${name}`); changed = true;
    }
    if (baud !== i.baud) { await link.at(`AT+BAUD=${BAUDS[baud]}`); changed = true; }
    if (autoOff !== null && i.autoOff !== null && autoOff !== i.autoOff) { await link.at(`AT+AUTOOFF=${autoOff}`); i.autoOff = autoOff; now = true; }
    if (changed) await this.restart("AT+RST");
    return changed || now;
  }
}
