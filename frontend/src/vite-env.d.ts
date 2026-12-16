/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin (optionally with a path) that serves /api; empty means the page's own origin. Build time only. */
  readonly VITE_API_BASE?: string
  /** The dev server the hosted advisor can switch to (src/lib/api.ts); default http://127.0.0.1:5173/. Build time only. */
  readonly VITE_LOCAL_API?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** Local Network Access (https://wicg.github.io/local-network-access/): not in TypeScript's DOM types yet. */
interface RequestInit {
  targetAddressSpace?: 'local' | 'loopback'
}
