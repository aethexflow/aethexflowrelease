-- AethexFlow v1.0.0 — Dynamic OS/Browser Semantic Tree, Reusable Recipes, Error Recovery & Releases
-- Delivered RAM-only to authenticated Aethi devices (never dumped plaintext to disk).

CREATE TABLE IF NOT EXISTS aethi_ui_dataset (
  id TEXT PRIMARY KEY,
  surface TEXT NOT NULL,              -- 'web' | 'windows' | 'dialog' | 'form' | 'media'
  semantic_role TEXT NOT NULL,        -- e.g. 'composer', 'send_action', 'close_window', 'voice_input'
  dom_selectors_json TEXT NOT NULL,   -- CSS/ARIA/HTML semantic selectors (NOT pixels/colors)
  uia_types_json TEXT NOT NULL,       -- Windows UI Automation ControlTypes / patterns
  label_aliases_json TEXT NOT NULL,   -- Multilingual / standard semantic aliases
  risk_tier TEXT NOT NULL DEFAULT 'safe', -- 'safe' | 'confirm_required'
  confidence REAL NOT NULL DEFAULT 0.9,
  version INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS aethi_recipes (
  id TEXT PRIMARY KEY,
  domain TEXT NOT NULL,               -- 'os' | 'file' | 'browser' | 'media' | 'form'
  intent_pattern TEXT NOT NULL,       -- Generalizable pattern (1 recipe -> 1,000 tasks)
  description TEXT NOT NULL,
  steps_template_json TEXT NOT NULL,  -- Parameterized primitive steps
  required_caps_json TEXT NOT NULL,
  verify_rule_json TEXT NOT NULL DEFAULT '{}',
  risk_tier TEXT NOT NULL DEFAULT 'safe',
  version INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS aethi_error_patterns (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,               -- 'os' | 'browser' | 'file' | 'network' | 'form'
  match_rule TEXT NOT NULL,
  recovery_steps_json TEXT NOT NULL,
  max_retries INTEGER NOT NULL DEFAULT 1,
  escalate_to_ai INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS aethi_releases (
  product TEXT NOT NULL,              -- 'aethi' | 'web'
  version TEXT NOT NULL,
  download_url TEXT NOT NULL,
  sha256 TEXT NOT NULL DEFAULT '',
  signature TEXT NOT NULL DEFAULT '',
  min_compatible TEXT NOT NULL DEFAULT '1.0.0',
  changelog TEXT NOT NULL DEFAULT '',
  is_current INTEGER NOT NULL DEFAULT 1,
  published_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (product, version)
);

CREATE INDEX IF NOT EXISTS idx_aethi_ui_surface ON aethi_ui_dataset(surface, enabled);
CREATE INDEX IF NOT EXISTS idx_aethi_recipes_domain ON aethi_recipes(domain, enabled);
CREATE INDEX IF NOT EXISTS idx_aethi_releases_current ON aethi_releases(product, is_current, published_at DESC);

-- Seed Semantic DOM/ARIA/UIA Tree rules (zero visual/pixel matching)
INSERT OR REPLACE INTO aethi_ui_dataset
  (id, surface, semantic_role, dom_selectors_json, uia_types_json, label_aliases_json, risk_tier, confidence, version, enabled)
VALUES
  ('ui_composer', 'web', 'composer',
   '["textarea","[contenteditable=\"true\"]","[role=\"textbox\"]","input[type=\"text\"]"]',
   '["Edit","Document"]',
   '["message","prompt","type a message","ask","write here","compose","comment","reply","note","search"]',
   'safe', 0.92, 1, 1),
  ('ui_search', 'web', 'search_input',
   '["input[type=\"search\"]","[role=\"searchbox\"]","input[name*=\"search\" i]","input[name*=\"query\" i]","input[placeholder*=\"search\" i]"]',
   '["Edit"]',
   '["search","find","filter","lookup","query"]',
   'safe', 0.94, 1, 1),
  ('ui_send', 'web', 'send_action',
   '["button[type=\"submit\"]","button[aria-label*=\"send\" i]","[role=\"button\"][aria-label*=\"send\" i]","form button:not([type=\"button\"])"]',
   '["Button"]',
   '["send","submit","post","reply","go","enter"]',
   'confirm_required', 0.90, 1, 1),
  ('ui_attach', 'web', 'attach_file',
   '["input[type=\"file\"]","button[aria-label*=\"attach\" i]","button[aria-label*=\"upload\" i]","[role=\"button\"][aria-label*=\"add file\" i]"]',
   '["Button"]',
   '["attach","upload","add file","paperclip","insert","browse"]',
   'safe', 0.92, 1, 1),
  ('ui_voice', 'web', 'voice_input',
   '["button[aria-label*=\"voice\" i]","button[aria-label*=\"mic\" i]","button[aria-label*=\"dictat\" i]","[role=\"button\"][aria-label*=\"speak\" i]"]',
   '["Button"]',
   '["voice","mic","microphone","dictate","speak","record audio"]',
   'safe', 0.90, 1, 1),
  ('ui_form_email', 'form', 'email_input',
   '["input[type=\"email\"]","input[autocomplete=\"email\"]","input[name*=\"email\" i]"]',
   '["Edit"]',
   '["email","e-mail","email address"]',
   'safe', 0.97, 1, 1),
  ('ui_form_password', 'form', 'password_input',
   '["input[type=\"password\"]","input[autocomplete*=\"password\"]"]',
   '["Edit"]',
   '["password","passcode","passkey","pin"]',
   'confirm_required', 0.98, 1, 1),
  ('ui_form_phone', 'form', 'phone_input',
   '["input[type=\"tel\"]","input[autocomplete=\"tel\"]","input[name*=\"phone\" i]"]',
   '["Edit"]',
   '["phone","mobile","number","tel","contact"]',
   'safe', 0.95, 1, 1),
  ('ui_form_select', 'form', 'select_control',
   '["select","[role=\"combobox\"]","[role=\"listbox\"]"]',
   '["ComboBox","List"]',
   '["select","choose","dropdown","option"]',
   'safe', 0.90, 1, 1),
  ('ui_form_checkbox', 'form', 'checkbox_control',
   '["input[type=\"checkbox\"]","[role=\"checkbox\"]","[role=\"switch\"]"]',
   '["CheckBox"]',
   '["agree","enable","toggle","checkbox","check"]',
   'confirm_required', 0.88, 1, 1),
  ('ui_close', 'windows', 'close_window',
   '["button[aria-label*=\"close\" i]","[role=\"button\"][aria-label*=\"dismiss\" i]","[data-dismiss]"]',
   '["Button"]',
   '["close","dismiss","cancel","exit","×","x","alt+f4"]',
   'safe', 0.95, 1, 1),
  ('ui_confirm_danger', 'dialog', 'destructive_confirm',
   '["button[data-danger]","button[aria-label*=\"delete\" i]","button[aria-label*=\"remove\" i]"]',
   '["Button"]',
   '["delete","remove","erase","destroy","format","purge","unsubscribe","pay","checkout","purchase","buy now","publish"]',
   'confirm_required', 0.96, 1, 1),
  ('ui_nav_back', 'web', 'nav_back',
   '["button[aria-label*=\"back\" i]","a[rel=\"prev\"]"]',
   '["Button"]',
   '["back","previous","go back","alt+left"]',
   'safe', 0.92, 1, 1),
  ('ui_nav_refresh', 'web', 'nav_refresh',
   '["button[aria-label*=\"refresh\" i]","button[aria-label*=\"reload\" i]"]',
   '["Button"]',
   '["refresh","reload","retry","f5","ctrl+r"]',
   'safe', 0.93, 1, 1),
  ('ui_save', 'windows', 'save_action',
   '["button[aria-label*=\"save\" i]","button[type=\"submit\"][name*=\"save\" i]"]',
   '["Button"]',
   '["save","save as","apply","done","ctrl+s"]',
   'safe', 0.92, 1, 1),
  ('ui_menu', 'web', 'overflow_menu',
   '["button[aria-haspopup=\"menu\"]","button[aria-label*=\"menu\" i]","button[aria-label*=\"more\" i]","button[aria-label*=\"settings\" i]"]',
   '["MenuItem","Button"]',
   '["menu","more","options","settings","preferences","gear","⋮","☰"]',
   'safe', 0.89, 1, 1);

-- Seed reusable dynamic recipes (1 template handles thousands of variations)
INSERT OR REPLACE INTO aethi_recipes
  (id, domain, intent_pattern, description, steps_template_json, required_caps_json, verify_rule_json, risk_tier, version, enabled)
VALUES
  ('recipe_fs_organize_ext', 'file', 'organize_folder_by_type',
   'Group files in any workspace folder into clean type subfolders without deleting originals.',
   '[{"action":"fs_list","path":"{folder}"},{"action":"fs_mkdir","path":"{folder}/{group}"},{"action":"fs_move","src":"{src}","dest":"{dest}"}]',
   '["fs_list","fs_mkdir","fs_move"]',
   '{"expect_exists":"{dest}"}', 'safe', 1, 1),
  ('recipe_fs_create_note', 'file', 'create_or_update_text_file',
   'Create a folder if missing, write text content, and verify file bytes.',
   '[{"action":"fs_mkdir","path":"{parent}"},{"action":"fs_write","path":"{path}","content":"{content}"}]',
   '["fs_mkdir","fs_write"]',
   '{"expect_path":"{path}"}', 'safe', 1, 1),
  ('recipe_form_fill_draft', 'form', 'fill_form_without_submit',
   'Read semantic DOM/UIA labels, fill matching fields safely, pause before Submit.',
   '[{"action":"ui_semantic_map","target":"{target}"},{"action":"ui_match_semantic","role":"composer","text":"{value}"}]',
   '["ui_semantic_map","ui_match_semantic"]',
   '{"require_confirm_for":"send_action"}', 'confirm_required', 1, 1),
  ('recipe_media_export', 'media', 'transcode_or_render_media',
   'Transcode or render timeline bundles locally with FFmpeg and verify output stream.',
   '[{"action":"media_transcode","input":"{input}","output":"{output}","preset":"{preset}"}]',
   '["media_transcode"]',
   '{"expect_path":"{output}"}', 'safe', 1, 1);

-- Seed deterministic error recovery patterns (max_retries = 1, no blind loops)
INSERT OR REPLACE INTO aethi_error_patterns
  (id, source, match_rule, recovery_steps_json, max_retries, escalate_to_ai, enabled)
VALUES
  ('err_not_focused', 'browser', 'element_not_focused|not_interactable',
   '[{"action":"scroll_into_view"},{"action":"focus_target"},{"action":"retry_once"}]', 1, 1, 1),
  ('err_modal_blocking', 'browser', 'intercepted_by_overlay|modal_blocking',
   '[{"action":"press_escape"},{"action":"match_semantic","role":"close_window"},{"action":"retry_once"}]', 1, 1, 1),
  ('err_loading_busy', 'browser', 'timeout_waiting_selector|loading_spinner',
   '[{"action":"sleep","seconds":2},{"action":"retry_once"}]', 1, 1, 1),
  ('err_file_locked', 'file', 'WinError 32|resource_busy|EBUSY',
   '[{"action":"sleep","seconds":1},{"action":"retry_once"}]', 1, 0, 1),
  ('err_ambiguous_match', 'form', 'multiple_matches|low_confidence',
   '[{"action":"pause_and_ask_user"}]', 0, 0, 1);

-- Seed unified v1.0.0 release metadata
INSERT OR REPLACE INTO aethi_releases
  (product, version, download_url, sha256, signature, min_compatible, changelog, is_current)
VALUES
  ('aethi', '1.0.0', '/downloads/aethi.py', '', '', '1.0.0',
   'AethexFlow Aethi v1.0.0: branding card, dynamic OS/file primitives, 6 anti-mistake guardrails, RAM-only D1 Semantic Tree & recipes, Windows path/SQLite fixes, auto-update check.', 1),
  ('web', '1.0.0', '/', '', '', '1.0.0',
   'AethexFlow Website v1.0.0: unified versioning, D1 Semantic UI dataset, dynamic recipes, error patterns, and Aethi release endpoint.', 1);
