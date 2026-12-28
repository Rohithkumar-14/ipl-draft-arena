# Free static hosting preparation

This Vite app can be built as a static site on Vercel's free tier. `vercel.json` sends shared room links and browser refreshes back through `index.html`, allowing the app to read the room code from the URL.

Configure these two public client settings in the hosting project before a deployment:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

`.env.example` contains placeholders only. The local `.env.local` file remains ignored by Git. Never use a Supabase service-role key in a browser build. Room and player data access must remain protected by database RLS and authenticated RPC permissions.

This repository change only prepares the configuration. It does not publish the website or alter Supabase.
