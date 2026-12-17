# Cloud UYM deployment

The Astro frontend runs as a standalone Node.js application. Supabase PostgreSQL, Auth, Storage, Realtime, RPC, and Edge Functions remain on Supabase Cloud. The WhatsApp gateway remains a separate service and is not part of this Astro deployment.

## Node.js panel settings

- **Application directory:** `sikantin-astro`
- **Node.js version:** 22.x
- **Build command:** `npm install && npm run build`
- **Start command:** `npm start` (runs `node ./dist/server/entry.mjs`)
- **Domain:** `https://sikantin.cloud.uym.ac.id`

Configure these environment variables in the Cloud UYM panel:

| Variable | Value |
| --- | --- |
| `PUBLIC_SUPABASE_URL` | Supabase project URL |
| `PUBLIC_SUPABASE_ANON_KEY` | Supabase publishable/anon key |

These are the only environment variables used by the Astro frontend. Do not add a Supabase service-role key or WhatsApp gateway credentials to the Astro app. Configure gateway credentials only on the separate gateway server.

Deploy from the Git repository or upload the app source. Ensure the build command runs before starting the process so `dist/server/entry.mjs` and `dist/client/` exist.

## Local standalone smoke test

```powershell
cd sikantin-astro
npm install
npm run build
npm start
```

Open `http://localhost:4321/` and confirm the landing page loads. The same standalone process serves assets generated under `dist/client/`.
