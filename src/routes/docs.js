const PUBLIC_PATH = /^\/v1\/(?!internal(\/|$))/;

// A service's contract as the browser sees it: only public /v1 paths, under /api/<service>
export const publicContract = (service, doc) => ({
  ...doc,
  servers: [{ url: '/' }],
  paths: Object.fromEntries(Object.entries(doc.paths ?? {})
    .filter(([path]) => PUBLIC_PATH.test(path))
    .map(([path, item]) => [`/api/${service}${path}`, item])),
});
