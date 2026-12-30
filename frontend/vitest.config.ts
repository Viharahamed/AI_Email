import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
    globalSetup: './test/integrationGlobalSetup.ts',
    css: false,
    clearMocks: true,
    restoreMocks: true,
    testTimeout: 15000
  }
});
