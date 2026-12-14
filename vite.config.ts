import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Amplify Gen 3 injects AMPLIFY_BACKEND_URL and AMPLIFY_BACKEND_PUBLISHABLE_KEY
// into both `local run` and every deployment. Inline them here so the browser
// bundle has them under `import.meta.env`. Both are safe to ship: the key only
// grants the `anon` role, and each table's RLS protects the data.
export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(process.env.AMPLIFY_BACKEND_URL ?? ''),
    'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? ''),
  },
})
