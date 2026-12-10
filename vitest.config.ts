import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      globals: true,
      include: [
        'src/**/*.test.ts',
        'packages/cms-core/src/**/*.test.ts',
        'packages/persistence-core/src/**/*.test.ts',
        'scripts/**/*.test.ts',
      ],
      clearMocks: true,
      restoreMocks: true,
    },
  }),
)
