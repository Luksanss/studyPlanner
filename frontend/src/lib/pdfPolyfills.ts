// What pdf.js's legacy build still calls without a fallback, for older browsers. Safari before
// 17.4 (e.g. on an older macOS) has no Promise.withResolvers, and reading any PDF then failed
// with "Promise.withResolvers is not a function". Loaded first in the page (readFile.ts) and in
// the PDF worker (pdfWorker.ts), which has its own globals.

interface Resolvers<T> {
  promise: Promise<T>
  resolve: (value: T | PromiseLike<T>) => void
  reject: (reason?: unknown) => void
}

const P = Promise as PromiseConstructor & { withResolvers?: <T>() => Resolvers<T> }

if (typeof P.withResolvers !== 'function') {
  Object.defineProperty(Promise, 'withResolvers', {
    configurable: true,
    writable: true,
    value: function withResolvers<T>(this: PromiseConstructor): Resolvers<T> {
      let resolve!: Resolvers<T>['resolve']
      let reject!: Resolvers<T>['reject']
      const promise = new this<T>((res, rej) => {
        resolve = res
        reject = rej
      })
      return { promise, resolve, reject }
    },
  })
}

export {}
