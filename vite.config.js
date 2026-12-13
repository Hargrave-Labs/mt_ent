import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

import { cloudflare } from "@cloudflare/vite-plugin";
import heroSnapshot from './heroSnapshot.js'

// https://vite.dev/config/
export default defineConfig({
  plugins: [heroSnapshot(), react(), cloudflare()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})