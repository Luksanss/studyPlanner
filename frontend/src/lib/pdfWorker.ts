// The PDF worker: pdf.js's legacy build (for older browsers such as Safari on an older macOS),
// with the polyfills it still needs evaluated first. readFile.ts loads it via `?worker&url`.
import './pdfPolyfills.ts'
import 'pdfjs-dist/legacy/build/pdf.worker.mjs'
