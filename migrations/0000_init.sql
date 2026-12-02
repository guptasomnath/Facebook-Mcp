-- Initial schema.
-- Every statement is "create if missing" so this also runs cleanly on databases that were
-- created by the old Drizzle migrations (it then only records itself as applied).

DO $$ BEGIN
  CREATE TYPE connection_status AS ENUM ('active', 'needs_relogin');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE platform AS ENUM ('facebook', 'instagram');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE job_status AS ENUM (
    'pending',    -- created, not sent to Facebook yet
    'processing', -- Instagram is still processing the media
    'scheduled',  -- accepted by Facebook, will go live later
    'published',
    'failed'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- One row per admin who logged in with Facebook.
CREATE TABLE IF NOT EXISTS fb_connections (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fb_user_id       text NOT NULL CONSTRAINT fb_connections_fb_user_id_unique UNIQUE,
  name             text NOT NULL,
  -- Long-lived user token (~60 days), encrypted. Only used to refresh the page list.
  user_token_enc   text NOT NULL,
  token_expires_at timestamptz,
  scopes           text[] NOT NULL DEFAULT '{}',
  status           connection_status NOT NULL DEFAULT 'active',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- Facebook Pages the admin manages, with the token used to post as the page.
CREATE TABLE IF NOT EXISTS pages (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id  uuid NOT NULL
                   CONSTRAINT pages_connection_id_fb_connections_id_fk
                   REFERENCES fb_connections (id) ON DELETE CASCADE,
  fb_page_id     text NOT NULL CONSTRAINT pages_fb_page_id_unique UNIQUE,
  name           text NOT NULL,
  -- Page access token, encrypted. Does not expire on a timer.
  page_token_enc text NOT NULL,
  -- Linked Instagram professional account (null if none).
  ig_user_id     text,
  ig_username    text,
  -- Only pages the admin enabled are visible to the AI.
  ai_enabled     boolean NOT NULL DEFAULT false,
  -- Used when the AI does not say which page to use.
  is_default     boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- Short-lived values that protect the Facebook login against CSRF.
CREATE TABLE IF NOT EXISTS oauth_states (
  state      text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Every publish attempt (history + tracking of slow Instagram uploads).
CREATE TABLE IF NOT EXISTS publish_jobs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id             uuid
                        CONSTRAINT publish_jobs_page_id_pages_id_fk
                        REFERENCES pages (id) ON DELETE SET NULL,
  fb_page_id          text NOT NULL,
  platform            platform NOT NULL,
  post_type           text NOT NULL,
  -- What the AI asked for (message, media URLs, ...).
  payload             jsonb NOT NULL,
  status              job_status NOT NULL DEFAULT 'pending',
  -- Instagram: the media container to publish.
  container_id        text,
  -- Instagram carousel: one container per item, created before the carousel container.
  child_container_ids text[],
  -- ID of the published post / media on Facebook or Instagram.
  external_id         text,
  permalink           text,
  error               text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS publish_jobs_status_idx ON publish_jobs (status);
