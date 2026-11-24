import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

/** 独立后台构建使用自己的入口文件与输出目录，用户站无需下载后台代码。 */
export default defineConfig(/* 按运行模式生成用户站或后台的构建配置。 */ ({ mode }) => {
  const admin = mode === 'admin'
  return {
    base: './',
    build: { outDir: admin ? 'dist-admin' : 'dist', license: { fileName: 'assets/THIRD-PARTY-LICENSES.txt' } },
    server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
    plugins: [tailwindcss(), admin && {
      name: 'jx-admin-entry',
      transformIndexHtml: { order: 'pre',
        /** 在 Vite 解析模块前切换管理员入口及标签页标题。 */
        handler: (html: string) => html.replace('/src/main.tsx', '/src/admin/entry.tsx')
          .replace('<title>JX TOOLS</title>', '<title>JX TOOLS · 管理员登录</title>'),
      },
    }],
  }
})
