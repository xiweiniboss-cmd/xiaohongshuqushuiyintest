// Apply the saved palette before the first paint, even when storage is blocked.
(() => {
  const key = 'jx-skin-v1';
  const root = document.documentElement;
  const colors = new Map([['rossi', '#eaf6ff'], ['closure', '#0b0c19'], ['dark', '#121519'], ['paper', '#f4eedc']]);
  const theme = document.querySelector('meta[name="theme-color"]');
  let syncLayout;
  // 只有切换到可露希尔主题时才初始化其画布和动效控件。
  let motion;
  function apply(value) {
    root.dataset.skin = colors.has(value) ? value : 'rossi';
    theme.content = colors.get(root.dataset.skin);
    if (root.dataset.skin === 'closure' && document.readyState !== 'loading' && !motion) {
      motion = document.createElement('script');
      motion.src = '/closure-motion.js';
      motion.onerror = () => { motion.remove(); motion = null; };
      document.head.appendChild(motion);
    }
    const control = document.querySelector('#skins input[value="' + root.dataset.skin + '"]');
    if (control) control.checked = true;
    if (syncLayout) syncLayout(root.dataset.skin === 'rossi');
  }
  let saved;
  try { saved = localStorage.getItem(key); } catch {}
  apply(saved);
  // 仅默认皮肤提前请求首屏主图，避免其他主题浪费流量。
  if (root.dataset.skin === 'rossi') {
    const poster = document.createElement('link');
    poster.rel = 'preload';
    poster.as = 'image';
    poster.href = '/rossi-coast.webp';
    poster.fetchPriority = 'high';
    document.head.appendChild(poster);
  }
  document.addEventListener('DOMContentLoaded', () => {
    const select = selector => document.querySelector(selector);
    const input = select('#linkInput');
    const scene = select('.coast-scene');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const portrait = select('#coastPortrait');
    const film = portrait.parentElement;
    // 首屏先用静态图。省流量或弱网时不下载装饰视频。
    let filmReady = false;
    function scheduleFilm() {
      setTimeout(() => {
        filmReady = true;
        syncFilm();
      }, 3000);
    }
    if (document.readyState === 'complete') scheduleFilm();
    else window.addEventListener('load', scheduleFilm, { once: true });
    const canAnimate = () => {
      const net = navigator.connection;
      return !net || (!net.saveData && !['slow-2g', '2g', '3g'].includes(net.effectiveType));
    };
    const shouldPlay = () => filmReady && canAnimate() && root.dataset.skin === 'rossi' &&
      scene.classList.contains('has-breeze') &&
      !scene.classList.contains('out-of-view') && !document.hidden;
    function syncFilm() {
      if (!shouldPlay()) {
        portrait.pause();
        return;
      }
      // Avoid fetching the movie for static themes and reduced-motion visits.
      if (!portrait.hasAttribute('src')) {
        // 用户已经开始处理链接时，先让出带宽，清空后再播放。
        if (input.value.trim()) return;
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
    input.addEventListener('input', () => {
      if (!input.value && !portrait.hasAttribute('src')) syncFilm();
    });
    function syncMotionPreference() {
      scene.classList.toggle('has-breeze', !reduce.matches);
      syncFilm();
    }
    syncMotionPreference();
    reduce.addEventListener?.('change', syncMotionPreference);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        scene.classList.toggle('out-of-view', !entry.isIntersecting);
        syncFilm();
      }).observe(film);
    }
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
      input.dispatchEvent(new Event('input', {bubbles:true}));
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
