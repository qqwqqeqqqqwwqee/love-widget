// Public Web SDK configuration for the published widget. It is not a service account key.
export const firebaseConfig = {
  apiKey: 'AIzaSyD2wIF9cUbkinXH8jzoOzd2TfKZEbbIJiw',
  authDomain: 'love-widget-b9b70.firebaseapp.com',
  projectId: 'love-widget-b9b70',
  appId: '1:761665898571:web:5f7eeec3b5d0621088e5ce',
};

export function backendSettings(url, config = firebaseConfig) {
  if (['127.0.0.1', 'localhost'].includes(url.hostname) && url.searchParams.get('emulator') === '1') {
    return {
      config: {
        apiKey: 'demo-love-widget', authDomain: 'demo-love-widget.firebaseapp.com',
        projectId: 'demo-love-widget', appId: '1:123456789:web:demo-love-widget',
      },
      emulator: true,
    };
  }
  return config.apiKey && config.authDomain && config.projectId && config.appId ? { config, emulator: false } : null;
}
