# Pass the Parcel

A small party page. Press play and the song runs, then stops at a random moment so the parcel can be passed. Press play again, or POST to the webhook address shown on the page, and it continues from the same place for another random stretch.

## Add your song

Put the audio file in this folder and name it `music.mp3`. These names are picked up too: `music.ogg`, `music.wav`, `music.m4a`, `music.aac`, and the same names inside an `audio` folder.

## Host it on GitHub Pages

1. Create a GitHub repository and push this folder.
2. In the repository, open Settings → Pages.
3. Set the source to the `main` branch and the `/` (root) folder.
4. Open the Pages URL. The play button, the timing fields, and the webhook address are all on that page.

The webhook address is a public [ntfy.sh](https://ntfy.sh) topic the page listens to. GitHub Pages only serves files, so the page uses that address as the endpoint. It stays the same in a given browser. Copy it from the page:

```bash
curl -d play https://ntfy.sh/your-topic
```

Any POST to that URL starts the music again. Press Play once on the page first so the browser allows sound. After that, webhooks can start it on their own.

Minimum and maximum seconds default to 3 and 15. Change them on the page; they are remembered in the browser.
