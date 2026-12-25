import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  preview: {
    host: true,
    allowedHosts: [
      'resourceful-celebration-production-c2862504.up.railway.app',
      '.up.railway.app',
    ],
  },
})