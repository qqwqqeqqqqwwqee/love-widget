// Previous versions loaded this path. Ask for current HTML before starting the app.
const current = new URL(location.href);
if (current.searchParams.get('v') !== 'login-1') {
  current.searchParams.set('v', 'login-1');
  location.replace(current);
} else {
  const title = document.getElementById('account-title');
  if (title) title.textContent = 'Обнови страницу, чтобы войти по логину';
}
