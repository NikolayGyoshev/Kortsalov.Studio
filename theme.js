(() => {
  const root = document.documentElement;
  const key = 'ak-theme';
  function apply(value) {
    const dark = value === 'dark';
    root.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name=theme-color]').content = dark ? '#101828' : '#f6f7fa';
    const button = document.getElementById('theme');
    if (button) {
      button.title = dark ? 'Светъл режим' : 'Тъмен режим';
      button.setAttribute('aria-label', button.title);
    }
  }
  try { apply(localStorage.getItem(key)); } catch { apply('light'); }
  document.addEventListener('DOMContentLoaded', () => {
    apply(root.dataset.theme);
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
