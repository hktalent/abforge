# AbForge · Abs Coach

> A self-hostable, end-to-end "build your abs" app: an 8-week periodized plan, follow-along coaching, real-time camera form correction with per-rep scoring, streaks, stats and badges.
> Multi-user with accounts: anyone can sign up and gets their own private plan, logs and stats. Camera frames are processed in the browser with MediaPipe Pose and never uploaded.

**Live demo:** <https://abs.51pwn.com/> — register a free account and start your own 8-week plan.

[中文](./README.zh-CN.md) · [MIT License](./LICENSE)

![Today view](./docs/screenshots/01-today.png)

## Features

| Module | What it does |
| --- | --- |
| 📅 8-week periodized plan | Four phases (base adaptation → volume → intensity → peak/taper), 3 levels (beginner / intermediate / advanced), 3 / 4 / 5 sessions per week. Automatic **weekly review**: low completion rolls back and cuts volume (×0.85), low average form score trims volume (×0.85), perfect attendance with high scores adds volume (×1.15) |
| 🗓 Today | Today's session or rest-day advice, next training preview, check-in progress, body-weight / waist log, daily tips |
| 🧑‍🏫 Follow-along coach | Plan or free mix: animated stick-figure demo at the target tempo, tick sounds, spoken cues, rest countdown, summary & check-in. You can also paste your own workout video URL |
| 📷 Camera form check | In-browser MediaPipe Pose (33 landmarks): live skeleton overlay, automatic rep / hold counting, joint-angle based form checks, **every rep scored out of 100**, instant visual + spoken correction |
| 📊 Data | Streaks, 12-week heatmap, form-score trend, weekly volume, per-exercise leaderboard, weight / waist curves, 12 badges, history |
| 🌐 English / 中文 | One-tap `EN / 中` switch in the top bar: UI, exercise library, form cues, voice prompts, plan, weekly reviews and badges are all bilingual; first visit follows the browser language and the choice is remembered |
| 👤 Accounts & private data | Sign up / sign in with username + password (PBKDF2-SHA256). Every user has their own plan, sessions, measurements and stats — fully isolated by `user_id`. Change password, sign out, 30-day bearer tokens |
| 🛡 Admin console | Administrators (set via `ABFORGE_ADMINS`) get **User management**: see every registered user's account info and training summary (never passwords), reset a user's password (revokes their sessions), or delete an account together with all its data |
| 📌 Always-visible chrome | Fixed header and fixed footer; the footer is the shared site-wide links bar generated from `site-links/links.json` (one place to maintain links across all my sites) |
| 🗄 Self-contained SQLite | Zero config; data lives in the Docker volume `abforge-data` |

| Plan | Coach | Camera | Data |
| --- | --- | --- | --- |
| ![](./docs/screenshots/02-plan.png) | ![](./docs/screenshots/03-coach.png) | ![](./docs/screenshots/05-camera.png) | ![](./docs/screenshots/04-data.png) |

## Quick start (Docker)

```bash
cd abforge
# 1) First run only: download browser-side pose assets (~45 MB, MediaPipe tasks-vision + models)
#    Output goes to static/vendor/mediapipe/ which is git-ignored
bash scripts/fetch-assets.sh

# 2) Build and start
docker compose up -d --build

# 3) Open, then sign up an account (first visit shows the login / sign-up page)
open http://127.0.0.1:8788
```

- The port binds to `127.0.0.1:8788` only. The database is `/data/abforge.db` inside the `abforge-data` volume.
- Reset all data: `docker compose down -v && docker compose up -d`.
- Camera access needs a secure context: `localhost` / `127.0.0.1` work out of the box. From another device over LAN, use HTTPS or add the origin to Chrome's `chrome://flags/#unsafely-treat-insecure-origin-as-secure`.
- The first camera session fetches ~15 MB of WASM + model (cached afterwards). On older machines switch to the "lite" model in the setup card.

Without Docker:

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
bash scripts/fetch-assets.sh
ABFORGE_DB=./data/abforge.db uvicorn app.main:app --port 8788
```

## Accounts & privacy

- **Sign up** on the first screen (username 3–32 chars: letters, digits, `_ . -`; password ≥ 6 chars). Sign-in is required before any plan or log can be read or written.
- The server issues a random bearer token (30 days). The browser keeps it in `localStorage` (`abforge_token`) and sends `Authorization: Bearer <token>` on every request; any `401` drops you back to the sign-in screen.
- Passwords are stored only as salted PBKDF2-HMAC-SHA256 hashes (200 000 iterations). Signing out revokes the current token; changing the password revokes all other sessions of that account.
- Failed logins are throttled (12 failures per username+IP within 10 minutes → HTTP 429).
- Data model: `profiles`, `programs`, `sessions`, `measurements` all carry `user_id`; every query filters by the authenticated user, so accounts cannot see each other's data.
- Upgrading from the earlier single-user build: old tables (no `user_id` column) are renamed to `*_legacy` on startup and a clean multi-user schema is created — register a new account after upgrading.
- Public deployment: put the app behind HTTPS (e.g. a Cloudflare Tunnel). Camera access requires a secure context, so `https://` is mandatory for remote users.

### Administrators

- Admin usernames come from the `ABFORGE_ADMINS` environment variable (comma-separated, case-insensitive; `docker-compose.yml` ships with `ABFORGE_ADMINS=xxyxx`). Names already registered are promoted at startup; names that register later become admins on sign-up.
- An admin sees **My account → Admin console** (`#/admin`): every account with ID, join time, goal (level · days/week), current plan, completed/total sessions, total reps, last workout, measurement count and active device count. Password hashes and tokens are never returned.
- **Reset password**: sets a new password (≥ 6 chars) and revokes all tokens of that user, so their devices are signed out and must use the new password. Training data is untouched.
- **Delete account**: removes the user and all of their profile / programs / sessions / measurements / tokens. Admins cannot delete their own account here (use another admin), and the action is irreversible.
- Non-admins calling `/api/admin/*` get `403`; the UI hides the admin entry and shows a "Admin permission required" card if they open `#/admin` directly.

| Admin console | Login |
| --- | --- |
| ![](./docs/screenshots/09-admin.png) | ![](./docs/screenshots/08-login.png) |

## How to use

0. **Sign in / sign up** → you land on Today with your own empty account.
1. **Plan** → pick level, sessions per week, start date → generate the 8-week plan.
2. **Today** → see whether today is a training day; jump straight into the coach or the camera.
3. **Coach** (no camera): follow the animated tempo and voice prompts; rest between sets is automatic. No form scoring here.
4. **Camera** (scoring + correction):
   - Pick an exercise, position the camera, tap start, then tap "I'm ready" once your whole body is in frame.
   - Side view, phone on the floor 2–3 m away, head to feet fully visible.
   - Top-left: exercise / set and rep count (seconds for plank). Top-right: form score. Bottom-left: current joint angle. Bottom-right: form cue. Skeleton color follows the score (green ≥85 / amber ≥70 / red <70).
   - A set ends automatically and goes to rest; after the last set (or "End & summarize") you get a report with overall score, grade, per-set reps/duration/score and the top things to fix — save it to today's check-in in one tap.

## Bilingual (English / 中文)

- Tap `EN` / `中` in the top bar to switch instantly, no reload. On first visit the language follows the browser (`zh-*` → Chinese, anything else → English) and is stored in `localStorage`.
- After switching, `/api/meta`, `/api/today`, `/api/plan/active`, `/api/sessions`, `/api/stats` return localized text based on the `X-Lang: en|zh` request header (or `?lang=en`): exercise names, cues and mistakes, camera penalty messages, plan titles and notes, weekly-review decisions, badge names/descriptions and error messages.
- The database always stores the Chinese source text plus structured review fields (`code / week / done / scheduled / avg`); English review text is regenerated at response time, so history stays correct in both languages.
- Coach voice prompts follow the UI language (`zh-CN` / `en-US`).
- Known limitation: per-set "cues" saved inside a session keep the language they were recorded in.

English screenshots:

| Today | Stats |
| --- | --- |
| ![](./docs/screenshots/06-en-today.png) | ![](./docs/screenshots/07-en-data.png) |

## Scoring

Every rep (every set for holds) starts at 100 and loses points per violation, floored at 0:

| Penalty | Applies to | Rule | Points |
| --- | --- | --- | --- |
| Range of motion `rom` | crunch, sit-up, leg raise, mountain climber | peak joint angle short of target (linear past tolerance) | crunch −2.6/° (max 45); sit-up −2.2/° (max 40); leg raise −2.0/° (max 45); mountain climber −2.2/° (max 40) |
| Too fast `tempo` | same | rep faster than minimum duration | crunch <1.4 s −15; sit-up <1.8 s −15; leg raise <1.6 s −15; mountain climber <0.3 s per side −12 |
| Hip lift `hipLift` | crunch | hip rises > 12% of torso length above the start position | −18 |
| Bent knees `auxAngleAtPeak` | leg raise | knee angle < 140° at the top | −12 |
| Sagging / piking hips `plankLine` | mountain climber, plank | shoulder-hip-ankle line deviates from 180° beyond tolerance | climber: 14° tol, −1.4/° (max 20); plank: 9° tol, −1.8/° (per-frame floor 20) |
| Bent knees `aux` | plank | knee angle < 150° | −12 per frame |
| Left/right imbalance `imbalance` | mountain climber | after ≥4 reps, side difference > 35% | −10 |

- **Rep score** = 100 − penalties. **Set score** = mean of rep scores (plank is time-weighted over the hold). **Exercise score** = mean of sets. **Overall score** = mean of exercises.
- Grades: S ≥ 95, A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60, otherwise F.
- All thresholds are heuristics on 2D joint angles and depend on camera height and angle. They live in the `analyzer` block of each exercise in `app/exercises.py`; tune them against your own setup.
- Angle definitions: crunch / sit-up / leg raise use the shoulder-hip-knee angle (crunch: ≤62° up, ≥85° down; sit-up: ≤70° / ≥118°; leg raise: ≤105° / ≥160°); mountain climber uses the hip-knee-ankle angle per side (≤98° knee driven in, ≥142° extended); plank uses the shoulder-hip-ankle angle, closer to 180° is better.

## Periodized plan & weekly review

- 8 weeks = base adaptation (1–2) + volume (3–4) + intensity (5–6, 3-1-1 slow eccentric) + peak (7) + taper & test (8, includes a plank hold test).
- 3 / 4 / 5 sessions per week; days before the start date are skipped.
- When a week ends, a review runs automatically (or tap "Weekly review" on the plan page):
  - completion < 50% → roll back to consolidation, volume ×0.85;
  - average form score < 72 → trim and polish, volume ×0.85;
  - perfect attendance and average ≥ 85 → add volume ×1.15;
  - otherwise keep progressing; exercises averaging < 75 are flagged as weak points and prioritised next phase.

## Exercise library

| Exercise | Type | Target |
| --- | --- | --- |
| Crunch | reps | upper rectus abdominis |
| Sit-up | reps | rectus abdominis, hip flexors |
| Leg raise | reps | lower abs |
| Mountain climber | reps (alternating) | transverse abdominis, conditioning |
| Plank | hold (seconds) | overall core endurance |

Each comes with Chinese coaching cues, common mistakes and camera placement notes in `app/exercises.py`.

## Project layout

```
abforge/
├── app/                    # FastAPI backend (stdlib sqlite3, no ORM)
│   ├── main.py             # API + static assets
│   ├── exercises.py        # exercise library + camera analyzer thresholds
│   ├── plans.py            # 8-week schedule builder + weekly review
│   ├── scoring.py          # grades, aggregation, streaks, badges
│   ├── i18n.py             # language normalisation helpers (zh default / en)
│   ├── auth.py             # password hashing (PBKDF2), username rules, login throttle
│   └── db.py               # SQLite access, all queries scoped by user_id
├── static/                 # vanilla ES module frontend (no build step)
│   ├── index.html
│   ├── css/app.css
│   ├── js/i18n.js          # bilingual dictionary + t() (zh source string as key)
│   ├── js/analyzers.js     # rep / alternating / hold analyzers + scoring (shared with Node tests)
│   ├── js/figure.js        # stick-figure demo animation
│   ├── js/voice.js         # speech cues (speechSynthesis) + beeps (WebAudio)
│   ├── js/api.js           # fetch wrapper: X-Lang + Bearer token, 401 handling
│   ├── js/footer.js        # generated shared footer (from site-links/links.json)
│   ├── js/util.js          # charts and helpers
│   └── js/views/           # auth (sign in/up) / today / plan / coach / camera / data / account
├── tests/
│   ├── test_core.py        # plan, review, scoring unit tests (pytest)
│   ├── test_api.py         # API tests (fastapi TestClient)
│   ├── analyzers.test.mjs  # analyzer tests on synthetic landmark traces (node:test)
│   └── i18n.test.mjs       # bilingual dictionary completeness + t() behaviour
├── scripts/fetch-assets.sh # downloads MediaPipe tasks-vision + pose models
├── Dockerfile / docker-compose.yml
└── docs/screenshots/
```

## API

All `/api/*` endpoints except `/api/health`, `/api/meta` and the two auth entry points require `Authorization: Bearer <token>` (otherwise `401`; error messages follow `X-Lang`).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | health check (public) |
| GET | `/api/meta` | exercise library, levels, scoring metadata (public) |
| POST | `/api/auth/register` | create an account → `{token, user}` |
| POST | `/api/auth/login` | sign in → `{token, user}` (throttled) |
| GET | `/api/auth/me` | current user + training profile |
| POST | `/api/auth/logout` | revoke the current token |
| POST | `/api/auth/password` | change password (revokes other tokens) |
| GET | `/api/admin/users` | admin only: list all users with account info + training summary |
| POST | `/api/admin/users/{id}/password` | admin only: reset a user's password (revokes all their tokens) |
| DELETE | `/api/admin/users/{id}` | admin only: delete a user and all their data (cannot delete yourself) |
| GET / PUT | `/api/profile` | nickname, weight, waist, goal |
| POST | `/api/plan/generate` | generate a new 8-week plan (replaces the active one) |
| GET | `/api/plan/active` | active plan + full schedule + review history |
| POST | `/api/plan/adapt` | run a weekly review on demand |
| GET | `/api/today` | today's view (session or rest day, next session, check-in status) |
| POST / GET | `/api/sessions` | save a check-in (re-scores and runs any due weekly review) / list history |
| GET | `/api/stats` | stats, trends, heatmap, exercise leaderboard, badges |
| GET / POST | `/api/measurements` | weight / waist records |

Interactive docs are at `/docs` (FastAPI Swagger UI).

## Development & tests

```bash
# backend + API tests (inside the image, no host deps needed)
docker run --rm --entrypoint "" abforge:latest sh -c "python -m pytest -q tests"
# analyzer tests + bilingual dictionary checks (Node 18+ on the host)
node --test tests/analyzers.test.mjs tests/i18n.test.mjs
```

- `tests/i18n.test.mjs` scans every `t('…')` call in the frontend sources and every `data-i18n` attribute in `index.html`, then asserts that each Chinese key has an English translation and that `{0}` placeholders match one-to-one.
- `pytest` (30 tests) covers auth (register / login / logout / password change / throttling / legacy DB migration), admin permissions + user management (list / reset password / delete / self-protection / env bootstrap), per-user data isolation, both languages (Chinese output stays unchanged, English output is checked for `/api/meta`, plan generation, check-in, sessions, stats, badges and error messages), plus unit tests for schedule/review localization.

The fixed footer (`static/js/footer.js`) is generated — do not edit it by hand. To add or rename a site link, edit `../site-links/links.json` and run:

```bash
python3 ../site-links/sync.py --only abforge
```

Hot-patch `static/` into a running container while developing (debug only; rebuild for release):

```bash
docker cp static abforge:/app/
```

## Limitations

- **Not a medical device.** Scores are heuristics on 2D joint angles and are not training or medical advice; consult a doctor if you have a history of back injury.
- Pose is 2D: a side view is by far the most accurate. Front-facing angles, overhead shots, backlight and loose clothing degrade accuracy noticeably.
- Plank only checks the side-view body line (not arm verticality); mountain climber does not detect same-side hand/foot pairing.
- Voice cues rely on browser `speechSynthesis`; visual cues and banners still work when muted or unsupported.
- Single user, no auth — do not expose to the public internet.

## References

Independent implementation inspired by these open-source projects and docs:

- [wger](https://github.com/wger-project/wger) — open-source workout planner and log
- [IronM](https://github.com/infinitasx/IronM) — fitness app with periodized plans and form correction
- [Good-GYM](https://github.com/mg-chao/Good-GYM) — multimodal gym coaching
- [fitness-trainer-pose-estimation](https://github.com/Kykz/project-fitness-trainer-pose-estimation), [pose-trainer](https://github.com/CAI23sbP/pose-trainer), [SpotMyRep](https://github.com/Amir-Fayyaz/SpotMyRep) — MediaPipe rep counting and form correction
- [Ultralytics AIGym](https://docs.ultralytics.com/guides/workouts-monitoring/) — landmark-based workout counting
- [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) — in-browser pose landmarks

## License

[MIT](./LICENSE)