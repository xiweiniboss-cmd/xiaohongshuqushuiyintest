// Apply the saved palette before the first paint, even when storage is blocked.
(() => {
  const key = 'jx-skin-v1';
  const root = document.documentElement;
  const colors = new Map([['rossi', '#eaf6ff'], ['closure', '#0b0c19'], ['dark', '#121519'], ['paper', '#f4eedc']]);
  const theme = document.querySelector('meta[name="theme-color"]');
  let syncLayout;
  function apply(value) {
    root.dataset.skin = colors.has(value) ? value : 'rossi';
    theme.content = colors.get(root.dataset.skin);
    const control = document.querySelector('#skins input[value="' + root.dataset.skin + '"]');
    if (control) control.checked = true;
    if (syncLayout) syncLayout(root.dataset.skin === 'rossi');
  }
  let saved;
  try { saved = localStorage.getItem(key); } catch {}
  apply(saved);
  document.addEventListener('DOMContentLoaded', () => {
    const select = selector => document.querySelector(selector);
    const input = select('#linkInput');
    const motion = select('#coastMotion');
    const scene = select('.coast-scene');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const motionKey = 'jx-coast-motion';
    const portrait = select('#coastPortrait');
    const film = portrait.parentElement;
    const shouldPlay = () => root.dataset.skin === 'rossi' &&
      scene.classList.contains('has-breeze') &&
      !scene.classList.contains('out-of-view') && !document.hidden;
    function syncFilm() {
      if (!shouldPlay()) {
        portrait.pause();
        return;
      }
      // Avoid fetching the movie for static themes and reduced-motion visits.
      if (!portrait.hasAttribute('src')) {
        portrait.muted = true;
        portrait.src = matchMedia('(max-width: 850px)').matches
          ? portrait.dataset.mobileSrc : portrait.dataset.src;
      }
      if (!portrait.paused || portrait.error) return;
      portrait.play().catch(error => {
        if (error.name === 'NotAllowedError') {
          document.addEventListener('pointerup', syncFilm, { once: true });
        }
      });
    }
    portrait.addEventListener('playing', () => film.classList.add('is-ready'));
    portrait.addEventListener('error', () => film.classList.remove('is-ready'));
    document.addEventListener('visibilitychange', syncFilm);
    let preference;
    try { preference = localStorage.getItem(motionKey); } catch {}
    function setMotion() {
      const enabled = preference == null ? !reduce.matches : preference === 'on';
      scene.classList.toggle('has-breeze', enabled);
      const action = enabled ? '暂停' : '播放';
      motion.title = action + '背景动图';
      motion.setAttribute('aria-label', motion.title);
      motion.querySelector('span').textContent = action + '动图';
      motion.querySelector('small').textContent = action;
      syncFilm();
    }
    setMotion();
    motion.onclick = () => {
      preference = scene.classList.contains('has-breeze') ? 'off' : 'on';
      try { localStorage.setItem(motionKey, preference); } catch {}
      setMotion();
    };
    reduce.addEventListener?.('change', setMotion);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        scene.classList.toggle('out-of-view', !entry.isIntersecting);
        syncFilm();
      }).observe(film);
    }
    window.addEventListener('storage', event => {
      if (event.key === motionKey) {
        preference = event.newValue;
        setMotion();
      }
    });
    const placeholder = input.placeholder;
    const quota = select('.quota-chip');
    const count = select('.hero-count');
    const note = select('#quotaNote');
    const bar = select('.topbar');
    const stats = select('.coast-stats');

    // Keep the live counters and their existing listeners when changing the layout.
    syncLayout = coast => {
      syncFilm();
      input.placeholder = coast ? '粘贴笔记链接或分享文字…' : placeholder;
      if (coast) {
        stats.append(count, quota, note);
      } else {
        bar.append(quota);
        bar.after(note);
        select('.hero').append(count);
      }
    };
    apply(root.dataset.skin);
    select('#coastHelp').onclick = event => {
      const guide = select('#coastGuide');
      guide.hidden = !guide.hidden;
      event.currentTarget.setAttribute('aria-expanded', String(!guide.hidden));
    };
    select('#coastClear').onclick = () => {
      input.value = '';
      input.focus();
    };
    select('#coastHistory').onclick = () => {
      const toggle = select('#jxhToggle');
      if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
      toggle.focus({ preventScroll: true });
      select('#jxHist').scrollIntoView({ block: 'start' });
    };
    select('#coastSkins').onclick = () => {
      select('#skins :checked').focus({ preventScroll: true });
      select('#skins').scrollIntoView({ block: 'center' });
    };
    select('#coastChat').onclick = () => window.__clOpenChat();
    document.getElementById('skins').addEventListener('change', event => {
      apply(event.target.value);
      try { localStorage.setItem(key, root.dataset.skin); } catch {}
    });
  });
  window.addEventListener('storage', event => {
    if (event.key === key) apply(event.newValue);
  });
})();
