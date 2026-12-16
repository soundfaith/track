# Track extractor (Raspberry Pi)

Small zero-dependency Node 22 service that runs `yt-dlp` from a residential IP, because YouTube blocks Vercel's datacenter IPs.

```
Browser -> Vercel /api/extract -> https://sf-relayer.tail822c94.ts.net (Tailscale Funnel)
                                   -> Pi 127.0.0.1:8787 (track-extractor) -> yt-dlp
```

Vercel authenticates with a bearer token. The Pi only makes outbound connections (tunnel); no ports are opened. The existing SoundFaith relayer is not touched.

## Files

```
/opt/track-extractor/                 git checkout of this repo (owned by user "track")
  extractor/server.mjs                the service
  extractor/deploy/track-deploy       install/update command (symlinked to /usr/local/bin)
  extractor/deploy/track-extractor.service
  extractor/deploy/track-extractor.env.example
/etc/track-extractor.env              config + secret (640 root:track), created once
/etc/systemd/system/track-extractor.service
/var/tmp/track-extractor/             per-request temp dirs, auto-cleaned
```

## API

- `GET /health` -> `{ok, active}` (no auth)
- `GET /extract?url=<media url>` with `Authorization: Bearer <token>` -> audio stream with `Content-Type`, `X-Title`, `X-Ext`, `X-Size`, `X-Duration`. Errors are JSON `{error, code, ref}`.
- `GET /info?url=<media url>` -> `{title, duration, thumbnail, video: [{height, label}], chapters: [{title, start, end}]}`. Metadata only, nothing is downloaded. `chapters` comes from yt-dlp (empty when the video has none). Cached per URL for 10 minutes.
- `GET /video?url=<media url>&height=<360|720|1080>` -> video stream (mp4 when ffmpeg is installed). `height` is validated against a fixed list; the format string is built on the Pi, never taken from the caller.

Merging video and audio to 720p and 1080p needs ffmpeg on the Pi: `sudo apt install ffmpeg`. Without it, only pre-merged qualities (up to about 720p) are offered.

## Environment (Pi, `/etc/track-extractor.env`)

| Var | Default | Notes |
| --- | --- | --- |
| `EXTRACTOR_TOKEN` | generated | min 24 chars |
| `HOST` / `PORT` | `127.0.0.1` / `8787` | keep loopback |
| `YTDLP_BIN` | detected | path to yt-dlp |
| `TMP_DIR` | `/var/tmp/track-extractor` | |
| `ALLOWED_HOSTS` | youtube.com, youtu.be, youtube-nocookie.com | SSRF guard |
| `MAX_CONCURRENT` | 2 | |
| `YTDLP_TIMEOUT_MS` | 45000 | Limit for metadata lookups (`/info`). |
| `YTDLP_DOWNLOAD_TIMEOUT_MS` | 270000 | Limit for audio and video downloads. Long videos need minutes. |
| `MAX_FILESIZE` | 200M | audio |
| `MAX_VIDEO_FILESIZE` | 500M | video |
| `MAX_VIDEO_HEIGHT` | 1080 | highest video quality offered |
| `JOB_TTL_MS` | 900000 | stale temp dir sweep |
| `YTDLP_EXTRA_ARGS` | empty | e.g. cookies |

## Environment (Vercel)

- `EXTRACTOR_URL` = `https://extract.soundfaith.app`
- `EXTRACTOR_TOKEN` = same token as on the Pi

If either is unset, the route falls back to in-process ytdl-core.

## Deploy

First install, on the Pi:

```
sudo git clone https://github.com/soundfaith/track.git /opt/track-extractor
sudo /opt/track-extractor/extractor/deploy/track-deploy
```

It prints the generated token once. Afterwards just run `track-deploy` to pull, update, restart and show status.

## Tailscale Funnel

Expose the loopback port over HTTPS with Tailscale Funnel (no card required):

```
sudo tailscale funnel --bg 8787
```

This serves `https://sf-relayer.tail822c94.ts.net`. Set that value as `EXTRACTOR_URL` in Vercel. Leave the relayer's serve/funnel rules alone; the extractor is a separate port.

## Security

- Loopback bind; only the tunnel reaches it.
- Constant-time bearer token check; rotate by editing the env file, `systemctl restart track-extractor`, and updating Vercel.
- Host allowlist blocks requests to the Pi's LAN.
- Concurrency, size and time limits; systemd sandboxing and resource caps.
- Optional: Tailscale access controls, or a Vercel-side rate limit on `/api/extract`.
- Keep yt-dlp current (`yt-dlp -U` runs on each deploy if self-updatable).
