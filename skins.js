// Palette is selected by a tiny pre-paint script. All controls initialize after parsing.
(() => {
  const key = 'jx-skin-v1';
  const root = document.documentElement;
  const colors = new Map([['rossi', '#eaf6ff'], ['closure', '#0b0c19'], ['dark', '#121519'], ['paper', '#f4eedc']]);
  const theme = document.querySelector('meta[name="theme-color"]');
  let syncLayout;
  // 只有切换到可露希尔主题时才初始化其画布和动效控件。
  let motion, greeting;
  function apply(value) {
    root.dataset.skin = colors.has(value) ? value : 'rossi';
    theme.content = colors.get(root.dataset.skin);
    if (root.dataset.skin === 'closure' && document.readyState !== 'loading' && !motion) {
      motion = document.createElement('script');
      motion.src = '/closure-motion.js?v=pixel2-touch';
      motion.onerror = () => { motion.remove(); motion = null; };
      document.head.appendChild(motion);
    }
    if (root.dataset.skin === 'rossi' && document.readyState !== 'loading' && !greeting) {
      greeting = document.createElement('script');
      greeting.src = '/rossi-click.js?v=2';
      greeting.fetchPriority = 'low';
      greeting.onerror = () => { greeting.remove(); greeting = null; };
      document.head.appendChild(greeting);
    }
    const control = document.querySelector('#skins input[value="' + root.dataset.skin + '"]');
    if (control) control.checked = true;
    if (syncLayout) syncLayout(root.dataset.skin === 'rossi');
  }
  apply(root.dataset.skin);
  document.addEventListener('DOMContentLoaded', () => {
    const select = selector => document.querySelector(selector);
    const input = select('#linkInput');
    const placeholder = input.dataset.placeholder;
    const quota = select('.quota-chip');
    const count = select('.hero-count');
    const note = select('#quotaNote');
    const bar = select('.topbar');
    const stats = select('.coast-stats');

    // Keep the live counters and their existing listeners when changing the layout.
    syncLayout = coast => {
      input.placeholder = coast ? '粘贴笔记链接或分享文字…' : placeholder;
      if (coast === (count.parentElement === stats)) return;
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
      select('#skins :checked')?.focus({ preventScroll: true });
      select('#skins').scrollIntoView({ block: 'center' });
    };
    select('#coastChat').onclick = () => window.__clOpenChat?.();
    document.getElementById('skins').addEventListener('change', event => {
      apply(event.target.value);
      try { localStorage.setItem(key, root.dataset.skin); } catch {}
    });
  });
  window.addEventListener('storage', event => {
    if (event.key === key) apply(event.newValue);
  });
})();
