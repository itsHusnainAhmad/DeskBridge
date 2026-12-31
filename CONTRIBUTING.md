# Contributing to DeskBridge

Bug reports, fixes, translations and ideas are welcome, and you do not have to write code to help.

## Report a bug

Open an [issue](https://github.com/itsHusnainAhmad/DeskBridge/issues) and include:

- The DeskBridge version, and the Windows or Android version on both devices
- Whether both devices were on the same Wi-Fi or connected over the internet
- What you did, what you expected, and what happened instead
- A screenshot, if it helps

Hide your ID and password in screenshots. **Never report a security problem in an issue**; follow [SECURITY.md](SECURITY.md) instead.

## Suggest a feature

Open an issue before you write the code, so nobody spends a weekend on something that does not fit. These rules do not change:

- **Free.** No account, no ads, no paid features.
- **One window.** The app never opens extra popup windows.
- **Only Disconnect ends a connection.** Nothing else should cut people off on purpose.
- **The owner decides.** Nobody gets in without the password, and the owner chooses what each visitor may do.
- **Private.** The relay only introduces two devices. Screen, sound, input and files never pass through it.

## Set up the project

For the Windows app you need Windows 10 or 11 and Node.js 22 or newer:

```sh
git clone https://github.com/itsHusnainAhmad/DeskBridge.git
cd DeskBridge
npm install
npm start
```

The [README](README.md#build-it-yourself) explains how to build the Android app and run your own relay, and [lists what is in each folder](README.md#how-it-is-organised).

## Make a change

1. Fork the repository and create a branch.
2. Keep the change small, and about one thing.
3. Match the style of the code around it. Please do not add a dependency when a few lines will do.
4. Run the core tests:

   ```sh
   npm test
   ```

5. Run the test that covers what you touched. These start real copies of the app and move the mouse, so leave the computer alone while they run. `out` is the folder for their screenshots.

   | You changed | Run |
   | --- | --- |
   | Connecting, screen, input, files, chat or clipboard | `node test/e2e.js out` |
   | Several people at once | `node test/three.js out` |
   | Sound | `node test/sound.js out` |
   | Login, passwords, permissions or the relay | `node test/security.js out` |

6. Open a pull request. Say what changed, why, and how you tested it. Add a screenshot if the change is visible.

The login and message format is written twice, in JavaScript (`shared/`) and in Java (`android/`). If you change one, change the other, or phones and PCs stop understanding each other.

## Never commit

- Anything from `android/signing/`, or any other key, password or token
- `.env` files or `relay/cloudflare/.wrangler/`
- Screenshots that show real IDs, passwords, names or private files

If a key does get pushed, deleting the file is not enough, because it stays in the history. Replace the key.

## Licence

DeskBridge uses the [MIT licence](LICENSE). By contributing, you agree that your work is released under it too.
