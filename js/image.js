// SPDX-License-Identifier: Apache-2.0
// Firmware images: checks, and the packets of Telink's Bluetooth update.
export const ORIGINAL_SIZE = 61140, SLOT = 60 * 1024;

const u32 = (d, at) => new DataView(d.buffer, d.byteOffset).getUint32(at, true);

export function crc32(data) {                  // without the usual final inversion, as Telink stores it
  let c = 0xffffffff;
  for (const b of data) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return c >>> 0;
}

export function crc16(data) {
  let c = 0xffff;
  for (const b of data) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1;
  }
  return c;
}

const text = d => { let s = ""; for (let i = 0; i < d.length; i += 4096) s += String.fromCharCode(...d.subarray(i, i + 4096)); return s; };

// Checks a file (an image, or a whole flash backup) and returns {data, kind: "kiss" | "original", version}
export function inspect(file) {
  if (file.length < 0x1000 || text(file.subarray(8, 12)) !== "KNLT") throw new Error("This isn't a firmware file for this adapter.");
  const size = u32(file, 24);
  if (size < 0x1000 || size >= SLOT || size % 16 !== 4 || size > file.length) throw new Error("This file is cut short or damaged.");
  const data = file.slice(0, size);
  if (data[6] !== 0x5d || data[7] !== 2 || crc32(data.subarray(0, size - 4)) !== u32(data, size - 4)) throw new Error("This file is damaged: its checksum is wrong.");
  const s = text(data), kiss = /\+VERSION: K1 KISS ([\d.]+)/.exec(s);
  // Telink's startup check for chips without a code: this chip would restart forever.
  if (/\x01\xa0\x40\x02[^][\x90-\x97][^][\x98-\x9f]/.test(s)) throw new Error("This firmware wouldn't start on the adapter.");
  if (kiss) return { data, kind: "kiss", version: kiss[1] };
  if (size === ORIGINAL_SIZE && s.includes("LT807")) return { data, kind: "original", version: "LT807" };
  throw new Error("This page doesn't know this firmware.");
}

export function packets(data) {
  const out = [Uint8Array.of(0x01, 0xff)], last = (data.length - 1) >> 4;
  for (let i = 0; i <= last; i++) {
    const p = new Uint8Array(20).fill(0xff);
    p[0] = i; p[1] = i >> 8; p.set(data.subarray(16 * i, 16 * i + 16), 2);
    const c = crc16(p.subarray(0, 18)); p[18] = c; p[19] = c >> 8;
    out.push(p);
  }
  out.push(Uint8Array.of(0x02, 0xff, last, last >> 8, ~last, ~last >> 8));
  return out;
}
