// The options of the main window, apart from main.cjs so a test can check them (main.cjs needs Electron to load).

/**
 * `acceptFirstMouse`: on macOS a click on the window while another app (Chrome next to it) is active only activated the
 * window and never reached the page, so a one-shot button such as a card's "Remind me" quick pick seemed to do nothing.
 * With it macOS gives the page the click but leaves the other app active; `activate-preload.cjs` brings Taskdesk
 * forward on that click.
 */
function mainWindowOptions(bounds, preload) {
  return {
    ...bounds,
    minWidth: 560,
    minHeight: 400,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    backgroundColor: '#fafaf8',
    show: false,
    acceptFirstMouse: true,
    webPreferences: { contextIsolation: true, sandbox: true, webviewTag: true, preload },
  };
}

module.exports = { mainWindowOptions };
