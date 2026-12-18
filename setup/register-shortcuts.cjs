const { app, shell } = require('electron');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
app.whenReady().then(() => {
  const { registerShortcuts, iconResource } = require('../app/core/windows-identity.cjs');
  registerShortcuts({ app, shell, root, icon: iconResource(root) });
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
