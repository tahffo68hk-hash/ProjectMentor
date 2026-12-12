# ProjectMentor

Desktop app that interviews a student innovation team and recommends project directions that fit that team.

The home screen says:

> 我是你的 AI 创新创业导师。我不会直接帮你写商业计划书。我会先了解你的团队，然后推荐真正适合你们的项目方向。

**Status: work in progress.** By default the app runs fully offline in a labelled demo mode: interview replies and project directions come from local keyword rules, not from a language model. An opt-in live mode sends the same requests to an OpenAI-compatible endpoint.

## Run

You need Node.js and npm. The committed lockfiles are `package-lock.json` (repo root and `frontend/`). Electron opens a window; in development that window loads the Next.js app at `http://localhost:3000`.

### npm

```bash
npm install
npm install --prefix frontend
npm run desktop:dev
```

### pnpm

```bash
pnpm install
pnpm install --dir frontend
pnpm run desktop:dev
```

`desktop:dev` runs `npm --prefix frontend run dev`, waits until `http://localhost:3000` responds, then starts Electron with `electron-forge start`. Keep npm on your `PATH` when you launch that script with pnpm.

### Package

```bash
npm run desktop:package
```

That builds the Next.js static export and runs `electron-forge package`. `npm run desktop:make` uses the same frontend build, then `electron-forge make` (Squirrel).

## Screens

- **Home** (`/`): short introduction and a link to start the interview.
- **Interview** (`/chat`): chat, a pending profile card (edit, move, or delete items, then confirm), and a team profile stored in `localStorage` under `projectmentor.teamProfile`.
- **Recommendations** (`/recommendations`): three direction cards. You can expand a card and save a choice under `projectmentor.selectedProject`.

The interview page links to recommendations after the profile has members and majors, skills, interests, a competition or target award, and a resource or time-and-budget entry.

Profile sections: members and majors, skills, interests, competitions, resources, time and budget, target awards.

## Mock and live modes

The renderer never calls a model directly. It sends requests over Electron IPC; the main process (`electron/ipc.ts`) picks a mode once at startup from its environment (`shared/ai/config.ts`) and runs the providers in `shared/ai/`.

| | Mock (default) | Live (opt-in) |
| --- | --- | --- |
| Enabled when | `AI_MOCK_MODE` is anything other than `false`, including unset | `AI_MOCK_MODE=false` and both `AI_BASE_URL` and `AI_MODEL` are set |
| Interview replies | Keyword rules in `shared/interviewFallback.ts` | `POST {AI_BASE_URL}/chat/completions` |
| Recommendations | Three templated directions from `shared/recommendationFallback.ts` | Same endpoint, JSON validated before display |
| Network | None | Only the configured endpoint |
| UI label | Amber "演示模式：本地规则模拟，非模型输出" badge; replies tagged "本地规则" | Green "在线模型：&lt;model&gt;" badge; replies tagged "模型生成" |

If a live request still fails after the retries described below, that request falls back to the local rules. Causes include an HTTP error, a non-JSON reply, a reply cut off at `max_tokens`, or a reply that fails validation. The reply is then tagged "本地规则" and the UI shows the reason, including how many attempts were made. The API key stays in the main process and is never sent to the renderer or written to logs.

### Configuring live mode

Copy `.env.example` to `.env` and fill it in. The Electron main process reads it at startup:

- `npm run desktop:dev` reads `<repo>/.env`.
- A packaged app reads `<userData>/.env`, for example `~/.config/projectmentor-desktop/.env` on Linux.

Only `AI_*` keys are applied, and variables already set in the shell take precedence over the file. At startup the main process logs which variable *names* it loaded and which mode it chose. `.env` is git-ignored.

`AI_API_KEY` is optional, so a local OpenAI-compatible server works without a paid key. Shell variables work too:

```bash
AI_MOCK_MODE=false AI_BASE_URL=http://localhost:11434/v1 AI_MODEL=qwen2.5 npm run desktop:dev
```

### Limits in live mode

| Setting | Default | What it bounds |
| --- | --- | --- |
| `AI_TIMEOUT_MS` | 30000 | One attempt, including reading the response body |
| `AI_TOTAL_TIMEOUT_MS` | 60000 | All attempts plus backoff for one request |
| `AI_MAX_RETRIES` | 2 (max 5) | Extra attempts after a transient failure |
| `AI_MAX_RESPONSE_BYTES` | 1000000 | Response size; reading stops once it is exceeded |
| `AI_MAX_TOKENS` | 1024 interview, 4096 recommendations | `max_tokens` sent with each request |

Retries happen only for timeouts, HTTP 429, HTTP 5xx, and dropped connections. They use exponential backoff (500 ms, then 1 s, and so on), honour `Retry-After` when it fits in the time budget, and never wait longer than 10 s. Permanent failures are not retried: other 4xx responses, a refused connection or unknown host, malformed or truncated model output, and responses over the size cap. With the defaults, a request takes at most 60 s.

While a live request is in flight, the loading line says which attempt it is, for example "正在请求模型（第 1/3 次）。", and before a retry it says why the last attempt failed and how long it will wait. **取消** aborts that request. A cancelled turn is not filled in with a local-rules reply, and it is not labelled as model output. The user's own message stays in the chat.

Running only the Next.js dev server in a browser (no Electron) always uses mock mode.

## Tests

```bash
npm test          # Vitest: mock/live switch, providers, retries/timeouts/caps, .env loading, IPC handlers, offline flow
npm run typecheck # electron/, shared/, tests/, e2e/
npm --prefix frontend run typecheck
npm --prefix frontend run lint
```

The live-mode tests use a stubbed `fetch` and a local HTTP server that speaks the `/chat/completions` format. The local server also simulates a body that stalls after the headers, a 503 followed by success, and malformed output. They never call a real model.

Desktop end-to-end tests drive the packaged Electron app with Playwright against a local stub server. The cases are:

- mock mode with an endpoint configured but `AI_MOCK_MODE` unset;
- live mode;
- live mode with the endpoint down;
- a 503 that succeeds on retry, including the on-screen "后重试" line;
- a hung endpoint (timeout, then fallback);
- cancelling a hung interview, which must not add a local-rules reply;
- cancelling recommendations, which must not show the local example cards;
- malformed model output (fallback, no retry);
- settings loaded from `<userData>/.env`.

```bash
npm run desktop:package
npm run test:e2e   # on a headless Linux box: xvfb-run --auto-servernum npm run test:e2e
```

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`. One job runs the checks above and the static renderer build. A second job packages the desktop app and runs the end-to-end tests under `xvfb-run`.

## What works offline, what needs a key, what is unfinished

- **Works offline:** the whole interview → confirm profile → three recommendations flow, in mock mode, including the packaged desktop app.
- **Needs an endpoint:** model-written interview replies and recommendations. Hosted providers need `AI_API_KEY`; local servers such as Ollama or LM Studio do not. The live path is covered by tests against a local stub, not against a hosted model, so prompt quality with a real model is unverified.
- **Unfinished:**
  - Mock replies are keyword matching (`shared/teamProfile.ts`) and the three mock directions come from a small set of templates. They show the flow, not mentoring quality.
  - Live mode waits for the full reply; there is no streaming. `max_tokens` caps each request, but there is no running token or cost budget across a session, and a retried request can use up to `1 + AI_MAX_RETRIES` times the tokens. Cancelling stops the wait; it does not refund tokens a provider already spent.
  - Mode is chosen from `.env` or environment variables at launch; changing it needs a restart, and there is no in-app settings screen.
  - Saving a chosen direction only writes `localStorage`. There is no follow-up screen.
  - End-to-end tests run on Linux only (CI uses Ubuntu); the Windows Squirrel installer from `desktop:make` is not tested.

## Other files in this repo

`tools/course-monitor/` is a separate Tampermonkey userscript for a course-selection page. It is outside the desktop app. Install notes are in `tools/course-monitor/README.md`.
