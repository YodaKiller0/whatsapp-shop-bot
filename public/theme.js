// Runs before the page is drawn, so dark mode never flashes white first.
try {
  const t = localStorage.getItem('theme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch { /* private mode: follow the device */ }
