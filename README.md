# Aletheia

A quiet EPUB reader for primary texts in philosophy. Next.js, TypeScript, plain CSS, and epub.js. Fonts and the Aristotle demo are served locally.

Formerly Philos.

[Open Aletheia on GitHub Pages](https://taherezm.github.io/aletheia/)

The Pages site includes the Aristotle reader, local EPUB import, and saved highlights. Live notes require a separately hosted explanation endpoint because GitHub Pages serves static files. Until that endpoint is connected, selecting text and pressing de-jargon shows a discreet unavailable message; reading remains available.

## GitHub Pages deployment

Pushes to `main` deploy automatically through `.github/workflows/pages.yml`. The Pages build exports the `.tsx` reader routes at `/aletheia`, excludes the server-only `.ts` route, and bundles the fonts and demo EPUB. Run `pnpm run build:pages` to produce `out/` locally. Normal `pnpm run build` keeps the server endpoint.

Run `pnpm run test:pages` to check the published site on desktop and phone, including fonts, front matter, and local EPUB import. Set `PAGES_URL` to test a different static preview URL.

To enable notes on Pages, host the normal Next.js app on a server, set its `OPENAI_API_KEY` and `EXPLANATION_ALLOWED_ORIGIN=https://taherezm.github.io`, then set the GitHub repository Actions variable `NEXT_PUBLIC_EXPLANATION_ENDPOINT` to that server's full HTTPS `/api/explain` URL and rerun the Pages workflow. Only the endpoint URL is public; the API key stays on the server. The endpoint must be secured and rate limited before public use.

## Start locally

Requires Node.js 20.9 or newer and pnpm.

```sh
pnpm install
cp .env.example .env.local
pnpm run dev
```

Open [localhost:3000](http://localhost:3000). The bundled book opens at Book I, Chapter I. Contents includes the introduction, front matter, footnotes, and all remaining sections. Open EPUB reads an unencrypted local EPUB (up to 30 MB) into the same reader without uploading it.

## Server environment

Set these in `.env.local`, then restart the server:

| Variable | Purpose |
| --- | --- |
| `OPENAI_API_KEY` | Required for notes. Used only by the server. Never prefix it with `NEXT_PUBLIC_`. |
| `OPENAI_MODEL` | Optional Responses API model. Defaults to `gpt-4.1-mini`. |

The reader works without a key. A note request then shows a quiet error with Retry. There are no canned explanations in the application. The one server endpoint, `POST /api/explain`, calls the OpenAI Responses API with `store: false`, bounded input, and a timeout. It sends the exact selected text, all paragraphs intersected by the actual DOM range, one neighboring paragraph on either side when available, and book/section metadata. It does not send the EPUB, filename, or other saved notes. The endpoint is intended for this local demo; add authentication and rate limiting before exposing it as a public service.

## Reading and notes

- Select with a mouse, native touch selection, or keyboard/caret browsing. With a keyboard selection, Tab focuses **de-jargon**; Enter requests the note. Selecting alone never sends a request.
- Notes sit in the outer margin on wide screens and in a compact bottom sheet on smaller screens. Close or Escape focuses the passage without scrolling it.
- Completed notes are saved in this browser's localStorage, keyed by the book's SHA-256 fingerprint and an EPUB CFI generated from the live selection range. Tap a saved highlight to reopen it. Saved highlights also have keyboard-focusable note markers. Reopening does not request another explanation.
- Imported books remain in memory for the visit. Reopen the same file to recover its saved notes. Browser storage clearing removes notes; unavailable/full storage leaves notes usable for the current visit.
- epub.js reads the archive, navigation, spine, embedded resources, and CFIs. Each spine document is displayed in a script-disabled iframe, with the original text and inline markup preserved. Castoro regular/italic and Hedvig Letters Sans are applied inside the EPUB. CSS Custom Highlights preserve ranges without inserting wrappers into the text. Use a current Chrome, Edge, Firefox, or Safari with the CSS Custom Highlight API.
- The preview hides only the demo's duplicate opening title/book/chapter headings; these labels appear in the surrounding reader. Source paragraphs, emphasis, punctuation, and footnote links are retained.

## Verify and build

```sh
pnpm exec playwright install chromium
pnpm run test
pnpm run typecheck
pnpm run build
pnpm run start
```

Playwright runs desktop (1440 × 1000) and phone (iPhone 13 viewport, touch-enabled Chromium) checks. It covers first-viewport text, EPUB fonts, front matter, footnotes, two-paragraph selections, request context, keyboard activation, note persistence, layout stability, delayed responses, failure/retry, and importing Mill's *On Liberty*. Browser tests intercept the model endpoint with deterministic responses; they do not test live model quality or incur API charges. Screenshots and failed traces are written to `test-results/`.

For a live quality check after adding a key, select “more choice-worthy” in Book I, Chapter I. The note should explain why the rider's purpose gives the bridle maker's work its point, in one to three sentences. Also select an unfamiliar term, an argument across paragraphs, and a passage in the editorial introduction. Check that notes distinguish Aristotle's claims from editorial commentary and acknowledge missing reasoning. The server prompt includes the bridle example as a style and reasoning reference, not a hardcoded response branch.

The scripts use Webpack so they also work with Next.js's WASM compiler fallback on machines where native SWC loading is restricted.

## Bundled sources

- `public/books/nicomachean-ethics.epub`: EPUB3 from [Project Gutenberg, ebook 8438](https://www.gutenberg.org/ebooks/8438), downloaded December 8, 2026. The Gutenberg license and credits remain inside the file. Replace this file with the supplied Aristotle edition when available, and adjust the demo's opening target and duplicate-heading selectors if its navigation differs.
- `tests/fixtures/on-liberty.epub`: EPUB3 from [Project Gutenberg, ebook 34901](https://www.gutenberg.org/ebooks/34901), downloaded December 8, 2026. Used only for import verification.
- Font files from `@fontsource/castoro` and `@fontsource/hedvig-letters-sans`. Their OFL licenses are included in `public/fonts/`.

The earlier sketches in `output/` are retained as found.
