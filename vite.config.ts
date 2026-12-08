import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // GitHub Pages serves this repo under /halo-web/ (lowercase repo name);
  // local dev stays at /. VITE_BASE overrides when set, but the workflow's
  // /Halo-web/ value 404s assets, so prefer the Actions default there.
  base: process.env.GITHUB_ACTIONS ? '/halo-web/' : (process.env.VITE_BASE ?? '/'),
})
