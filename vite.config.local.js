import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import heroSnapshot from './heroSnapshot.js'

export default defineConfig({
  plugins: [heroSnapshot(), react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
})
