module.exports = {
  appId: 'design.dreamatic.cloud.desktop', productName: 'DreamaticArt Cloud',
  directories: { app: 'apps/desktop', output: 'release/cloud' },
  files: ['main.mjs', 'cloud-policy.mjs', 'cloud-preload.cjs', 'cloud-updates.mjs', 'cloud-release.json', 'connection.html', 'connection.css', 'connection.js', 'assets/icon.svg', 'package.json'],
  asar: true,
  // No local service, tools, model configuration or old-edition updater.
  extraResources: [],
  npmRebuild: false,
  mac: { icon: 'apps/desktop/assets/cloud.icns', target: [{ target: 'dmg', arch: ['arm64', 'x64'] }, { target: 'zip', arch: ['arm64', 'x64'] }], category: 'public.app-category.graphics-design', hardenedRuntime: true, notarize: !!process.env.APPLE_API_KEY, minimumSystemVersion: '12.0' },
  win: { icon: 'apps/desktop/assets/cloud.ico', target: [{ target: 'nsis', arch: ['x64'] }], verifyUpdateCodeSignature: true },
  nsis: { oneClick: false, allowToChangeInstallationDirectory: true, perMachine: false, createDesktopShortcut: true, createStartMenuShortcut: true, deleteAppDataOnUninstall: false },
  artifactName: 'DreamaticArt-Cloud-${version}-${os}-${arch}.${ext}',
  publish: null,
};
