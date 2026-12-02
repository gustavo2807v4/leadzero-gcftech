import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5199,
    strictPort: true,
    // Em desenvolvimento, /api vai para a API do painel rodando localmente.
    proxy: { '/api': loadEnv(mode, '.', 'LZ_').LZ_API_URL || 'http://127.0.0.1:3001' },
  },
}));
