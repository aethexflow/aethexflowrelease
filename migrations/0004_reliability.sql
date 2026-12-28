CREATE TABLE IF NOT EXISTS af_blob_chunks (
 namespace TEXT NOT NULL, owner TEXT NOT NULL, object_id TEXT NOT NULL,
 part INTEGER NOT NULL, data BLOB NOT NULL, created INTEGER NOT NULL,
 PRIMARY KEY(namespace,owner,object_id,part)
);
CREATE TABLE IF NOT EXISTS af_blob_meta (
 namespace TEXT NOT NULL, owner TEXT NOT NULL, object_id TEXT NOT NULL,
 size INTEGER NOT NULL, parts INTEGER NOT NULL, mime TEXT NOT NULL, created INTEGER NOT NULL,
 PRIMARY KEY(namespace,owner,object_id)
);
CREATE INDEX IF NOT EXISTS af_blob_age ON af_blob_meta(namespace,created);
CREATE TABLE IF NOT EXISTS af_media_requests(job_id TEXT PRIMARY KEY,uid TEXT NOT NULL,object_id TEXT NOT NULL,transport TEXT NOT NULL DEFAULT 'interactions',attempt INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS af_media_state ON af_media_jobs(status,updated);
CREATE TABLE IF NOT EXISTS af_catalog (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, version TEXT NOT NULL, object_id TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS af_device_events (id TEXT PRIMARY KEY, uid TEXT NOT NULL, device TEXT NOT NULL, event TEXT NOT NULL, created INTEGER NOT NULL);
