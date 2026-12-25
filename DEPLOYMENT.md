# LegalSaathi Deployment Guide

## 1. GitHub Repository
1. Push this project to a GitHub repository named `legalsaathi`.
2. Ensure `.env` and any local secrets remain untracked (`.gitignore` handles this).

## 2. Cloudflare Worker (`worker.js`)
The Worker handles `POST /api/analyze`, `POST /api/followup`, and `GET /api/health` while keeping `GEMINI_API_KEY` strictly on the server side.

```bash
npm install -g wrangler
wrangler login
wrangler secret put GEMINI_API_KEY
wrangler deploy
```

Copy your deployed Worker URL (for example `https://legalsaathi-api.<account>.workers.dev`).

To route `/api/*` on the same domain with Cloudflare Pages, configure a Worker Route in Cloudflare Dashboard:
- Route: `yourdomain.com/api/*`
- Worker: `legalsaathi-api`

(Alternatively, set `VITE_API_BASE_URL` in Cloudflare Pages environment variables to your Worker URL.)

## 3. Cloudflare Pages (Frontend)
1. In Cloudflare Dashboard, go to **Workers & Pages > Create > Pages > Connect to Git**.
2. Select the `legalsaathi` repository.
3. Configure build settings:
   - Framework preset: `Vite`
   - Build command: `npm run build`
   - Build output directory: `dist`
4. Deploy and confirm the `*.pages.dev` preview URL works end-to-end.

## 4. Custom Domain via Hostinger DNS
1. Add your custom domain in Cloudflare Pages (**Custom domains**) and note the required DNS target.
2. In Hostinger **DNS / Nameservers**:
   - Point your A / CNAME records as instructed by Cloudflare (or switch nameservers to Cloudflare for full proxy, SSL, and `/api/*` Worker routing).
   - Enable the Cloudflare orange-cloud proxy after the preview domain verifies cleanly.
3. Update `ALLOWED_ORIGIN` in `wrangler.toml` to your final domain (for example `https://legalsaathi.in`) and redeploy the Worker.
