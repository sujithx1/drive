import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// No dev proxy: the app calls VITE_API_URL directly and the API answers CORS.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  server: { port: 4900, strictPort: true },
  preview: { port: 4900 },
});
