try {
  const t = localStorage.getItem('lz-theme');
  if (t) document.documentElement.dataset.theme = t;
} catch {}
