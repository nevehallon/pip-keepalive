// keep-alive guard (v1.1 parity): while PiP is active, suppress visibilitychange
// so background tabs keep playing. Runs at document_start in the MAIN world,
// all frames; capture-phase so it intercepts before page handlers run.
document.addEventListener('visibilitychange', (event) => {
  if (document.pictureInPictureElement) {
    event.stopImmediatePropagation()
  }
}, { capture: true })
