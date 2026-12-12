(() => {
  'use strict';
  const config = window.SHARK_ACCOUNT_CONFIG || {};
  if (!config.url || !config.publishableKey || !window.supabase) return;
  const client = window.supabase.createClient(config.url, config.publishableKey, {
    auth: {persistSession: true, autoRefreshToken: true}
  });
  let unreadCount = 0;
  window.updateCommunityBadges = () => {
    document.querySelectorAll('[data-community-unread]').forEach(badge => {
      badge.hidden = unreadCount === 0;
      badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
      badge.setAttribute('aria-label', `${unreadCount} 条未读消息`);
    });
  };
  async function refreshUnread() {
    if (document.hidden) return;
    const {data, error} = await client.rpc('community_unread_counts');
    if (error) return;
    unreadCount = Number(data?.total) || 0;
    window.updateCommunityBadges();
  }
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
    refreshUnread().catch(() => {});
    setInterval(() => refreshUnread().catch(() => {}), 15000);
    document.addEventListener('visibilitychange', () => refreshUnread().catch(() => {}));
    window.addEventListener('focus', () => refreshUnread().catch(() => {}));
  }).catch(() => {});
})();
