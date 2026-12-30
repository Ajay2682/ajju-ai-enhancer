# Ajju AI Enhancer

Premium AI photo enhancer web app — dark black + purple gradient UI, mobile-app layout.

**Features**
- Upload photo (tap, drag & drop, or paste)
- Enhance with an external AI API (`enhanceImageWithAI()` in `app.js`)
- On-device fallback enhancement (2× upscale + sharpen + colour) when no API is connected or the API fails
- Before/after comparison slider
- Download enhanced image in HD, plus Share
- Loading animation with scan effect + progress
- Error handling for wrong file type, oversized photos, API timeout/failure
- Enhance modes: Auto, Portrait, Vivid, Ultra Sharp

**Tech:** HTML, CSS, JavaScript only. No build step.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page structure |
| `styles.css` | Dark premium UI (edit colours in `:root` at the top) |
| `app.js` | All logic. **API settings are in `CONFIG` at the top** |

## Connect your AI API

Open `app.js` and edit `CONFIG`:

```js
const CONFIG = {
  apiEndpoint: "https://your-api.example.com/enhance", // your AI API URL
  apiKey: "",                                          // if your API needs one
  ...
};
```

The API must accept `multipart/form-data` with the photo in the `image` field
(plus `mode` and `scale` fields), and return either:
- the enhanced image directly, or
- JSON like `{ "imageUrl": "https://.../enhanced.jpg" }`

> ⚠️ **Security:** an API key written in frontend JavaScript is visible to
> everyone who opens the site. For a public site, keep the key secret on a
> server — e.g. a Cloudflare Pages Function at `/api/enhance` that reads the
> key from an environment variable — and set `apiEndpoint: "/api/enhance"`.

If `apiEndpoint` is left empty, the app still works fully using on-device
enhancement in the browser. If the API fails and `fallbackToDevice: true`,
it automatically falls back to on-device enhancement and tells the user.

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
