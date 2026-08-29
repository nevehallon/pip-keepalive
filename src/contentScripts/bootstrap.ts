// Guarded bootstrap: defer work until document.documentElement exists, so a
// top-level observe() can't throw and kill the whole MAIN bundle at document_start.
export function whenDocumentElement(fn: () => void): void {
  if (document.documentElement) {
    fn()
    return
  }
  let done = false
  const run = () => {
    if (done)
      return
    done = true
    document.removeEventListener('readystatechange', run)
    document.removeEventListener('DOMContentLoaded', run)
    fn()
  }
  document.addEventListener('readystatechange', run)
  document.addEventListener('DOMContentLoaded', run)
}
