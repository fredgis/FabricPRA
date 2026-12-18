import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 60006,
    host: '127.0.0.1',
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    license: { fileName: 'licenses.txt' },
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (id.includes('node_modules/@fabric-msft/fabric-')) return 'fabric-controls';
          if (id.includes('node_modules/@fluentui/')) return 'fluent';
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/scheduler/') ||
            id.includes('commonjsHelpers')
          )
            return 'react';
          if (id.includes('node_modules/prism-react-renderer')) return 'syntax';
        },
      },
    },
  },
});
