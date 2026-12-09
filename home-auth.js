(() => {
  'use strict';
  const config = window.SHARK_ACCOUNT_CONFIG || {};
  if (!config.url || !config.publishableKey || !window.supabase) return;
  const client = window.supabase.createClient(config.url, config.publishableKey, {
    auth: {persistSession: true, autoRefreshToken: true}
  });
  client.auth.getUser().then(({data, error}) => {
    if (error || !data.user) return;
    if (new URLSearchParams(location.search).get('browse') !== '1') {
      location.replace('account.html');
      return;
    }
    const link = document.querySelector('.account-entry');
    if (link) link.textContent = '我的页面';
    const profile = document.querySelector('.profile strong');
    if (profile) profile.textContent = '我的页面';
  }).catch(() => {});
})();
