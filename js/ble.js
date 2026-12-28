// SPDX-License-Identifier: Apache-2.0
// The adapter over Web Bluetooth. Same interface as fake.js: name, connect() -> link {model, at, dump, ota, sync, waitLost, lost, close}
import { AtChannel } from "./at.js";
const short = n => `0000${n}-0000-1000-8000-00805f9b34fb`, telink = n => `00010203-0405-0607-0809-0a0b0c0d${n}`;
const KISS = "00000001-ba2a-46c9-ae49-01b0961f68bb", OTA_SERVICES = [telink("1911"), telink("1912")];

export const supported = () => !!navigator.bluetooth;

export async function choose() {               // must follow a click
  const d = await navigator.bluetooth.requestDevice({
    filters: [{ namePrefix: "TIDRADIO" }, { namePrefix: "K1 KISS" }, { services: [KISS] }, { services: [short("ff00")] }],
    optionalServices: [short("ff00"), short("180a"), ...OTA_SERVICES],
  });
  return { get name() { return d.name; }, connect: () => connect(d) };
}

const limit = (p, ms, what) => {
  let t;
  return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(what)), ms); })]).finally(() => clearTimeout(t));
};

async function connect(d) {
  let lostNow;
  const link = { lost: false, model: null, waitLost: new Promise(r => { lostNow = r; }) };
  const gone = () => { link.lost = true; d.removeEventListener("gattserverdisconnected", gone); lostNow(); };
  d.addEventListener("gattserverdisconnected", gone);
  link.close = () => { if (!link.lost) { d.gatt.disconnect(); if (!link.lost) gone(); } };
  try {
    await limit(d.gatt.connect(), 20000, "No connection.");
    // After a change of firmware the list can be empty for a while: wait here, a new connection would start over.
    let services = [];
    for (const until = Date.now() + 12000; ;) {
      try { services = await limit(d.gatt.getPrimaryServices(), 15000, "The adapter doesn't list its services."); }
      catch (e) { if (e.name !== "NotFoundError" || link.lost || Date.now() > until) throw e; }
      if (services.length || link.lost || Date.now() > until) break;
      await new Promise(r => setTimeout(r, 500));
    }
    const find = async (uuids, char) => {
      const s = services.find(s => uuids.includes(s.uuid));
      return s && limit(s.getCharacteristic(char), 10000, "The adapter doesn't list its services.").catch(e => { if (e.name === "NotFoundError") return null; throw e; });
    };
    const reply = await find([short("ff00")], short("ff21")), control = await find([short("ff00")], short("ff22"));
    const ota = await find(OTA_SERVICES, telink("2b12")), model = await find([short("180a")], short("2a24"));
    if (!reply || !control || !ota) throw new Error("This isn't the Telink version of the adapter (BT425), or another program is using it.");
    if (model) link.model = new TextDecoder().decode(await limit(model.readValue(), 5000, "The adapter doesn't answer.")).replace(/\0+$/, "");
    const at = new AtChannel(data => limit(control.writeValueWithResponse(data), 5000, "The adapter doesn't answer."), link);
    reply.addEventListener("characteristicvaluechanged", e => {
      const v = e.target.value; at.heard(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice());
    });
    // On a reconnection Chromium on Linux believes notifications are still on, and doesn't tell the adapter.
    for (const f of ["startNotifications", "stopNotifications", "startNotifications"]) await limit(reply[f](), 10000, "The adapter doesn't answer.");
    link.at = c => at.command(c); link.dump = p => at.dump(p);
    link.ota = p => limit(ota.writeValueWithoutResponse(p), 10000, "The adapter doesn't take data.");
    link.sync = () => limit(ota.readValue(), 15000, "The adapter doesn't answer.");
    return link;
  } catch (e) { link.close(); throw e; }
}
