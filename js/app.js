// SPDX-License-Identifier: Apache-2.0 AND MIT
// The page. kit.js does the work. The step list is adapted from PACKET/P's page (MIT, licences/PACKET-P-MIT.txt).
import { choose, supported } from "./ble.js";
import { inspect } from "./image.js";
import { BAUDS, Kit } from "./kit.js";
const $ = id => document.getElementById(id), show = (id, on = true) => { $(id).hidden = !on; };
const q = new URLSearchParams(location.search), demo = q.has("demo");
const KEEPS_ORIGINAL = "1.5";                  // from this version on, the original can be read back
let kit = null, busy = false, list = [], lines = [], fileFor = null, fake = null;

const log = s => { lines.push(`${new Date().toTimeString().slice(0, 8)} ${s}`); $("log").textContent = lines.join("\n"); };
const compare = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };

// ---- firmware offered by the site, if any: firmware/releases.json, made by web/build.sh ----
async function getList() {
  if (demo) {
    const F = await import("./fake.js"), kind = q.get("demo");
    list = ["1.6", "1.5"].map(v => ({ version: v, data: F.fakeImage("kiss", v) }));
    fake = window.fakeKit = new F.FakeKit(kind ? F.fakeImage("kiss", kind) : F.fakeImage("original"), { ms: Number(q.get("ms") ?? 2) });
    window.fakeOriginal = F.fakeImage("original");
    return;
  }
  const r = await fetch("firmware/releases.json", { cache: "no-cache" }).catch(() => null);
  if (r?.ok) list = (await r.json()).releases.sort((a, b) => compare(b.version, a.version));
}
async function load(r) {
  if (!r.data) {
    const a = await fetch(`firmware/${r.file}`, { cache: "no-cache" }); if (!a.ok) throw new Error("The firmware couldn't be loaded from this site.");
    const d = new Uint8Array(await a.arrayBuffer()), h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", d))].map(b => b.toString(16).padStart(2, "0")).join("");
    if (h !== r.sha256) throw new Error("The firmware didn't load completely. Reload the page.");
    r.data = d;
  }
  const i = inspect(r.data); if (i.kind !== "kiss" || i.version !== r.version) throw new Error("This site offers a wrong firmware file.");
  return i;
}

// ---- what is shown ----
const picked = () => list.find(r => r.version === $("version").value);
function offer() {
  const i = kit?.info; if (!i) return;
  const p = picked(), c = i.kiss && p ? compare(p.version, i.kiss) : 1, tooOld = i.original && p && compare(p.version, KEEPS_ORIGINAL) < 0;
  $("what").textContent = !i.known ? "This page doesn't know this adapter's firmware, so it leaves it alone." :
    i.kept ? "The adapter still holds the original firmware. Save it first: updates are blocked until then." :
    tooOld ? "This version can't give the original firmware back. Choose a newer one." :
    i.original ? "The original firmware is replaced, then read back from the adapter and saved as a file." :
    !p ? "" : c > 0 ? "" : c < 0 ? "This version is older than the installed one." : "This version is installed.";
  $("install").textContent = p ? `Install KISS ${p.version}` : "Install";
  show("install", i.known && !i.kept && !!p && c !== 0 && !tooOld); show("backup", i.kept);
  show("choose", i.known && !i.kept); show("restore", !!i.kiss && !i.kept); show("versions", i.known && !i.kept && list.length > 0);
}
function render() {
  const i = kit?.info ?? null;
  for (const id of ["info", "firmware"]) show(id, !!i);
  show("hint", !i); show("settings", !!i?.kiss);
  $("connect").textContent = i ? "Connect again" : "Connect"; $("connect").className = i ? "btn btn-outline-secondary" : "btn btn-primary";
  if (i) {
    const rows = [["Firmware", i.kiss ? `KISS ${i.kiss}` : i.version || "unknown"], ["Name", i.name || "unknown"]];
    $("info").replaceChildren(...rows.flatMap(([a, b]) => [Object.assign(document.createElement("dt"), { className: "col-sm-3", textContent: a }), Object.assign(document.createElement("dd"), { className: "col-sm-9", textContent: b })]));
    if (i.kiss) {
      const rates = Object.keys(BAUDS).map(Number); if (!rates.includes(i.baud)) rates.unshift(i.baud);
      $("name").value = i.name; $("baud").replaceChildren(...rates.map(b => new Option(b, b, false, b === i.baud)));
    }
    offer();
  }
  controls();
}
function controls() {
  for (const id of ["connect", "install", "backup", "choose", "restore", "version", "name", "baud"]) $(id).disabled = busy;
  $("settings").querySelector("button").disabled = busy; if (!demo && !supported()) $("connect").disabled = true;
}
function start(title, names) {
  $("h-work").textContent = title; $("result").textContent = ""; $("result").className = "";
  $("steps").replaceChildren(...names.map(n => Object.assign(document.createElement("li"), { className: "list-group-item", textContent: n })));
  show("save", false); show("press", false); show("work"); show("keep"); $("work").scrollIntoView({ block: "nearest" });
}
function step(n, bar = false) {
  [...$("steps").children].forEach((l, i) => { l.className = "list-group-item " + (i < n ? "done" : i === n ? "now" : ""); i === n ? l.setAttribute("aria-current", "step") : l.removeAttribute("aria-current"); });
  show("bar", bar); progress(0); const t = $("steps").children[n]; if (t) log(t.textContent);
}
const progress = v => { const p = String(Math.round(v * 100)); if ($("bar").getAttribute("aria-valuenow") !== p) { $("bar").setAttribute("aria-valuenow", p); $("bar").firstElementChild.style.width = p + "%"; } };
function end(text, good) {
  for (const id of ["bar", "keep", "save", "press"]) show(id, false);
  $("result").textContent = text; $("result").className = (good ? "ok alert alert-success" : "error alert alert-danger") + " mb-0";
  if (!good) $("steps").querySelector(".now")?.setAttribute("class", "list-group-item fail"); log(text);
}
async function run(f, fail = m => end(m, false)) {      // one thing at a time, with the screen kept on
  if (busy) return; busy = true; controls(); let lock = null;
  try { lock = await navigator.wakeLock?.request("screen"); } catch { /* only a nicety */ }
  try { await f(); } catch (e) { log(e.stack || e.message); await fail(e.message); }
  finally { busy = false; lock?.release().catch(() => {}); render(); }
}
addEventListener("beforeunload", e => { if (busy) e.preventDefault(); });
async function failed(m) {                     // say what the adapter runs now
  end(m, false); kit.close(); await kit.pause(3000);
  try { await kit.identify(3); } catch (e) { log(e.message); kit.info = null; $("hint").textContent = "The connection is gone. Leave the adapter on and connect again."; }
}

// ---- the jobs ----
const click = (...ids) => new Promise(r => { const f = e => { ids.forEach(i => $(i).removeEventListener("click", f)); r(e.currentTarget.id); }; ids.forEach(i => $(i).addEventListener("click", f)); });
async function button() {
  if (kit.info.original) return;
  show("press"); show("blinks", !kit.info.timed);
  if (demo) setTimeout(() => { fake.seconds = 120; }, 1500);      // the simulated user
  await kit.waitButton(() => click("blinks")); show("press", false);
}
async function saveOriginal(n) {               // steps n and n+1: read, then save. Returns whether the copy was removed
  step(n, true); const data = await kit.backup(progress); step(n + 1);
  const name = `bt425-original-${new Date().toISOString().slice(0, 10)}.bin`;
  const save = () => { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([data])), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  $("fname").textContent = name; $("have").checked = false; $("go").disabled = true; show("keep", false); show("save"); save(); $("have").focus();
  let c; while ((c = await click("go", "again", "later")) === "again") save();
  show("save", false); if (c === "later") return false;
  show("keep"); await kit.free(); return true;
}
const running = () => `KISS ${kit.info.kiss} is running. In your KISS app, choose “${kit.info.name}”.`;
async function install(image) {
  const first = kit.info.original;
  if (image.kind !== "kiss") throw new Error("This file holds the original firmware. Use “Put the original back”.");
  if (first && compare(image.version, KEEPS_ORIGINAL) < 0) throw new Error(`Version ${image.version} can't give the original firmware back. Use ${KEEPS_ORIGINAL} or newer.`);
  start(`Install KISS ${image.version}`, first ? ["Send the firmware", "Read the original firmware back", "Save it"] : ["Open the update window", "Send the firmware"]);
  if (!first) { step(0); await button(); }
  step(first ? 0 : 1, true); await kit.send(image, progress);
  if (kit.info.kept && first) {
    const freed = await saveOriginal(1); step(3);
    return end(running() + (freed ? "" : " The original firmware is still on the adapter: save it before the next update."), true);
  }
  step(3); end(running() + (first ? " The original firmware couldn't be kept." : ""), true);
}
async function restore(image) {
  if (image.kind !== "original") throw new Error("This file doesn't hold the original firmware.");
  start("Put the original back", ["Open the update window", "Send the firmware"]); step(0); await button(); step(1, true); await kit.send(image, progress); step(2);
  end("The original firmware has been restored.", true);
}

// ---- buttons ----
$("connect").onclick = () => run(async () => {
  show("work", false); $("hint").textContent = "Connecting…"; let dev;
  try { dev = demo ? fake : await choose(); } catch (e) { if (e.name === "NotFoundError") { $("hint").textContent = "No adapter chosen."; return; } throw e; }
  kit?.close(); kit = new Kit(dev, log, demo ? ms => new Promise(r => setTimeout(r, ms / 50)) : undefined); await kit.identify();
  log(JSON.stringify({ ...kit.info, name: undefined }));
  $("version").replaceChildren(...list.map(r => new Option(r.date ? `${r.version} (${r.date})` : r.version, r.version)));
}, m => { kit?.close(); kit = null; start("Connect", []); end(m, false); $("hint").textContent = "Switch the adapter on, and close other apps that use it."; });
$("version").onchange = offer;
$("install").onclick = () => run(async () => install(await load(picked())), failed);
$("backup").onclick = () => run(async () => {
  start("Save the original firmware", ["Read it from the adapter", "Save it"]); const freed = await saveOriginal(0); step(2);
  end(freed ? "Done. The adapter accepts updates again." : "The original firmware is still on the adapter.", true);
}, failed);
$("choose").onclick = () => { fileFor = install; $("file").click(); };
$("restore").onclick = () => { fileFor = restore; $("file").click(); };
$("file").onchange = e => {
  const f = e.target.files[0], job = fileFor; e.target.value = "";
  if (f) run(async () => { start(f.name, []); await job(inspect(new Uint8Array(await f.arrayBuffer()))); }, failed);
};
$("have").onchange = e => { $("go").disabled = !e.target.checked; };
$("settings").onsubmit = e => {
  e.preventDefault(); $("saved").textContent = "Saving…";
  run(async () => { $("saved").textContent = await kit.settings({ name: $("name").value, baud: Number($("baud").value) }) ? "Saved." : "Nothing to save."; }, m => { $("saved").textContent = m; });
};
$("copy").onclick = () => navigator.clipboard.writeText(lines.join("\n"));

show("demo", demo); show("unsupported", !demo && !supported()); busy = true; controls();
getList().catch(e => log(e.message)).finally(() => {
  show("nofirmware", !list.length);
  busy = false; controls(); document.body.dataset.ready = "1"; });
