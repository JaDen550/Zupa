// Adds push-notification settings on top of app.json. The Firebase file (google-services.json) is picked up
// automatically once it is placed in this folder; without it the app still builds, just without push.
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const hasFirebase = fs.existsSync(path.join(__dirname, 'google-services.json'));
  return {
    ...config,
    plugins: [...(config.plugins || []), ['expo-notifications', { icon: './assets/notification-icon.png', color: '#ea580c', defaultChannel: 'default' }]],
    android: { ...config.android, ...(hasFirebase ? { googleServicesFile: './google-services.json' } : {}) }
  };
};
