import { createRelay } from '~/logic/relay'

// MAIN-world singleton relay instance. Only page-world code may import this;
// it must never be bundled with the extension-API polyfill.
export const relayClient = createRelay('main')
