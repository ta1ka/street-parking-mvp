import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS=1 npm run dev で自己署名証明書のHTTPS開発サーバーになる（スマホ実機で位置情報を試す用）
export default defineConfig({
  base: './',
  build: {
    rolldownOptions: {
      input: { main: 'index.html', report: 'report.html' },
      output: {
        // 地図ライブラリ（約1MB）をアプリ本体と別ファイルにする。
        // アプリを更新してもライブラリのファイル名（ハッシュ）は変わらないので、2回目以降はブラウザのキャッシュが効く。
        codeSplitting: {
          groups: [{ name: 'maplibre', test: /node_modules[\\/]maplibre-gl[\\/]/ }],
        },
      },
    },
    // maplibre は分割しても単体で 500kB を超えるため、警告の基準だけ上げる
    chunkSizeWarningLimit: 1100,
  },
  plugins: process.env.HTTPS === '1' ? [basicSsl()] : [],
});
