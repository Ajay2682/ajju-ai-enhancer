# Ajju AI Enhancer

Premium AI photo enhancer web app — dark black + purple gradient UI, mobile-app layout.

**Features**
- Upload photo (tap, drag & drop, or paste)
- Enhance with free AI — AI Horde Real-ESRGAN x4plus (`enhanceImageWithAI()` in `app.js`)
- On-device fallback enhancement (2× upscale + sharpen + colour) if the free AI queue is busy or fails
- Before/after comparison slider
- Download enhanced image in HD, plus Share
- **Download Ajju FM App** card linking to https://ajay2682.github.io/Ajjuxfm/
- **Install App** button (PWA) — installs to the home screen like an APK, no Play Store needed
- Loading animation with scan effect + progress
- Error handling for wrong file type, oversized photos, API timeout/failure
- AI tools: AI Enhance 4x, Face Fix (GFPGAN), Old Photo Restore (Face Fix + 4x), Upscale 2x
- Enhance modes: Auto, Portrait, Vivid, Ultra Sharp
- Adjust sliders (brightness / contrast / saturation) with live preview
- Rotate left/right and flip before enhancing
- Download format choice: JPG, PNG or WEBP
- "Try a sample" photo for instant testing

**Tech:** HTML, CSS, JavaScript only. No build step.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page structure |
| `styles.css` | Dark premium UI (edit colours in `:root` at the top) |
| `app.js` | All logic. **API settings are in `CONFIG` at the top** |
| `manifest.webmanifest`, `sw.js`, `icons/` | PWA install support (Install App button) |

## Free AI API (already connected)

The app uses the **AI Horde** free community AI network with the
**Real-ESRGAN x4plus** upscaler model — no bill, no card, no signup.
`app.js` uses AI Horde's public anonymous key (`0000000000`), which is
safe in frontend code. Anonymous requests get the lowest queue priority,
so enhancement can sometimes take a while; if the free queue is busy or
fails, the app automatically falls back to on-device enhancement.

For faster queue priority, register free at
<https://aihorde.net/register> and replace `hordeApiKey` in the `CONFIG`
at the top of `app.js` with your own key.

Note: photos are processed by a volunteer worker on the AI Horde network.

## Run locally

Just open `index.html` in a browser, or serve the folder:

```bash
npx serve .
# or
python3 -m http.server 8000
```

## Deploy: GitHub → Cloudflare Pages (pages.dev)

1. Create a new GitHub repository, e.g. `ajju-ai-enhancer`.
2. Push this folder to it:
   ```bash
   git init
   git add .
   git commit -m "Ajju AI Enhancer"
   git branch -M main
   git remote add origin https://github.com/<your-username>/ajju-ai-enhancer.git
   git push -u origin main
   ```
3. Go to [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
4. Select the `ajju-ai-enhancer` repository.
5. Build settings:
   - **Framework preset:** None
   - **Build command:** *(leave empty)*
   - **Build output directory:** `/`
6. Click **Save and Deploy**. Your site goes live at:
   `https://ajju-ai-enhancer.pages.dev`
   (name depends on the project name you choose in Cloudflare).

Every future `git push` to `main` auto-deploys a new version.

## Customise

- Colours: CSS variables in `:root` at the top of `styles.css`
- App name / text: `index.html`
- Max upload size, API timeout, fallback behaviour: `CONFIG` in `app.js`
- Enhance mode strength: `MODES` in `app.js`
