CREATE TABLE IF NOT EXISTS af_media_jobs (
 id TEXT PRIMARY KEY, uid TEXT NOT NULL, kind TEXT NOT NULL, model TEXT NOT NULL,
 prompt TEXT NOT NULL, status TEXT NOT NULL, interaction TEXT, file_id TEXT,
 object_key TEXT, mime TEXT, error TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS af_media_user ON af_media_jobs(uid,created DESC);
