CREATE TABLE IF NOT EXISTS af_chat_meta (
 uid TEXT NOT NULL, thread TEXT NOT NULL, message_id TEXT NOT NULL,
 engine TEXT NOT NULL, model TEXT, metadata TEXT NOT NULL, created INTEGER NOT NULL,
 PRIMARY KEY(uid,thread,message_id)
);
CREATE INDEX IF NOT EXISTS af_chat_meta_usage ON af_chat_meta(engine,created);
