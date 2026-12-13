/* APEX QUANT UI bootstrap. No exchange data is fabricated here. */
(() => {
  "use strict";
  const status = Object.freeze({
    mode: "paper",
    feedConnected: false,
    scannerRunning: false,
    liveExecutionEnabled: false
  });

  // Fail closed: the UI must not imply live data or active execution.
  document.documentElement.dataset.mode = status.mode;
  document.documentElement.dataset.feed = status.feedConnected ? "connected" : "disconnected";

  if (status.liveExecutionEnabled !== false) {
    throw new Error("Safety invariant failed: live execution must remain disabled in this build.");
  }

  console.info("APEX QUANT initialized", status);
})();