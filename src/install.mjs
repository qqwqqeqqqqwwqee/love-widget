const button = document.getElementById('install-button');
const dialog = document.getElementById('install-dialog');
const install = document.getElementById('install-now');
const standalone = matchMedia('(display-mode: standalone)');
let deferred;

button.hidden = standalone.matches || navigator.standalone === true;
button.addEventListener('click', () => dialog.showModal());
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  deferred = event;
  install.hidden = false;
});
window.addEventListener('appinstalled', () => {
  deferred = undefined;
  button.hidden = install.hidden = true;
  dialog.close();
});
install.addEventListener('click', async () => {
  if (!deferred) return;
  const prompt = deferred;
  deferred = undefined;
  install.hidden = true;
  try {
    await prompt.prompt();
    if ((await prompt.userChoice).outcome === 'accepted') dialog.close();
  } catch { /* The manual steps in the dialog still apply. */ }
});
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
    .catch(() => { /* Browsers can disable offline support. */ });
}
