/**
 * AethexFlow v1.0.0 — D1 Semantic Tree, Dynamic Recipes, Error Patterns & Release Manifest.
 * Designed for Cloudflare Free & Paid tiers alike:
 *  - Small, cached JSON payloads delivered RAM-only to authenticated Aethi devices.
 *  - Never dumps proprietary recipes to disk on the client.
 */
const safeJson = (raw, fallback) => {
  try { return JSON.parse(raw); } catch { return fallback; }
};

export async function getCurrentRelease(db, product = 'aethi') {
  const row = await db.prepare(
    `SELECT product, version, download_url, sha256, signature, min_compatible, changelog, published_at
     FROM aethi_releases
     WHERE product = ? AND is_current = 1
     ORDER BY published_at DESC LIMIT 1`
  ).bind(product).first();
  if (row) return row;
  return {
    product,
    version: '1.0.0',
    download_url: product === 'aethi' ? '/downloads/aethi.py' : '/',
    sha256: '',
    signature: '',
    min_compatible: '1.0.0',
    changelog: 'AethexFlow v1.0.0 baseline release',
    published_at: 0,
  };
}

export async function loadAethiDataset(db) {
  const [uiRes, recRes, errRes, rel] = await Promise.all([
    db.prepare(`SELECT id, surface, semantic_role, dom_selectors_json, uia_types_json, label_aliases_json, risk_tier, confidence, version
                FROM aethi_ui_dataset WHERE enabled = 1 ORDER BY surface, id`).all(),
    db.prepare(`SELECT id, domain, intent_pattern, description, steps_template_json, required_caps_json, verify_rule_json, risk_tier, version
                FROM aethi_recipes WHERE enabled = 1 ORDER BY domain, id`).all(),
    db.prepare(`SELECT id, source, match_rule, recovery_steps_json, max_retries, escalate_to_ai
                FROM aethi_error_patterns WHERE enabled = 1 ORDER BY source, id`).all(),
    getCurrentRelease(db, 'aethi'),
  ]);

  const uiDataset = (uiRes.results || []).map(r => ({
    id: r.id,
    surface: r.surface,
    semanticRole: r.semantic_role,
    domSelectors: safeJson(r.dom_selectors_json, []),
    uiaTypes: safeJson(r.uia_types_json, []),
    labelAliases: safeJson(r.label_aliases_json, []),
    riskTier: r.risk_tier,
    confidence: Number(r.confidence),
    version: Number(r.version),
  }));

  const recipes = (recRes.results || []).map(r => ({
    id: r.id,
    domain: r.domain,
    intentPattern: r.intent_pattern,
    description: r.description,
    stepsTemplate: safeJson(r.steps_template_json, []),
    requiredCaps: safeJson(r.required_caps_json, []),
    verifyRule: safeJson(r.verify_rule_json, {}),
    riskTier: r.risk_tier,
    version: Number(r.version),
  }));

  const errorPatterns = (errRes.results || []).map(r => ({
    id: r.id,
    source: r.source,
    matchRule: r.match_rule,
    recoverySteps: safeJson(r.recovery_steps_json, []),
    maxRetries: Number(r.max_retries),
    escalateToAi: Boolean(r.escalate_to_ai),
  }));

  const maxVer = Math.max(
    1,
    ...uiDataset.map(x => x.version || 1),
    ...recipes.map(x => x.version || 1),
  );

  return {
    ok: true,
    schema: 'aethi.dataset.v1',
    platformVersion: '1.0.0',
    datasetVersion: maxVer,
    ramOnly: true,
    guardrails: {
      minConfidence: 0.85,
      maxRetries: 1,
      confirmRequiredRoles: ['send_action', 'destructive_confirm', 'password_input', 'checkbox_control'],
      trashSafeDelete: true,
      postActionVerify: true,
    },
    release: rel,
    uiDataset,
    recipes,
    errorPatterns,
  };
}
