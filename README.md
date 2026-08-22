# AdSpark

A single-purpose web app: upload product photos → get an editable AI-written
ad script → generate a 20/24/30 second vertical (9:16) UGC-style ad video for
TikTok, Instagram Reels, and Facebook.

**This build is 100% free.** No credit card anywhere in the setup - not for
the script writer, not for hosting, not for video generation. Good for
occasional use (a video or two or three a week); see "How the free video
part works" below for the trade-off that makes that possible.

## How it works

1. **Upload** 1-8 photos of your actual product, plus a name/description.
2. **Google's Gemini API** (free forever, no credit card - see setup below)
   writes a scene-by-scene ad script: a hook, a product demo beat, a
   benefit, and a call to action, timed to exactly 20, 24, or 30 seconds,
   split into scenes of 8 seconds or less. Edit any line before continuing.
3. **Video generation.** For each scene you get a ready-to-paste prompt for
   an AI video generator, plus a link to Google's free video tool. Paste it
   in, download the 8-second clip, upload it back into the app - or skip
   the scene entirely. Either way the app finishes the job:
   - Scenes you generated a real clip for: that clip is used, trimmed to
     the scene's exact length and cropped to 9:16.
   - Scenes you skip: the app automatically animates one of your uploaded
     product photos instead (subtle zoom/pan), so nothing is ever missing.
   - Captions from your script are burned into every scene either way.
4. **Download** the finished MP4, sized 1080x1920 to match TikTok / Reels /
   Facebook short-form video specs, at exactly your chosen duration.

## How the free video part works (read this)

Every AI video service that can make a realistic person appear to hold your
exact product - Kling, Runway, Veo, HeyGen, Creatify, all of them - only
offers that behavior for free through their own website, where a human
clicks a button. None of them give free *programmatic* access; API access
is what they charge for. That's true across the entire industry right now,
not a limitation specific to this app.

So this app is built around that reality instead of hiding it: it automates
everything it possibly can for free (the script, the timing, the captions,
the final stitching/export), and for the one piece that has no free API
(the realistic human), it hands you an exact, ready-to-paste prompt and a
link to a free tool, so the manual part takes about a minute per scene
instead of requiring you to write anything yourself.

**Recommended free tool:** [Google Vids](https://vids.new) - sign in with
any Google account, no card required, 10 free Veo 3.1 video generations
per month, each up to 8 seconds, supports both text and image-to-video
(upload your product photo so the clip uses your real product). At 1-3
ad videos a week with ~4 scenes each, you'll comfortably stay inside that
free monthly allowance if you generate real clips for a couple of scenes
per ad (say, the hook and the product close-up) and let the rest fall
back to animated photos.

Other free options if Google Vids ever changes its terms: Kling AI's own
website has a small free daily credit allowance; Pika Labs and CapCut also
have free AI video features. Whatever you use, download the clip and
upload it into the matching scene in Step 2 - the app doesn't care which
tool the clip came from.

## Setup (free, ~2 minutes)

1. Go to https://aistudio.google.com/app/apikey, sign in with any Google
   account, click "Create API key". No credit card needed.
2. Copy `.env.example` to `.env` and paste the key in as `GEMINI_API_KEY`.
3. `npm install && npm start`, then open http://localhost:3000.

The app works even before you set up a key - it uses a placeholder script
so you can try the whole flow first.

Requires Node 18+ and `ffmpeg` on the PATH (already included if you use the
provided Dockerfile).

## Deploy it so you have a live URL (free)

### Render.com (recommended, uses the included `render.yaml`)
1. Push this folder to a new GitHub repo (free).
2. In Render: **New → Blueprint**, point it at your repo. It reads
   `render.yaml` automatically and creates a **free** web service - no
   credit card required for this tier.
3. When prompted, paste in `GEMINI_API_KEY`.
4. Render gives you a public `https://your-app.onrender.com` URL.

One trade-off of the free tier: the service spins down after 15 minutes of
no traffic and takes about a minute to wake back up on your next visit.
For something you open a couple of times a week, that's a non-issue - just
expect the first load after a break to take a bit longer.

### Any Docker host (Fly.io, Railway free trial, a spare machine, etc.)
```bash
docker build -t adspark .
docker run -p 3000:3000 -e GEMINI_API_KEY=your-key-here adspark
```

## Project structure

```
server.js                 Express entry point
src/routes/script.js      POST /api/script/generate  (Gemini, free)
src/routes/video.js       POST /api/video/start, GET status/result (job pipeline)
src/lib/ffmpegAssemble.js ffmpeg: per-scene clip/photo handling, captions, exact-duration export
src/lib/jobs.js           In-memory job tracker
public/                   Frontend wizard (vanilla HTML/CSS/JS)
```

## A note on ad platform policy

Facebook, Instagram, and TikTok all require disclosure when an ad uses a
synthetic/AI-generated person or voice (this is a platform policy, not
just good practice) - check each platform's current AI-content ad policy
before you launch a campaign, since these rules are updated periodically.
