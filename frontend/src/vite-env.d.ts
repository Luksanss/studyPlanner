/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin (optionally with a path) that serves /api; empty means the page's own origin. Build time only. */
  readonly VITE_API_BASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
