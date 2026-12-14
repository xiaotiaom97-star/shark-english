(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const config = window.SHARK_ACCOUNT_CONFIG || {};
  const message = $('#message');
  const formIds = ['login-form', 'signup-form', 'resend-form', 'reset-form', 'new-password-form'];
  const params = new URLSearchParams(location.search);
  const mode = params.get('mode');
  const fragment = new URLSearchParams(location.hash.slice(1));
  const recoveryLink = mode === 'recovery' || params.get('type') === 'recovery' || fragment.get('type') === 'recovery';
  const initialForm = mode === 'signup' ? 'signup-form' : mode === 'reset' ? 'reset-form' : 'login-form';
  if (params.get('role') === 'teacher') document.querySelector('#signup-form select[name="requested_role"]').value = 'teacher';
  let client;
  let currentProfile;
  let recoveryMode = recoveryLink;

  function tell(text, type = 'note') {
    message.textContent = text;
    message.className = type;
  }
  function showForm(id) {
    for (const formId of formIds) $('#' + formId).classList.toggle('hide', formId !== id);
    $('#auth-area').classList.remove('hide');
    $('#dashboard').classList.add('hide');
  }
  function busy(form, value) {
    const button = form.querySelector('button');
    button.disabled = value;
  }
  function showMailRateLimit(form, error) {
    const match = /after\s+(\d+)\s+seconds?/i.exec(error?.message || '');
    if (!match && error?.status !== 429 && error?.code !== 'over_request_rate_limit') return false;
    let remaining = (match ? Number(match[1]) : 10) + 1;
    const button = form.querySelector('button');
    const label = button.textContent;
    button.disabled = true;
    tell(`请求太频繁，请等待约 ${remaining} 秒后再试一次。`, 'error');
    button.textContent = `请等待 ${remaining} 秒`;
    const timer = setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        button.textContent = `请等待 ${remaining} 秒`;
      } else {
        clearInterval(timer);
        button.textContent = label;
        button.disabled = false;
      }
    }, 1000);
    return true;
  }
  function adult(birthDate) {
    const d = new Date(birthDate + 'T12:00:00');
    if (Number.isNaN(d.getTime())) return false;
    const cutoff = new Date();
    cutoff.setFullYear(cutoff.getFullYear() - 18);
    const cutoffDay = [cutoff.getFullYear(), String(cutoff.getMonth() + 1).padStart(2, '0'), String(cutoff.getDate()).padStart(2, '0')].join('-');
    return birthDate <= cutoffDay;
  }
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }
  function formatDate(value) {
    return new Intl.DateTimeFormat('zh-CN', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai'
    }).format(new Date(value)) + '（北京时间）';
  }
  function statusLabel(status) {
    return ({pending_payment:'待核实付款', paid:'已核实付款', confirmed:'已确认', completed:'已完成', cancelled:'已取消'})[status] || status;
  }
  function roleLabel(role) {
    return ({student:'学生', teacher_pending:'老师申请待审核', teacher:'老师'})[role] || role;
  }
  async function refreshUnread() {
    if (document.hidden || $('#dashboard').classList.contains('hide')) return;
    const {data, error} = await client.rpc('community_unread_counts');
    if (error) return;
    const count = Number(data?.total) || 0;
    const badge = $('#community-unread');
    badge.hidden = count === 0;
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.setAttribute('aria-label', `${count} 条未读消息`);
  }

  async function refreshDashboard() {
    if (recoveryMode) {
      const {data:{session}} = await client.auth.getSession();
      if (!session) {
        recoveryMode = false;
        showForm('reset-form');
        tell('重置链接无效或已过期。请重新发送重置邮件，并打开最新邮件中的链接。', 'error');
      } else {
        showForm('new-password-form');
        tell('链接已验证，请设置新密码。');
      }
      return;
    }
    const {data:{user}, error:authError} = await client.auth.getUser();
    if (recoveryMode) { showForm('new-password-form'); tell('请设置新密码。'); return; }
    if (authError || !user) {
      currentProfile = null;
      showForm(initialForm);
      return;
    }
    const {data:profile, error:profileError} = await client.from('profiles')
      .select('id,full_name,phone,role').eq('id', user.id).single();
    if (recoveryMode) { showForm('new-password-form'); tell('请设置新密码。'); return; }
    if (profileError) {
      tell('无法加载账号资料：' + profileError.message, 'error');
      showForm('login-form');
      return;
    }
    currentProfile = profile;
    const owner = profile.role === 'admin' && user.email?.toLowerCase() === 'zy382@exeter.ac.uk';
    if (profile.role === 'teacher' || profile.role === 'teacher_pending' || (profile.role === 'admin' && !(owner && mode === 'student'))) {
      location.replace(profile.role === 'admin' ? 'admin.html' : 'teacher.html');
      return;
    }
    $('#owner-switch').hidden = !owner;
    $('#auth-area').classList.add('hide');
    $('#dashboard').classList.remove('hide');
    refreshUnread().catch(() => {});
    $('#welcome').textContent = profile.full_name + '，你好';
    $('#identity').textContent = `${owner ? '学生工作台' : roleLabel(profile.role)} · ${user.email} · ${profile.phone}`;
    $('#booking-title').textContent = profile.role === 'teacher_pending' ? '老师申请进度' : '我的课程与购买记录';
    $('#review-title').textContent = '课程评价';
    const bookingsNode = $('#bookings');
    const reviewsNode = $('#reviews');
    bookingsNode.replaceChildren();
    reviewsNode.replaceChildren();
    if (profile.role === 'teacher_pending') {
      bookingsNode.append(el('p', '老师申请正在审核。通过后刷新页面即可进入老师工作台。Your application is under review. Refresh after approval to open your teaching dashboard.', 'note'));
      reviewsNode.append(el('p', '暂无评价。', 'note'));
      return;
    }
    const [{data:bookings, error:bookingError}, {data:reviews, error:reviewError}] = await Promise.all([
      client.from('course_bookings')
      .select('id,course_name,starts_at,price_gbp,status,student_id,teacher_id,teacher_name')
      .eq('student_id', user.id)
      .order('starts_at', {ascending:false}),
      client.from('course_reviews')
      .select('booking_id,rating,comment,created_at')
      .eq('student_id', user.id)
      .order('created_at', {ascending:false})
    ]);
    const reviewedBookings = new Map((reviews || []).map(review => [review.booking_id, review]));
    if (bookingError) {
      bookingsNode.append(el('p', '无法读取预约：' + bookingError.message, 'error'));
    } else if (!bookings.length) {
      bookingsNode.append(el('p', '暂无与这个账号关联的课程。', 'note'));
    } else {
      for (const booking of bookings) {
        const card = el('div', null, 'course');
        card.append(el('strong', booking.course_name));
        card.append(el('p', `${formatDate(booking.starts_at)} · £${Number(booking.price_gbp).toFixed(2)} · ${statusLabel(booking.status)}`));
        if (booking.teacher_name) card.append(el('small', '意向老师：' + booking.teacher_name + '（待核实）'));
        if (booking.status === 'confirmed') {
          const join = el('a', '腾讯会议 · 进入课堂');
          join.href = 'meeting.html?booking=' + encodeURIComponent(booking.id);
          card.append(join);
        }
        if (booking.status === 'completed') {
          const existing = reviewedBookings.get(booking.id);
          if (existing) {
            card.append(el('p', `已评价 · ${existing.rating} / 5 星`, 'review-complete'));
            bookingsNode.append(card);
            continue;
          }
          const form = el('form', null, 'review-form');
          const stars = [5,4,3,2,1].map(score => `<input type="radio" id="rating-${booking.id}-${score}" name="rating" value="${score}" required><label for="rating-${booking.id}-${score}" title="${score} 星" aria-label="${score} 星">★</label>`).join('');
          form.innerHTML = `<fieldset class="review-fieldset"><legend>这节课感觉如何？请选择 1 至 5 星</legend><div class="star-rating">${stars}</div></fieldset><label>写给老师的评价<textarea name="comment" required minlength="1" maxlength="1000" placeholder="聊得怎么样？哪些地方帮助了你？"></textarea></label><div class="actions"><button>提交评价</button></div>`;
          form.addEventListener('submit', async (event) => {
            event.preventDefault();
            busy(form, true);
            const values = new FormData(form);
            const {error} = await client.from('course_reviews').insert({
              booking_id: booking.id, student_id: user.id, teacher_id: booking.teacher_id,
              rating: Number(values.get('rating')), comment: String(values.get('comment')).trim()
            });
            busy(form, false);
            if (error) tell(error.code === '23505' ? '这节课已评价。' : '评价未提交：' + error.message, 'error');
            else { tell('评价已提交。', 'ok'); await refreshDashboard(); }
          });
          card.append(form);
        }
        bookingsNode.append(card);
      }
    }
    if (reviewError) reviewsNode.append(el('p', '无法读取评价：' + reviewError.message, 'error'));
    else if (!reviews.length) reviewsNode.append(el('p', '暂无评价。', 'note'));
    else for (const review of reviews) {
      const card = el('div', null, 'course');
      card.append(el('strong', `${review.rating} 星 · ${formatDate(review.created_at)}`));
      card.append(el('p', review.comment));
      reviewsNode.append(card);
    }
  }

  $('#show-login').onclick = () => showForm('login-form');
  $('#show-signup').onclick = () => showForm('signup-form');
  $('#show-resend').onclick = () => showForm('resend-form');
  $('#show-reset').onclick = () => {
    const previous = $('#resend-form input[name="email"]').value || $('#login-form input[name="email"]').value;
    if (previous) $('#reset-form input[name="email"]').value = previous;
    showForm('reset-form');
  };
  if (!config.url || !config.publishableKey || !window.supabase) {
    tell('账号服务暂时无法连接，请稍后重试。', 'error');
    $('#auth-area').querySelectorAll('form input,form select,form button').forEach(node => node.disabled = true);
    return;
  }
  $('#mail-setup-note').classList.toggle('hide', Boolean(config.registrationEnabled));
  client = window.supabase.createClient(config.url, config.publishableKey, {
    auth: {persistSession: true, autoRefreshToken: true}
  });
  setInterval(() => refreshUnread().catch(() => {}), 15000);
  document.addEventListener('visibilitychange', () => refreshUnread().catch(() => {}));
  window.addEventListener('focus', () => refreshUnread().catch(() => {}));
  client.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') {
      recoveryMode = true;
      showForm('new-password-form');
      tell('链接已验证，请设置新密码。');
    }
  });

  $('#signup-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!config.registrationEnabled) {
      tell('注册邮件服务正在接入。请暂时不要提交个人资料；邮件接通后即可完成邮箱验证和注册。', 'error');
      return;
    }
    const form = event.currentTarget;
    const values = new FormData(form);
    const birthDate = String(values.get('birth_date'));
    if (!adult(birthDate)) { tell('注册人必须已满 18 岁。', 'error'); return; }
    busy(form, true);
    const {error} = await client.auth.signUp({
      email: String(values.get('email')).trim(), password: String(values.get('password')),
      options: {
        emailRedirectTo: location.origin + location.pathname,
        data: {
          requested_role: String(values.get('requested_role')),
          full_name: String(values.get('full_name')).trim(),
          phone: String(values.get('phone')).trim(), birth_date: birthDate
        }
      }
    });
    busy(form, false);
    if (error) tell('注册失败：' + error.message, 'error');
    else { showForm('login-form'); tell('请打开邮箱中的验证链接，然后返回这里登录。', 'ok'); }
  });
  $('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    busy(form, true);
    const {error} = await client.auth.signInWithPassword({
      email: String(values.get('email')).trim(), password: String(values.get('password'))
    });
    busy(form, false);
    if (error?.code === 'email_not_confirmed' || /email not confirmed/i.test(error?.message || '')) {
      showForm('resend-form');
      $('#resend-form input[name="email"]').value = String(values.get('email')).trim();
      tell('邮箱尚未验证。请打开验证邮件中的链接；如果没有收到，可在下方重发。', 'error');
    } else if (error?.code === 'invalid_credentials' || /invalid login credentials/i.test(error?.message || '')) {
      $('#reset-form input[name="email"]').value = String(values.get('email')).trim();
      tell('邮箱或密码不正确。请检查输入和浏览器自动填充；忘记密码可点“忘记密码”通过邮箱重置。', 'error');
    } else if (error) tell('登录失败：' + error.message, 'error');
    else { window.sharkAnalytics?.recordVisit(); tell('登录成功。', 'ok'); await refreshDashboard(); }
  });
  $('#resend-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const email = String(new FormData(form).get('email')).trim();
    busy(form, true);
    const {error} = await client.auth.resend({
      type: 'signup', email,
      options: {emailRedirectTo: location.origin + location.pathname}
    });
    busy(form, false);
    if (error && showMailRateLimit(form, error)) return;
    if (error) tell('无法重发验证邮件：' + error.message, 'error');
    else tell('验证请求已提交。如果邮箱尚未验证，请检查收件箱和垃圾邮件；已经验证的账号通常不会再收到验证邮件，可直接登录。忘记密码请点“忘记密码”。', 'ok');
  });
  $('#reset-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!config.registrationEnabled) {
      tell('密码重置邮件服务正在接入，请稍后再试。', 'error');
      return;
    }
    const form = event.currentTarget;
    busy(form, true);
    const {error} = await client.auth.resetPasswordForEmail(String(new FormData(form).get('email')).trim(), {
      redirectTo: location.origin + location.pathname
    });
    busy(form, false);
    if (error && showMailRateLimit(form, error)) return;
    if (error) tell('无法发送重置链接：' + error.message, 'error');
    else tell('如果这个邮箱已注册，请查收密码重置邮件。', 'ok');
  });
  $('#new-password-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    busy(form, true);
    const {data:{session}} = await client.auth.getSession();
    if (!session) {
      busy(form, false);
      recoveryMode = false;
      showForm('reset-form');
      tell('重置链接无效或已过期。请重新发送重置邮件。', 'error');
      return;
    }
    const {error} = await client.auth.updateUser({password: String(new FormData(form).get('password'))});
    busy(form, false);
    if (error) tell('密码更新失败：' + error.message, 'error');
    else { recoveryMode = false; tell('密码已更新，请登录。', 'ok'); await client.auth.signOut(); showForm('login-form'); }
  });
  $('#logout').onclick = async () => {
    const {error} = await client.auth.signOut();
    if (error) tell('退出失败：' + error.message, 'error');
    else { currentProfile = null; tell('已退出。'); showForm('login-form'); }
  };
  refreshDashboard().then(() => {
    if (recoveryMode) showForm('new-password-form');
  }).catch(error => tell('账号加载失败：' + error.message, 'error'));
})();
