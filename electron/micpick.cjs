// Which input to try when the one in use is silent (an idle USB receiver, a muted headset). Pure; the overlay page
// loads it as a plain script and electron/micpick.test.cjs runs the same file.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.micpick = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  /** The next real audio input that was not tried yet; the system aliases 'default' and 'communications' repeat another one. */
  function nextDevice(devices, tried) {
    const seen = new Set(tried);
    return (
      devices.find((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications' && !seen.has(d.deviceId)) || null
    );
  }
  return { nextDevice };
});
