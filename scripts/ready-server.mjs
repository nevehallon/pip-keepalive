import http from 'node:http'

/* eslint-disable node/prefer-global/process */

// Readiness probe for `playwright.config.ts` webserver: answers 200 once the
// production build is in place, so e2e runs against the real distributable.
// Also serves /trusted-types and /trusted-types-strict: real HTTP responses with
// Trusted-Types CSP headers, because a `require-trusted-types-for` policy
// delivered via a Playwright `route.fulfill` is not enforced on the document.
const server = http.createServer((req, res) => {
  const body = '<!doctype html><html><body><video src="https://example.com/m.mp4"></video></body></html>'
  const pages = {
    '/trusted-types': 'default-src \'none\'; require-trusted-types-for \'script\'',
    '/trusted-types-strict': 'default-src \'none\'; require-trusted-types-for \'script\'; trusted-types \'none\'',
  }
  const csp = pages[req.url ?? '']
  if (csp) {
    res.writeHead(200, {
      'content-type': 'text/html',
      'content-security-policy': csp,
    })
    res.end(body)
    return
  }
  res.writeHead(200, { 'content-type': 'text/plain' })
  res.end('ready')
})
server.listen(3303, 'localhost', () => {
  process.stdout.write('dist-ready server on :3303\n')
})
