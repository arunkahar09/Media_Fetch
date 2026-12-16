# Media Fetch fixes

## What was wrong

1. YouTube: Docker image had Node but no Deno, and yt-dlp was not told to use Node. Current yt-dlp needs an external JS runtime for full YouTube extraction.
2. Profile pages only returned the first 12 items and had no pagination/load-more flow.
3. Instagram/Facebook direct HTML/API requests did not use server cookies; only yt-dlp did. One global cookie/proxy was also used for every platform.
4. Carousel/multi-media posts kept only the first entry/video.
5. Quality tiers only went down from 480p; 1440/1080/720/540/240 options were missing when the source was higher.
6. Some providers guessed 720p/HD without checking real dimensions.
7. Only the best audio bitrate was returned.
8. Inspect API exposed raw CDN download URLs to the browser.

## Code changes in this patch

- Docker installs Deno; code also passes `--js-runtimes node:<node path>` to yt-dlp.
- Per-platform server env vars: `YOUTUBE_`, `INSTAGRAM_`, `FACEBOOK_`, `TIKTOK_`, `X_`, `SNAPCHAT_` + `COOKIES_BASE64` / `PROXY`. Generic `YTDLP_*` remains fallback.
- Cookie files are written with mode `0600`; direct Instagram/Facebook fetches send only that platform's cookies.
- Profile API accepts `offset` and `limit` (max 50). Frontend shows **Load more posts** and appends pages.
- Instagram profile falls back to yt-dlp playlist extraction, which can use Instagram cookies/proxy and pagination.
- Carousel/multi-media returns `kind: "collection"` with every item and its own formats.
- Quality options: real source qualities plus 2160/1440/1080/720/540/480/360/240/144/80 downgrade tiers below the source. Lower tiers are transcoded with ffmpeg, so they take longer and use server CPU.
- Video-only HD streams are merged with best audio; MP3 plus every distinct audio bitrate are returned.
- Facebook/Snapchat/Direct/Instagram embed dimensions are probed with ffprobe instead of guessed.
- Browser receives format IDs/metadata, not raw CDN URLs.

## Render environment you must set

Use separate secondary accounts only. Export Netscape `cookies.txt`, base64-encode the whole file, and set values only in Render Environment. Never commit cookies or paste them in chat/GitHub.

```text
YOUTUBE_COOKIES_BASE64=...
INSTAGRAM_COOKIES_BASE64=...
FACEBOOK_COOKIES_BASE64=...
TIKTOK_COOKIES_BASE64=...
X_COOKIES_BASE64=...
```

Add a proxy only if the platform still blocks Render's IP:

```text
YOUTUBE_PROXY=http://user:pass@host:port
INSTAGRAM_PROXY=http://user:pass@host:port
```

## Honest limits

- Code alone cannot make a blocked datacenter IP trusted. If YouTube/Instagram still returns bot-check/login-required after Deno + cookies, a residential/mobile proxy or a different backend host is required.
- Private accounts, deleted posts, DRM/paid content, age/login-restricted content without a valid secondary-account session, and content the platform does not expose cannot be fetched.
- Snapchat/Facebook may still not expose a complete profile grid to the server; direct public video/Reel/Spotlight links are the reliable path.
- "All posts" means paginated loading until the platform stops returning items. Loading thousands in one request would time out and trigger rate limits.
- A quality higher than the source cannot be created; only source quality and lower transcoded qualities are real.

## Verify after deploy

Test: YouTube video, Shorts, youtu.be, channel; Instagram Reel, photo, carousel, profile + Load more; Facebook Reel/video/page; TikTok video/profile + Load more; X post/profile + Load more; Snapchat Spotlight/profile; direct MP4. For each video download check video stream, audio stream, selected dimensions, MP3, thumbnail/image.
