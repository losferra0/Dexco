'use strict';
// Keeps <style id="community-theme"> in step with the active community theme (main page, overlay, notifications).
(() => {
  // Which page this is, so a theme can style one page only: html[data-page="launcher" | "overlay" | "notify"].
  const page = location.pathname.split('/').pop().replace('.html', '');
  document.documentElement.dataset.page = page === 'index' ? 'launcher' : page;
  const L = window.launcher;
  if (!L || !L.themeCss) return;
  const style = document.createElement('style');
  style.id = 'community-theme';
  document.head.append(style);
  const load = () => L.themeCss().then((css) => { style.textContent = css || ''; }).catch(() => {});
  load();
  L.onThemeChanged(load);
})();
