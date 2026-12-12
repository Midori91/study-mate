import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base: './' 讓網站在 GitHub Pages 的子路徑（https://帳號.github.io/repo名/）也能正常運作
export default defineConfig({
  plugins: [react()],
  base: './',
})
