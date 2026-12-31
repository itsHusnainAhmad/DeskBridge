# The product film

Every frame is drawn in code, so the film can be changed like any other source file. The desktop and phone contents shown in it are made up (`desktop.html`, `demo-phone.html`); the DeskBridge screens are real screenshots.

```sh
npm install                       # here, and once in the folder above
python music.py                   # needs numpy; writes raw-score.wav, save it as score.wav
npx --prefix .. electron render.js film.mp4         # 1920x1080
npx --prefix .. electron render.js film.mp4 tall    # 1080x1920
npx --prefix .. electron render.js still.jpg 28.6   # stills at the given seconds
```

The typeface is Bricolage Grotesque (SIL Open Font License).
