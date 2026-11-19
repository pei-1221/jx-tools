import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: { license: { fileName: 'assets/THIRD-PARTY-LICENSES.txt' } },
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
  plugins: [tailwindcss()],
})
