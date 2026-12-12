import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 每次建置的版本號：GitHub Actions 上用 commit 編號，本機用時間
const APP_VERSION = (process.env.GITHUB_SHA || '').slice(0, 7) || 'dev-' + Date.now()

// 建置時多輸出一個 version.json，手機上的網站靠它知道有沒有新版
const versionFile = () => ({
  name: 'version-file',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: APP_VERSION }) })
  },
})

// base: './' 讓網站在 GitHub Pages 的子路徑（https://帳號.github.io/repo名/）也能正常運作
export default defineConfig({
  plugins: [react(), versionFile()],
  base: './',
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
})
