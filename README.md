# Facebook Page MCP

An MCP server that lets AI tools (Claude, Cursor, …) **read and publish posts on Facebook Pages and their linked Instagram accounts**.

```
 ADMIN (browser, once)                      AI TOOLS
   /admin → Login with Facebook             POST /mcp  (Bearer MCP_API_KEY)
        │                                        │
   tokens + pages + Instagram ──► POSTGRES ◄── tools read the page token
                                                 │
                                           Graph API → Facebook / Instagram
```

- An **admin** logs in with Facebook at `/admin`. Page tokens and linked Instagram accounts are stored **encrypted** in Postgres.
- The admin chooses which pages the AI may use (and a default page).
- **AI tools** call the MCP tools. They never see tokens and never log in.

## MCP tools

| Tool | What it does |
|---|---|
| `list_pages` | Pages the AI may use, the default page, linked Instagram |
| `facebook_get_posts` | Page posts with engagement counts (paginated) |
| `facebook_create_post` | Text / link post, optionally scheduled |
| `facebook_create_photo_post` | 1–10 photos from public URLs, optionally scheduled |
| `facebook_create_video_post` | Video or Reel from a public URL |
| `instagram_get_posts` | Recent Instagram posts |
| `instagram_publish` | Instagram image, carousel, reel or story |
| `get_publish_status` | Status of a publish job (for slow Instagram videos) |
| `create_image_upload_url` | Upload URL for local JPG/WebP images (see below) |
| `create_video_upload_url` | Upload URL for local MP4/MOV videos (see below) |

Media is always passed as **public URLs** — Facebook and Instagram download the files themselves.

### Uploading local images and videos

Media bytes don't go through MCP. Sending them as base64 in a tool call would mean the model writes out every byte. Instead:

1. The agent calls `create_image_upload_url` (or `create_video_upload_url`). It returns an upload URL that expires after 15 minutes, plus a ready-made curl command.
2. The agent uploads the file(s) directly:
   ```bash
   curl -sS -F 'file=@photo.jpg' -F 'file=@second.webp' '<uploadUrl>'
   # → {"files":[{"url":"https://your-server/uploads/<uuid>.jpg", ...}, ...]}

   curl -sS -F 'file=@clip.mp4' '<videoUploadUrl>'
   # → {"files":[{"url":"https://your-server/uploads/<uuid>.mp4", ...}]}
   ```
3. It passes each returned `url` to `facebook_create_photo_post` / `facebook_create_video_post` / `instagram_publish`.

| | Images (`POST /uploads`) | Videos (`POST /uploads/videos`) |
|---|---|---|
| Formats | JPG, WebP | MP4, MOV |
| Max size | 8 MB each | 300 MB |
| Files per request | 1–10 | 1 (repeat the request for more) |

- Formats are checked from the file's bytes, not its name. Each upload URL only works for its own kind of file.
- Videos are written to the hidden `public/uploads/.incoming/` folder while uploading and moved into place once checked; rejected files are deleted.
- Files are stored in `public/uploads/` under random names and served at `{PUBLIC_BASE_URL}/uploads/<file>`.
- Scripts can skip step 1 and send `Authorization: Bearer <MCP_API_KEY>` to `POST /uploads` or `POST /uploads/videos` instead.
- **Instagram accepts JPEG only** for images, so upload JPG for Instagram.
- Instagram videos need H.264 or HEVC video with AAC audio. If Instagram can't process one, re-encode it:
  `ffmpeg -i in.mov -c:v libx264 -c:a aac -movflags +faststart out.mp4`
- Facebook must be able to download the file, so `PUBLIC_BASE_URL` must be reachable from the internet (not `localhost`). Locally, use a tunnel such as `cloudflared` or `ngrok` and set `PUBLIC_BASE_URL` to its URL.

---

## Setup

### 1. Meta app (one time)

1. At [developers.facebook.com](https://developers.facebook.com/apps) create an app of type **Business**.
2. Add **Facebook Login for Business**. Under its settings add this to **Valid OAuth Redirect URIs**:
   `{PUBLIC_BASE_URL}/auth/facebook/callback` (e.g. `https://fb-mcp.yourcompany.com/auth/facebook/callback`).
   `http://localhost` redirects are allowed automatically while the app is in Development mode.
3. Add the **Instagram** use case ("Instagram API with Facebook Login") if you want Instagram.
4. **App roles → add every admin** who will log in (Administrator / Developer / Tester).
   For an in-house tool this means **no App Review** is needed.
5. App settings → Advanced → turn on **Require App Secret** (the server always sends `appsecret_proof`).
6. Copy the **App ID** and **App Secret**.
7. Instagram: the Instagram account must be **Professional (Business or Creator)** and **linked to the Facebook Page**.
8. Before going live, switch the app to **Live** mode (needs a privacy policy URL). Posts made by an app in Development mode may only be visible to people with a role on the app.

### 2. Run locally

```bash
npm install
cp .env.example .env          # skip if .env already exists
npm run secrets               # paste the output into .env
# fill FB_APP_ID and FB_APP_SECRET in .env

npm run db:up                 # Postgres in Docker on port 5433
npm run db:migrate
npm run dev                   # http://localhost:3000/admin
```

### 3. First admin login

1. Open `/admin` → **Continue with Facebook**.
2. The first time you will see *"… is not an admin … add `<id>` to ADMIN_FB_USER_IDS"*. Copy that ID into `.env`
   (`ADMIN_FB_USER_IDS=<id>`; comma-separate several admins) and restart the server.
3. Log in again. Your pages appear — click **Enable** for the pages the AI may use and **Make default** on one.

### 4. Connect an AI tool

The endpoint is `{PUBLIC_BASE_URL}/mcp` (Streamable HTTP) with header `Authorization: Bearer <MCP_API_KEY>`.

**Claude Code**
```bash
claude mcp add --transport http facebook https://your-server/mcp --header "Authorization: Bearer YOUR_MCP_API_KEY"
```

**Cursor** (`.cursor/mcp.json`)
```json
{ "mcpServers": { "facebook": { "url": "https://your-server/mcp", "headers": { "Authorization": "Bearer YOUR_MCP_API_KEY" } } } }
```

**Clients that only support stdio** (e.g. Claude Desktop config) — use the `mcp-remote` bridge:
```json
{
  "mcpServers": {
    "facebook": {
      "command": "npx",
      "args": ["mcp-remote", "https://your-server/mcp", "--header", "Authorization: Bearer ${MCP_API_KEY}"],
      "env": { "MCP_API_KEY": "YOUR_MCP_API_KEY" }
    }
  }
}
```

**ChatGPT** can't send custom headers, so it passes the key in the URL instead. Add a custom MCP server
(Settings → Apps/Connectors; some versions need Developer mode turned on first) with:

- URL: `https://your-server/mcp/YOUR_MCP_API_KEY`
- Authentication: **No authentication**

Anyone who has this URL can post to your pages: treat it like the key itself. To revoke it, generate a new
`MCP_API_KEY` and update every client. ChatGPT can't run `curl`, so it can't use the upload tools; in
ChatGPT, images and videos must already have a public URL.

**Test with MCP Inspector:** `npx @modelcontextprotocol/inspector` → Transport "Streamable HTTP", URL `http://localhost:3000/mcp`, add the Authorization header.

---

## Project structure

```
src/
├── index.ts               entry: DB check, HTTP server, Instagram worker
├── config/env.ts          all env vars, validated at startup
├── db/                    client.ts (pg pool, query, transaction), types.ts (row types), migrate.ts
├── repositories/          database access only — plain SQL with pg (encrypts tokens on save)
├── facebook/              Graph API calls only — no DB, no MCP
│   ├── graphClient.ts     the single HTTP client: version, appsecret_proof, errors, retries
│   ├── auth.ts  pages.ts  posts.ts  instagram.ts
├── services/              business logic (uses repositories + facebook/)
│   ├── pageContext.ts     which page + token; Graph errors → readable messages
│   ├── facebook.service.ts  instagram.service.ts  jobs.service.ts
│   └── admin.service.ts   login + page settings (admin only)
├── workers/               background loop that finishes slow Instagram uploads
├── mcp/                   MCP server + tools (thin: validate input → call a service)
└── http/                  Express app, admin pages, auth routes, /mcp route
```

**Rule:** `mcp/` and `http/` → `services/` → `facebook/` + `repositories/`. Never skip a layer.

### Adding a new tool

1. Add the Graph API call in `src/facebook/…` (e.g. `deletePost()` in `posts.ts`).
2. Add a service function in `src/services/…` that uses `resolvePage()` and `withFacebookErrors()`.
3. Register it in `src/mcp/tools/…` with a clear description and a zod input schema.

### Changing the database

No ORM: the tables are defined in plain SQL files in `migrations/`, and the repositories use `pg` directly.

1. Add a new file in `migrations/` with the next number, e.g. `0001_add_post_notes.sql`. Never edit a file that has already been applied.
2. Update the matching interface in `src/db/types.ts` and the column list / queries in `src/repositories/…`.
3. Run `npm run db:migrate`. Each file runs once, in a transaction, and is recorded in the `schema_migrations` table.

---

## Production

`docker-compose.yml` runs the app (`fbmcp-app`) and Postgres (`fbmcp-db`). The app publishes no host port: an nginx
in another project reaches it over the external Docker network **`nginx-shared`**.

**On the server**

```bash
docker network create nginx-shared        # once, if your nginx project has not created it
git clone <repo> facebook-mcp && cd facebook-mcp
cp .env.example .env
```

Fill `.env`:

| Variable | Production value |
|---|---|
| `PUBLIC_BASE_URL` | `https://fb-mcp.yourdomain.com` (HTTPS, no trailing slash) |
| `FB_APP_ID`, `FB_APP_SECRET`, `FB_GRAPH_VERSION` | from the Meta app |
| `MCP_API_KEY`, `TOKEN_ENCRYPTION_KEY`, `SESSION_SECRET` | fresh values from `npm run secrets` |
| `POSTGRES_PASSWORD` | strong value, e.g. `openssl rand -hex 24`, set **before** the first start |
| `ADMIN_FB_USER_IDS` | after the first login (see *First admin login*) |

`NODE_ENV`, `PORT` and `DATABASE_URL` are set by `docker-compose.yml`, so the values in `.env` don't matter there.

```bash
docker compose up -d --build              # runs migrations, then starts the server
docker compose logs -f app
```

After editing `.env`, run `docker compose up -d` again. `docker compose restart` does **not** reload `.env`.

**In your nginx project** (its container must be on `nginx-shared`):

```nginx
server {
    listen 443 ssl;
    server_name fb-mcp.yourdomain.com;
    # ssl_certificate / ssl_certificate_key: same as your other sites

    client_max_body_size 310m;              # uploads: 10 × 8 MB images, or one 300 MB video, per request

    resolver 127.0.0.11 valid=30s;          # Docker DNS: nginx still starts if the app is down
    set $fbmcp http://fbmcp-app:3000;

    location / {
        proxy_pass $fbmcp;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }

    # ChatGPT sends the API key in the URL (/mcp/<key>): keep it out of the access log.
    location /mcp/ {
        access_log off;
        proxy_pass $fbmcp;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
```

**Then**

- Meta app → Facebook Login → **Valid OAuth Redirect URIs**: add `https://fb-mcp.yourdomain.com/auth/facebook/callback`.
- Open `https://fb-mcp.yourdomain.com/admin` and do the *First admin login* steps. The production database starts empty.
- Point AI tools at `https://fb-mcp.yourdomain.com/mcp` with the production `MCP_API_KEY`.

**Notes**

- Uploaded images and videos live in the `fbmcp-uploads` volume and database data in `fbmcp-pgdata`; both survive `docker compose down` and rebuilds (but not `down -v`).
- Postgres is only published on `127.0.0.1:5433`, so it is reachable from the server itself, never from the internet.
- Keep `TOKEN_ENCRYPTION_KEY` safe and stable: changing it makes stored tokens unreadable (admins would need to log in again).
- Removing an ID from `ADMIN_FB_USER_IDS` immediately revokes that admin's dashboard access.

## Troubleshooting

| Message | Fix |
|---|---|
| *connection … has expired or was revoked* | The admin logs in again at `/admin` (password changed, role removed, or app removed). |
| *No Facebook Pages are enabled for AI* | Enable a page on `/admin`. |
| *Facebook denied permission* | Check the permissions granted at login (the dashboard lists missing ones) and that the admin has a role on the page. |
| Instagram job stays `processing` | Video still processing; the worker publishes it automatically. `failed` with *could not process the media* usually means a wrong format or aspect ratio. |
| Images rejected by Instagram | Instagram accepts only JPEG images, aspect ratio 4:5 to 1.91:1. |
