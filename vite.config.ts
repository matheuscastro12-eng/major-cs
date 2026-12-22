import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const isDesktop = process.env.VITE_DESKTOP_LAUNCHER === '1'

export default defineConfig({
  plugins: [react()],
  ...(isDesktop ? { base: './', clearScreen: false } : {}),
})
