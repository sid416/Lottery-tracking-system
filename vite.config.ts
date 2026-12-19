import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// The app makes no network requests, so the built page says so. Build only:
// the dev server needs inline refresh code and a websocket. 'self' also
// covers the desktop build's local files.
function csp(): Plugin {
  return {
    name: 'storeops-csp',
    apply: 'build',
    transformIndexHtml: () => [{
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: "default-src 'self'; script-src 'self'; style-src 'self'; " +
          "img-src 'self' data:; connect-src 'none'; object-src 'none'; " +
          "base-uri 'none'; form-action 'none'",
      },
      injectTo: 'head-prepend',
    }],
  }
}

// https://vite.dev/config/
export default defineConfig({
  // Relative assets so the desktop build loads from file:// as well as http.
  base: './',
  plugins: [react(), csp()],
})
