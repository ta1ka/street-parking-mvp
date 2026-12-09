import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS=1 npm run dev で自己署名証明書のHTTPS開発サーバーになる（スマホ実機で位置情報を試す用）
export default defineConfig({
  base: './',
  build: { rollupOptions: { input: { main: 'index.html', report: 'report.html' } } },
  plugins: process.env.HTTPS === '1' ? [basicSsl()] : [],
});
