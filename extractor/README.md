# Track extractor (Raspberry Pi)

Small zero-dependency Node 22 service that runs `yt-dlp` from a residential IP, because YouTube blocks Vercel's datacenter IPs.

```
Browser -> Vercel /api/extract -> https://extract.soundfaith.app (Cloudflare Tunnel)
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

## Environment (Pi, `/etc/track-extractor.env`)

| Var | Default | Notes |
| --- | --- | --- |
| `EXTRACTOR_TOKEN` | generated | min 24 chars |
| `HOST` / `PORT` | `127.0.0.1` / `8787` | keep loopback |
| `YTDLP_BIN` | detected | path to yt-dlp |
| `TMP_DIR` | `/var/tmp/track-extractor` | |
| `ALLOWED_HOSTS` | youtube.com, youtu.be, youtube-nocookie.com | SSRF guard |
| `MAX_CONCURRENT` | 2 | |
| `YTDLP_TIMEOUT_MS` | 45000 | |
| `MAX_FILESIZE` | 200M | |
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

## Cloudflare Tunnel

Add a public hostname `extract.soundfaith.app` -> `http://127.0.0.1:8787` to a tunnel (a new `cloudflared` tunnel or ingress rule; leave the relayer's rules alone).

## Security

- Loopback bind; only the tunnel reaches it.
- Constant-time bearer token check; rotate by editing the env file, `systemctl restart track-extractor`, and updating Vercel.
- Host allowlist blocks requests to the Pi's LAN.
- Concurrency, size and time limits; systemd sandboxing and resource caps.
- Optional: Cloudflare WAF rate limit or Access service token on the hostname.
- Keep yt-dlp current (`yt-dlp -U` runs on each deploy if self-updatable).
