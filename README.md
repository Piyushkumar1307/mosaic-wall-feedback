# Mosaic Feedback Wall

A two-page live feedback system for kiosk + display setups:

- **`/`** — Type and send feedback
- **`/wall`** — Live wall with instant updates (no database)

## Stack

- Next.js 16 (App Router)
- In-memory store with instant SSE push
- No database required

## Setup

```bash
npm install
npm run dev
```

Open:

- Submit: [http://localhost:3000](http://localhost:3000)
- Wall: [http://localhost:3000/wall](http://localhost:3000/wall)

Keep `/wall` open on the display, submit from `/` on the kiosk — typed feedback appears instantly.

## How it works

- Up to **30 feedback messages** on the wall at once (5×6 grid)
- New submissions **replace the oldest slot** when full
- Wall updates via **Server-Sent Events** pushed immediately on submit (no polling)

## Cloudinary storage and fallback accounts

Doodles are stored in Cloudinary. Configure a primary account in `.env.local`:

```bash
CLOUDINARY_CLOUD_NAME=your-primary-cloud
CLOUDINARY_API_KEY=your-primary-key
CLOUDINARY_API_SECRET=your-primary-secret
```

To keep accepting feedback when the primary account reaches a quota or rate limit,
add one or more complete fallback accounts. They are attempted in numeric order:

```bash
CLOUDINARY_FALLBACK_1_CLOUD_NAME=your-fallback-cloud
CLOUDINARY_FALLBACK_1_API_KEY=your-fallback-key
CLOUDINARY_FALLBACK_1_API_SECRET=your-fallback-secret
```

The wall reads from every configured account, so feedback uploaded before and after
the switch remain visible. Do not expose these variables to the browser or prefix
them with `NEXT_PUBLIC_`.

## Deploy

Deploy to [Render](https://render.com) or any Node host with `npm run build && npm run start`.
Set the Cloudinary environment variables in the host's secret/environment settings.
