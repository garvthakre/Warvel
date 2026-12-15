# Architecture & Product Decisions

This file records choices made where the Product Requirements Document left implementation details open or ambiguous.

## Phase 0: Scaffold & Design System
- **Router**: `react-router-dom` v6 `BrowserRouter` with two routes (`/` and `/play`) plus a catch-all redirect to `/` so no extra routes exist. `vercel.json` rewrites non-API routes to `/index.html` for direct `/play` loads.
- **Font fallbacks**: Defined `@font-face` metric-adjusted fallback families (`Big Shoulders Display Fallback`, `IBM Plex Sans Fallback`, `IBM Plex Mono Fallback`) alongside `display=swap` Google Fonts to keep cumulative layout shift near zero.
- **WCAG AA contrast pairing**: `--ink` (`#14120F`) is always used for text on `--paper`, `--paper-2`, `--avengers`, and `--doom` surfaces. `--paper` (`#EEE8DA`) or the bright side accent is used on `--avengers-deep` and `--doom-deep`.
- **TypeScript script execution**: Using Node 22 native `--experimental-strip-types` for `scripts/validate-characters.ts` to avoid adding extra runner dependencies.

## Phase 1: Engine & Data
- **Dealing distribution**: `dealMatch` shuffles heroes and villains separately, takes 3 of each, merges and shuffles the remaining pool to pick 2 more, then shuffles the 8 selected cards into 4 pairs. This guarantees O(N) deterministic dealing with at least 3 heroes and 3 villains.
- **Result titles with draws**: If a match ends in a win or loss with 1 or more drawn rounds (e.g., 2-1 or 3-0 win, 1-2 or 0-3 loss) without needing a stat-sum tiebreak, non-sweep wins use `"Comfortable."` and non-0-4 losses use `"You'll live."`.
- **Placeholder dataset**: `src/data/characters.json` contains 12 balanced placeholder entries (6 heroes, 6 villains) with `placeholder: true`. `npm run validate:characters` passes in dev mode and `--prod` fails until the owner replaces `src/data/characters.json` with the real 36-card dataset.

## Phase 2: Landing Page
- **Side emblems**: Built purely geometric inline SVG emblems (pentagon + chevron for Avengers, hexagon + crossed diagonals for Doom) so no official Marvel/Avengers/Doom logos or art are used.
- **Countdown granularity**: Displays `Xd XXh XXm` when >= 1 day remains, and `XXh XXm XXs` on the final day, switching to `"In theaters now"` at or after the configured local midnight target.

## Architecture Override (User-Directed)
- **Next.js + Tailwind CSS frontend (`frontend/`)**: Per user instruction, scaffolded with `create-next-app` (Next.js App Router, TypeScript, Tailwind CSS v4) instead of Vite + plain CSS. All PRD design tokens, typography (`next/font/google`), hard-edged poster styling, and anti-slop rules are preserved in `frontend/src/app/globals.css` and `frontend/src/app/layout.tsx`.
- **Standalone Python backend (`backend/`)**: Per user instruction, built a standalone FastAPI service (`backend/main.py`) talking to Upstash Redis over its REST API (`backend/redis_client.py`), configured with CORS (`ALLOWED_ORIGINS`) and `NEXT_PUBLIC_API_URL` on the frontend so it can be deployed separately from the Vercel frontend.
- **Draft bot turn transition**: After the bot thinking cursor (`900–1400ms`), the bot's pick highlights and slides to its tray (`250ms`), keeping the rival's taunt line visible when the next pair appears so mobile players do not need extra taps.
