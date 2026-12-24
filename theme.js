(() => {
  const root = document.documentElement;
  const key = 'ak-theme';
  const themeColor = document.querySelector('meta[name=theme-color]');
  const lightColor = themeColor.content;
  function apply(value) {
    const dark = value === 'dark';
    root.dataset.theme = dark ? 'dark' : 'light';
    themeColor.content = dark ? (themeColor.dataset.dark || '#101828') : lightColor;
    const button = document.getElementById('theme');
    if (button) {
      button.title = dark ? 'Светъл режим' : 'Тъмен режим';
      button.setAttribute('aria-label', button.title);
    }
  }
  try { apply(localStorage.getItem(key)); } catch { apply('light'); }
  function followScroll(header) {
    let last = Math.max(0, window.scrollY);
    function updateHeader() {
      // Ignore overscroll at the top and bottom on touch screens.
      const y = Math.max(0, Math.min(window.scrollY, root.scrollHeight - window.innerHeight));
      const nearTop = y <= header.offsetHeight;
      header.classList.toggle('raised', y > 0);
      if (!nearTop && Math.abs(y - last) < 4) return;
      header.classList.toggle('scroll-away', !nearTop && y > last && !header.querySelector('.menu[aria-expanded="true"]'));
      last = y;
    }
    updateHeader();
    window.addEventListener('scroll', updateHeader, { passive:true });
    header.addEventListener('focusin', () => header.classList.remove('scroll-away'));
  }
  document.addEventListener('DOMContentLoaded', () => {
    apply(root.dataset.theme);
    const header = document.querySelector('header#home');
    if (header) followScroll(header);
    document.getElementById('theme').onclick = () => {
      const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      if (document.startViewTransition && matchMedia('(prefers-reduced-motion: no-preference)').matches) {
        document.startViewTransition(() => apply(next));
      } else apply(next);
      try { localStorage.setItem(key, next); } catch {}
    };
  });
  window.addEventListener('storage', event => { if (event.key === key) apply(event.newValue); });
})();
