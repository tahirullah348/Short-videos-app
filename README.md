# AdSpark

A single-purpose web app: upload product photos → get an editable AI-written
ad script → generate a 20/24/30 second vertical (9:16) UGC-style ad video for
TikTok, Instagram Reels, and Facebook - with real spoken narration in Urdu
or English.

**This build is 100% free.** No credit card anywhere in the setup - not for
the script writer, not for hosting, not for the narration. Good for
occasional use (a video or two or three a week).

## How it works

1. **Upload** 1-8 photos of your actual product, plus a name/description,
   and pick your voiceover language (Urdu by default) and voice.
2. **Google's Gemini API** (free forever, no credit card - see setup below)
   writes a fixed 3-part script:
   - an **8-second opening** with a real person (a hook),
   - a **middle section** of any length that shows only your real product
     photos - never an AI-generated person "using" your product, since AI
     video can't reliably keep a product's exact appearance consistent,
   - an **8-second closing** with a real person (a call to action).

   Voiceover lines are written in your chosen language. Edit any line
   before continuing.
3. **Person scenes (opening/closing):** the app gives you a ready-to-paste
   prompt for [Google Flow](https://labs.google/fx/tools/flow) (your Google
   AI Plus subscription covers this). Generate the 8-second clip, download
   it, and upload it back into that scene. Skip it and the scene
   automatically falls back to a narrated product photo instead, so the
   video always finishes either way. You can upload a photo or a video for
   these scenes, in any common format - the app detects which one you gave
   it.
4. **Middle product section:** by default the app automatically cycles
   through your uploaded product photos here, each shown full-frame in a
   "best fit" layout - the whole photo, never cropped or cut off, centered
   over a softly blurred zoomed copy of itself so there are no black bars -
   with a gentle zoom and real spoken narration. You can also assign a
   specific photo to a specific scene if you want control over the order.
5. **Narration**, for every scene that doesn't have its own uploaded clip
   with sound, is generated automatically and for free (see below) -
   no API key, no account, nothing to configure.
6. **Download** the finished MP4 at 720x1280 (9:16), sized for TikTok /
   Reels / Facebook short-form video. The final length matches your chosen
   duration as closely as possible, but the app never cuts narration off
   mid-sentence - if real speech needs a little more time than the script
   guessed, that scene (and so the final video) runs a bit longer instead.

## Free narration (the main new feature)

No key, no account, no card, ever - narration works out of the box:

1. **Microsoft Edge's free neural voices** are tried first (natural-
   sounding). Confirmed Urdu voices: `ur-PK-UzmaNeural` (female) and
   `ur-PK-AsadNeural` (male). This is a free but unofficial/reverse-
   engineered service, not a guaranteed API - it can occasionally be
   unreachable depending on where the app is hosted (some cloud providers'
   IP ranges get rate-limited or blocked by Microsoft's abuse detection).
2. If that happens, the app **automatically falls back to eSpeak-NG**
   (fully offline, always available, a bit more robotic-sounding), so
   narration is never silently dropped - your video always has a voice,
   even if the higher-quality option is unreachable on a given host.

Both are installed automatically by the Dockerfile - nothing to configure,
and nothing that can ever start charging you.

## How the person-clip part works (read this)

Every AI video service that can make a realistic person appear on camera -
Kling, Runway, Veo, HeyGen, Google Flow, all of them - only offers that for
free (or as part of a subscription you already pay for) through their own
website, where a human clicks a button; free *programmatic* API access
generally doesn't exist. That's true across the industry, not a limitation
specific to this app.

So this app automates everything it possibly can (the script, the timing,
the narration, the captions, the final stitching/export, the product-photo
framing), and for the two short person moments - the opening hook and
closing call to action - it hands you an exact, ready-to-paste prompt for
[Google Flow](https://labs.google/fx/tools/flow), so the manual part takes
about a minute per scene. The middle of the video never needs a person at
all - it's just your real product, shown clearly and narrated.

## Setup (free, ~2 minutes)

1. Go to https://aistudio.google.com/app/apikey, sign in with any Google
   account, click "Create API key". No credit card needed.
2. Copy `.env.example` to `.env` and paste the key in as `GEMINI_API_KEY`.
3. `npm install && npm start`, then open http://localhost:3000.

The app works even before you set up a key - it uses a placeholder script
so you can try the whole flow first.

Requires Node 18+, `ffmpeg`, `espeak-ng`, and the `fonts-noto-core` package
(for rendering Urdu captions) on the PATH - all already included if you use
the provided Dockerfile.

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
expect the first load after a break to take a bit longer. The build will
also take a little longer than before since it now installs `espeak-ng`
and font packages in addition to `ffmpeg`.

### Any Docker host (Fly.io, Railway free trial, a spare machine, etc.)
```bash
docker build -t adspark .
docker run -p 3000:3000 -e GEMINI_API_KEY=your-key-here adspark
```

## Project structure

```
server.js                 Express entry point
src/routes/script.js      POST /api/script/generate  (Gemini, free) - fixed 3-part script structure
src/routes/video.js       POST /api/video/start, GET status/result (job pipeline)
src/lib/ffmpegAssemble.js ffmpeg: best-fit photo framing, real-clip handling, captions, variable-duration export
src/lib/tts.js            Free narration: Edge neural voices, eSpeak-NG offline fallback
src/lib/jobs.js           In-memory job tracker
public/                   Frontend wizard (vanilla HTML/CSS/JS)
```

## A note on ad platform policy

Facebook, Instagram, and TikTok all require disclosure when an ad uses a
synthetic/AI-generated person or voice (this is a platform policy, not
just good practice) - check each platform's current AI-content ad policy
before you launch a campaign, since these rules are updated periodically.
