function createSecureWebPreferences(preload) {
  return {
    preload,
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webviewTag: false
  };
}

function isTrustedIpcEvent(event, mainWindow) {
  if (!event || !mainWindow || mainWindow.isDestroyed()) return false;
  const webContents = mainWindow.webContents;
  const senderFrame = event.senderFrame;
  const mainFrame = webContents && webContents.mainFrame;
  return Boolean(
    webContents &&
    event.sender === webContents &&
    senderFrame &&
    mainFrame &&
    senderFrame.url === mainFrame.url &&
    (senderFrame === senderFrame.top || senderFrame.parent === null)
  );
}

module.exports = {
  createSecureWebPreferences,
  isTrustedIpcEvent
};
