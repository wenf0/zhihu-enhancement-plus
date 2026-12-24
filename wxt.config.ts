import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';
import { EXT_VERSION } from './src/lib/version';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
  }),
  manifest: {
    name: '知乎增强优化',
    description: '让知乎信息流安静下来：不想看的话题自动变淡，点几次「不感兴趣」就会越来越准。数据只留在本机。',
    version: EXT_VERSION,
    permissions: ['storage'],
    host_permissions: ['*://*.zhihu.com/*'],
    icons: {
      '16': 'icons/icon-16.png',
      '48': 'icons/icon-48.png',
      '128': 'icons/icon-128.png',
    },
    action: {
      default_title: '知乎增强优化',
      default_icon: {
        '16': 'icons/icon-16.png',
        '48': 'icons/icon-48.png',
        '128': 'icons/icon-128.png',
      },
    },
    options_ui: {
      open_in_tab: true,
    },
    web_accessible_resources: [
      {
        resources: ['jieba_rs_wasm_bg.wasm'],
        matches: ['*://*.zhihu.com/*'],
      },
    ],
  },
  hooks: {
    'build:manifestGenerated'(_wxt, manifest) {
      if (manifest.options_ui) manifest.options_ui.open_in_tab = true;
    },
  },
});
