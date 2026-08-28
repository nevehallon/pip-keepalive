import { defineConfig } from 'vite'
import packageJson from './package.json'
import { isDev, r } from './scripts/utils'
import { sharedConfig } from './vite.config.mjs'

// ISOLATED-world relay bundle, owned by relayHost.ts. Must stay free of any
// page-facing logic; it is the only content-script bundle allowed to touch the
// extension APIs.
export default defineConfig({
  ...sharedConfig,
  define: {
    '__DEV__': isDev,
    '__NAME__': JSON.stringify(packageJson.name),
    'process.env.NODE_ENV': JSON.stringify(isDev ? 'development' : 'production'),
  },
  build: {
    watch: isDev
      ? {}
      : undefined,
    outDir: r('extension/dist/contentScripts'),
    emptyOutDir: false,
    sourcemap: isDev ? 'inline' : false,
    lib: {
      entry: r('src/contentScripts/relayHost.ts'),
      name: 'pipKeepaliveRelay',
      formats: ['iife'],
    },
    rollupOptions: {
      output: {
        entryFileNames: 'relay.global.js',
        extend: true,
      },
    },
  },
})
