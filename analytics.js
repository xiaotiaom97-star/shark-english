(() => {
  'use strict';
  const page = document.currentScript?.dataset.page;
  const config = window.SHARK_ACCOUNT_CONFIG;
  if (!['home', 'account', 'classroom'].includes(page) || !config?.url ||
      !config?.publishableKey || !window.supabase) return;

  let visitorId;
  try {
    visitorId = localStorage.getItem('sharkenglish_visitor_id');
    if (!visitorId) {
      visitorId = crypto.randomUUID();
      localStorage.setItem('sharkenglish_visitor_id', visitorId);
    }
  } catch (_) {
    visitorId = crypto.randomUUID();
  }
  const client = window.supabase.createClient(config.url, config.publishableKey, {
    auth: {persistSession: true, autoRefreshToken: true}
  });
  async function recordVisit() {
    try {
      await client.auth.getSession();
      await client.rpc('track_site_visit', {p_visitor_id: visitorId, p_page_key: page});
    } catch (_) {
      // Analytics must never prevent a visitor from using the site.
    }
  }
  window.sharkAnalytics = {recordVisit};
  recordVisit();
})();
