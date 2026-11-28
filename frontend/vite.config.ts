import { defineConfig, loadEnv } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Serves api/agent.ts and api/traces.ts under `npm run dev`, the way Vercel does in production.
function localApi(): Plugin {
  return {
    name: 'local-api',
    configureServer(server) {
      const env = loadEnv(server.config.mode, server.config.envDir, '')
      for (const key of ['GEMINI_API_KEY', 'GEMINI_MODEL', 'DEEPSEEK_API_KEY', 'DEEPSEEK_MODEL', 'BLOB_READ_WRITE_TOKEN']) {
        if (env[key] !== undefined) process.env[key] ??= env[key]
      }

      for (const endpoint of ['agent', 'traces']) {
        server.middlewares.use(`/api/${endpoint}`, async (req, res, next) => {
          try {
            const url = new URL(`http://localhost${req.originalUrl}`)
            // Match the public trace URL rewrite in vercel.json.
            const tracePath = url.pathname.match(/^\/api\/traces\/([^/]+)\/([^/]+)$/)
            if (tracePath) url.search = `?chain=${tracePath[1]}&file=${tracePath[2]}`
            const chunks: Buffer[] = []
            for await (const chunk of req) chunks.push(chunk as Buffer)
            const { handle } = await server.ssrLoadModule(`/api/${endpoint}.ts`)
            const response: Response = await handle(new Request(url, {
              method: req.method,
              headers: { 'Content-Type': 'application/json', 'x-real-ip': req.socket.remoteAddress ?? 'local' },
              body: req.method === 'POST' ? Buffer.concat(chunks).toString() : undefined,
            }))
            res.statusCode = response.status
            response.headers.forEach((value, key) => res.setHeader(key, value))
            res.end(await response.text())
          } catch (error) {
            next(error)
          }
        })
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), localApi()],
  build: {
    rollupOptions: {
      output: {
        // Vendor code changes rarely; separate chunks stay cached across deploys.
        manualChunks: {
          ethers: ['ethers'],
          react: ['react', 'react-dom', 'react-router-dom'],
        },
      },
    },
  },
})
