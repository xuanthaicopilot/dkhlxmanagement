import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// Built code is served by Razor on the authenticated origin. No dev proxy or SPA server.
export default defineConfig({
  base: '/lead-ui/',
  publicDir: false,
  build: {
    outDir: local('../src/DKHLX.Web/wwwroot/lead-ui/'),
    emptyOutDir: true,
    manifest: 'manifest.json',
    license: { fileName: 'THIRD-PARTY.txt' },
    target: 'es2022',
    rolldownOptions: { input: local('./src/main.tsx'), preserveEntrySignatures: 'strict' },
  },
})
