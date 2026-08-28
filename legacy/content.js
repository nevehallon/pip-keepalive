// Intercept and destroy the visibilitychange event if PiP is active
document.addEventListener('visibilitychange', (event) => {
  if (document.pictureInPictureElement) {
    event.stopImmediatePropagation();
  }
}, { capture: true });
