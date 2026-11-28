// RUCHI BUDS APP · config.js · Version 1.1 · 28-Nov-2026 (1.1: training copy address)
// The two values from Supabase -> Project Settings -> API.
// Both are meant to be public: the database's own rules decide what each login may see.
// NEVER put the "service_role" / secret key here.
window.RB_CONFIG = {
  SUPABASE_URL: 'https://gsrcjcgqptcnnzbdulas.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_JCGj4A-FENOmIjxOLF8Hcg_2IVVp2nK',
  // The TRAINING copy (a second Supabase project where anyone can practise).
  // Paste its Project URL and publishable key here once it is set up
  // (docs/training-copy-setup-guide.md). Left as PASTE_..., there is no Training button.
  TRAINING_SUPABASE_URL: 'PASTE_TRAINING_PROJECT_URL',
  TRAINING_SUPABASE_ANON_KEY: 'PASTE_TRAINING_PUBLISHABLE_KEY'
};
