# Deployment

The reader is published at https://taherezm.github.io/aletheia/. Pushes to `main` deploy through `.github/workflows/pages.yml`. GitHub Pages serves the static reader; live notes require a separate server endpoint.

`pnpm run build:pages` exports the reader to `out/` using the `/aletheia` base path. Its route extensions include `.tsx` and `.jsx`, excluding the server-only `.ts` API route. Normal `pnpm run build` retains that API route.

To connect live notes:

1. Host the normal Next.js app on a server, with `OPENAI_API_KEY` and `EXPLANATION_ALLOWED_ORIGIN=https://taherezm.github.io` set there. `OPENAI_MODEL` defaults to `gpt-4.1-mini`.
2. Configure authentication and rate limiting for public use.
3. Set the GitHub repository Actions variable `NEXT_PUBLIC_EXPLANATION_ENDPOINT` to the server's full HTTPS `/api/explain` URL, then rerun the Pages workflow.

Only the endpoint URL is public. Never put the API key in a `NEXT_PUBLIC_` variable or the Pages workflow. Without an endpoint, the reader works and de-jargon reports that notes are not connected. EPUB files remain in the browser.

For local development, run `pnpm install`, copy `.env.example` to `.env.local`, set the server key, and run `pnpm run dev`. Open http://localhost:3000.

Run `pnpm run test` for local browser and endpoint checks. Run `pnpm run test:pages` for desktop and phone checks against the published site, including fonts, front matter, and local EPUB import. `PAGES_URL` can override the published target. Install the test browser with `pnpm exec playwright install chromium`.
