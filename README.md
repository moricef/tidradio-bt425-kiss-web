# Web flasher for the Telink TIDRADIO KIT (BT425 / LT807)

**<https://moricef.github.io/tidradio-bt425-kiss-web/>** · [demo with a simulated adapter](https://moricef.github.io/tidradio-bt425-kiss-web/?demo)

Installs KISS over BLE firmware on the Telink version of the TIDRADIO Bluetooth programming adapter, saves its original
firmware and puts it back, over Bluetooth, from Chrome or Edge.

**The firmware itself can't be downloaded yet.** It contains Telink's Bluetooth library, whose licence is unclear, with a
modified startup check. We have asked Telink. Until then the page only installs a file you already have.

Experimental: tested on one adapter, with Chromium on Linux only. A firmware that installs but doesn't start can only be
repaired by opening the case. No warranty.

For the JieLi version of the adapter, see [PACKET-P/tidradio-bl1-kiss](https://github.com/PACKET-P/tidradio-bl1-kiss).

## Notes

- The original firmware can't be read before it is replaced: ours (1.5 or later) keeps it, and the page reads it back right after.
- On Linux, BlueZ keeps the services of the previous firmware. If the page can't connect after a change of firmware, run
  `bluetoothctl remove ADDRESS`, reload the page and connect again.
- To run it locally: `python3 -m http.server -b 127.0.0.1 8000`, then <http://localhost:8000>.

## Licence

Apache License 2.0, see [LICENSE](LICENSE). Layout adapted from PACKET/P's page (MIT), Bootstrap (MIT): see
[licences/NOTICE.txt](licences/NOTICE.txt). Not affiliated with TIDRADIO, Telink or PACKET/P.
