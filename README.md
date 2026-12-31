<p align="center"><img src="build/icon.png" width="96" alt=""></p>
<h1 align="center">DeskBridge</h1>
<p align="center">Free remote desktop for Windows and Android. See, hear and control your PC from your phone, or your phone from your PC.</p>
<p align="center">
  <a href="https://github.com/itsHusnainAhmad/DeskBridge/releases/latest/download/DeskBridge-Setup.exe"><b>Download for Windows</b></a>
  &nbsp;&nbsp;
  <a href="https://github.com/itsHusnainAhmad/DeskBridge/releases/latest/download/DeskBridge.apk"><b>Download for Android</b></a>
  &nbsp;&nbsp;
  <a href="https://deskbridge-app.vercel.app"><b>Website</b></a>
</p>

<p align="center">
  <a href="https://deskbridge-app.vercel.app/film.mp4"><img src="promo/film.webp" width="800" alt="The DeskBridge film: a phone connects to a laptop at home, controls it, and shares sound, files and chat"></a>
</p>
<p align="center"><a href="https://deskbridge-app.vercel.app/film.mp4"><b>Watch the one-minute film with sound</b></a></p>

## What it does

- **Control in both directions.** PC to PC, phone to PC, PC to phone. Mouse, keyboard, touch, zoom and full screen.
- **Sound both ways.** Computer sound plays on the phone and phone sound plays on the computer. The microphone is never opened.
- **One copy, one paste.** The ID and the one-time password travel in one message and fill in by themselves.
- **You approve every person**, and choose what each one may do: control, clipboard, files.
- **Three people at once** on one PC.
- **Files, chat and a shared clipboard.**
- **A second screen.** With the free [Virtual Display Driver](https://github.com/VirtualDrivers/Virtual-Display-Driver), a phone or another PC becomes an extra monitor.
- **Stays connected** in the background until someone presses Disconnect.
- **No account, no ads, no payment.**

## Install

| | Needs | Size |
| --- | --- | --- |
| [DeskBridge-Setup.exe](https://github.com/itsHusnainAhmad/DeskBridge/releases/latest/download/DeskBridge-Setup.exe) | Windows 10 or 11, 64-bit | 113 MB |
| [DeskBridge.apk](https://github.com/itsHusnainAhmad/DeskBridge/releases/latest/download/DeskBridge.apk) | Android 8 or newer (phone sound needs Android 10) | 11 MB |

The Windows installer has no paid certificate, so Windows shows "Windows protected your PC". Choose **More info**, then **Run anyway**. Every release lists SHA-256 checksums if you want to compare the file first.

To control a phone, turn on **DeskBridge remote control** in Settings, Accessibility. If Android says "Restricted setting", open the app info page for DeskBridge, tap the three dots and choose **Allow restricted settings**.

## Connect

1. On the device you want to reach, press **Copy ID and password** and send the message to yourself or to someone you trust.
2. On the other device, paste it and press **Connect**.
3. On the first device, press **Allow**.

## Safety

- Screen, sound, input and files go directly between the two devices over encrypted WebRTC. The relay only introduces them to each other and never carries your screen.
- The password is never sent. Both sides prove they know it, and the proof covers the encryption keys, so a relay that tries to sit in the middle is detected.
- Five wrong passwords lock logins for one minute.
- `test/security.js` attacks a running copy with password guessing, replayed logins, hostile web pages, floods and malformed messages.

Only let in people you know: anyone you allow can use your device like you can. To report a security problem, see [SECURITY.md](SECURITY.md).

## Known limits

- There is no TURN server. When both sides are on strict mobile or office networks, the connection can fail.
- Windows does not let DeskBridge control administrator windows or UAC prompts, unless DeskBridge itself runs as administrator.
- Some apps, such as call and banking apps, block Android from sharing their sound or screen.
- Anyone who knows an ID can lock its internet logins for a minute by typing five wrong passwords.

## Build it yourself

**Windows app** (Node.js 22 or newer):

```sh
npm install
npm start        # run it
npm test         # core tests
npm run dist     # installer in dist/
```

**Android app** (JDK 17 or newer, Android SDK 36, Gradle):

```sh
cd android
gradle assembleDebug
```

The debug build is for the x86_64 emulator. Release builds are for real phones and need your own key: put `deskbridge.jks` (alias `deskbridge`) and `signing.properties` with `password=...` in `android/signing/`. That folder is ignored by git. Keep it that way.

**Your own relay.** The app uses a small free relay for finding devices over the internet. If you publish your own version, please run your own:

- On Cloudflare: `cd relay/cloudflare`, then `npx wrangler deploy`
- On any server: `PORT=8080 npm run relay`, behind HTTPS

On a local network no relay is needed (TCP 47800 for connections, UDP 47801 to find an ID).

## Tests

The tests in `test/` start real copies of the app and use a folder for their screenshots, for example `node test/e2e.js out`. They move the mouse, so leave the computer alone while they run.

| Script | Checks |
| --- | --- |
| `e2e.js` | Two copies: login, screen, input, files, chat, clipboard |
| `three.js` | Three people at once |
| `sound.js` | Sound in both directions |
| `security.js` | Attacks on a running copy |
| `phone.js`, `touch.js`, `stay.js`, `phone-flood.js` | Android, needs `ADB` set and an emulator with the debug APK |

## How it is organised

| Folder | What is inside |
| --- | --- |
| `src/`, `public/`, `shared/` | Windows app (Electron) |
| `android/` | Android app (Java) |
| `relay/` | Relay for Cloudflare Workers or Node.js |
| `site/` | The website. After a change in `site/src/`, run `npm install` in `promo/` once, then `bash site/build.sh` |
| `promo/` | The product film: drawn in code with Three.js, music synthesised in Python |

## Contributing

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE). Made by **Husnain Ahmad**, [husnainahmad.vercel.app](https://husnainahmad.vercel.app).
