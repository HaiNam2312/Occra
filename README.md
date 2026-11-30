# Occra

A small, ad-free-interface music player for the web. Occra plays music from YouTube and keeps your queue next to the player, like a karaoke list you can add to and rearrange.

Near-black interface, white for text, and a single orange accent.

## Features

- **Playlist queue** beside the player: drag to reorder (or use ▲ ▼), remove tracks, rename playlists, and keep several playlists.
- **Search with suggestions:** recent searches plus Google autocomplete while you type.
- **Add music quickly:**
  - Search results with a ✓ for tracks you already have, plus **Play now** and **Next** on hover.
  - Press **Ctrl+V** anywhere to add the YouTube links on your clipboard, or **drag a link** onto the window.
  - Paste a playlist link to import up to 300 tracks (public and unlisted playlists).
  - **Import from YouTube** with Google sign-in to bring in your own playlists, including private ones and Liked videos.
- **Video mode:** hides the playlist and gives the video the whole screen, with a short transition between modes.
- **Built-in Help:** a short illustrated guide (opens on a first visit, or press `?`).
- Playlists are saved in your browser, with no account needed.

### Keyboard shortcuts

| Key | Action |
|---|---|
| `Space` | Play / pause |
| `V` | Toggle video mode |
| `Esc` | Leave video mode, close dialogs |
| `?` | Open the Help guide |
| `↑` `↓` `Enter` | Move through and pick search suggestions |
| `←` `→` | Move through Help tips |

## How it works

- **Site:** plain HTML, CSS and JavaScript (no framework, no build step), hosted on Cloudflare Pages.
- **API:** a small Cloudflare Worker keeps the YouTube Data API key on the server, caches results, and serves search, playlist import, video titles and search suggestions. Visitors do not need their own key.
- **Playback:** the YouTube IFrame Player API.
- **Sign-in:** Google Identity Services, only for importing your own playlists. The sign-in token stays in the page's memory and goes straight to Google.

## Project structure

```
occra/
├── site/
│   ├── index.html
│   ├── style.css
│   ├── config.js      Worker URL, Google Client ID, contact email (the file you edit)
│   ├── app.js         all of the app logic
│   └── assets/        logo
├── api/
│   ├── worker.js      Cloudflare Worker
│   └── wrangler.toml  Worker settings (including ALLOWED_ORIGIN)
├── setup.md           full setup, deploy and troubleshooting guide
├── README.md
└── .gitignore
```

## Quick start

You need Node.js, a Cloudflare account and a YouTube Data API v3 key. The full steps are in [`setup.md`](setup.md). In short:

```bash
# 1. Deploy the API (once, and again whenever api/ changes)
cd api
npm i -g wrangler
wrangler login
wrangler secret put YT_KEY     # paste your YouTube API key
wrangler deploy                # prints your Worker URL

# 2. Put the Worker URL into site/config.js, then run the site locally
cd ../site
python3 -m http.server 8000    # open http://localhost:8000

# 3. Deploy the site
cd ..
npx wrangler pages deploy site --project-name occra --branch main
```

Do not open `index.html` straight from disk (`file://`): YouTube can refuse to play embedded videos without a referrer. Use the local server above.

## Good to know

- **Ads:** Occra's own interface has no ads. Videos play in YouTube's embedded player, which may show YouTube ads on some videos or for some viewers. Whether one appears depends on the video, YouTube's own decisions, and the viewer (for example a signed-in YouTube Premium account), so Occra can't promise ad-free playback either way. The video also has to stay visible, because YouTube's embed terms do not allow hiding it.
- **Quota:** the YouTube Data API allows 10,000 units a day for the whole project. A new search keyword costs 100 units, while suggestions, link pasting and playback cost none. Repeated searches are cached.
- **Google sign-in** runs in Google's "Testing" mode, so only Gmail accounts added as test users can sign in, and they need to sign in again about every 7 days.
- **Suggestions** use an unofficial Google autocomplete endpoint. If Google changes it, only the suggestions stop; everything else keeps working.
- **Storage:** playlists live in each browser's local storage. Clearing browser data removes them, and they are not shared between devices.

## Disclaimer

Occra is a personal project. It is not affiliated with or endorsed by YouTube or Google. Music and video play through YouTube's embedded player and remain subject to YouTube's terms.

## License

No license has been chosen yet, so by default all rights are reserved. Add a `LICENSE` file if you want others to be able to reuse the code.