// An older cached document may request the latest module with its old query string.
// Check its markup before importing modules that bind to the new controls.
const url = new URL(location.href);
if (!document.getElementById('toggle-password')) {
  if (url.searchParams.get('v') !== 'shared-1') {
    url.searchParams.set('v', 'shared-1');
    location.replace(url);
  } else {
    document.getElementById('account-title').textContent = 'Обнови страницу для загрузки новой версии.';
  }
} else {
  import('./main.mjs').catch(() => {
    document.getElementById('account-title').textContent = 'Не удалось загрузить виджет';
    const retry = document.getElementById('retry-account');
    retry.hidden = false;
    retry.onclick = () => location.reload();
  });
}
