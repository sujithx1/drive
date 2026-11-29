import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// No dev proxy: the app calls VITE_API_URL directly and the API answers CORS.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  server: { port: 4900, strictPort: true },
  preview: { port: 4900 },
  build: {
    // The only files above this are loaded on demand (Excel import, PDF viewer, spreadsheet dictionaries).
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        // Libraries in their own files: they change rarely, so browsers keep them cached across deploys.
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
          if (id.includes('@tanstack')) return 'tanstack';
          if (id.includes('radix-ui') || id.includes('@radix-ui') || id.includes('@floating-ui')) return 'radix';
          if (id.includes('lucide-react')) return 'icons';
        },
      },
    },
  },
});
