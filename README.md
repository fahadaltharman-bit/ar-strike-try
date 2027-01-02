# AR STRIKE – browser trial

Trial of an AR shooter that uses your own room as the map: six modes, alone against training drones or up to eight phones in one room. Open the page on a phone (Safari on iOS 16.4+ or Chrome on Android).
The camera picture is processed on the phone; the game sends it nowhere.

- World tracking: XR Engine, © 2026 Niantic Spatial, Inc., provided "as is" without warranties under the [XR Engine License Agreement](https://github.com/8thwall/engine/blob/main/LICENSE) (copy in `xr/LICENSE`). Files in `xr/` are unmodified. Not affiliated with or endorsed by Niantic Spatial.
- Models and textures: [Poly Haven](https://polyhaven.com), CC0.
- Sounds: recordings from OpenGameArt.org, CC0 (list in `sounds/CREDITS.txt`).
- Several phones: [PeerJS](https://peerjs.com), MIT (notice in `PEERJS-LICENSE.txt`). Phones connect directly where the network allows; PeerJS's public server introduces them, a public STUN server tells them their address, and PeerJS's relay carries the encrypted game data when a direct link is blocked. Names, positions and shots are sent between players; camera pictures never are.
- The room is measured on the phone from the tracking points while you film it. Saved floors (the outline and two small pictures of the spots to aim at) stay in the phone's browser for seven days.
- Rendering: [three.js](https://threejs.org), MIT (notice in `THREE-LICENSE.txt`).
- Source of the game code: `src/`.
