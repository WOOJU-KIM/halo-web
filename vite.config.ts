import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // GitHub Pages serves under /Halo-web/; local dev stays at /.
  base: process.env.VITE_BASE ?? '/',
})
