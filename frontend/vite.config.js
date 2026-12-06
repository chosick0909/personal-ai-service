import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import process from 'node:process'
import mediapipeFiles from './mediapipe-files.mjs'

const apiProxyTarget = process.env.VITE_API_PROXY_TARGET || 'http://localhost:3001'

// https://vite.dev/config/
export default defineConfig({
  envDir: '..',
  plugins: [tailwindcss(), react(), mediapipeFiles()],
  server: {
    host: true,
    port: 8080,
    allowedHosts: ['hookai.kr', 'www.hookai.kr'],
    proxy: {
      '/api': {
        target: apiProxyTarget,
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: true,
    port: 8080,
    allowedHosts: true,
  },
})
