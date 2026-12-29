# Web flasher for the Telink TIDRADIO KIT (BT425 / LT807)

**<https://moricef.github.io/tidradio-bt425-kiss-web/>** · [demo with a simulated adapter](https://moricef.github.io/tidradio-bt425-kiss-web/?demo)

Installs KISS over BLE firmware on the Telink version of the TIDRADIO Bluetooth programming adapter, saves its original
firmware and puts it back, over Bluetooth, from Chrome or Edge.

The page offers the latest version, 1.8, and the way back to the original. Over the original firmware, it lets you save a
copy of the original right after the installation: keep that file.

The image in `firmware/` contains Telink's Bluetooth library, for which Telink states no licence, with its startup check
modified. We have asked Telink about it; the image is not covered by the Apache licence.

Experimental: tested on one adapter, with Chromium on Linux only. A firmware that installs but doesn't start can only be
repaired by opening the case. No warranty.

For the JieLi version of the adapter, see [PACKET-P/tidradio-bl1-kiss](https://github.com/PACKET-P/tidradio-bl1-kiss).

## Notes

- The original firmware can't be read before it is replaced: ours (1.5 or later) keeps it, and the page reads it back right after.
- On Linux, if the page can't connect after an update from version 1.6 or older, close it for a minute, then connect again.
- Versions before 1.8 cut KISS frames received from the radio after 72 bytes: update to 1.8.
- To run it locally: `python3 -m http.server -b 127.0.0.1 8000`, then <http://localhost:8000>.

## Licence

Apache License 2.0, see [LICENSE](LICENSE). Layout adapted from PACKET/P's page (MIT), Bootstrap (MIT): see
[licences/NOTICE.txt](licences/NOTICE.txt). Not affiliated with TIDRADIO, Telink or PACKET/P.
