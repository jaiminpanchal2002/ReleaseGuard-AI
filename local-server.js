// Local server with the same routes as the Vercel deployment. Zero dependencies: npm start
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const PORT = Number(process.env.PORT) || 4000;
const PAGES = {
  "/": "presentation/ReleaseGuard-AI-Presentation.html",
  "/demo": "demo/ui/index.html",
};
const API = {
  "/api/bootstrap": require("./api/bootstrap"),
  "/api/run": require("./api/run"),
};
const MEDIA_DIR = path.join(__dirname, "presentation", "media");
const TYPES = { ".mp4": "video/mp4", ".jpg": "image/jpeg" };

// Video needs byte ranges so the browser can seek.
function serveMedia(req, res, name) {
  const file = path.join(MEDIA_DIR, path.basename(name));
  if (!TYPES[path.extname(file)] || !fs.existsSync(file)) return res.writeHead(404).end();
  const size = fs.statSync(file).size;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
  if (!m) {
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)], "Content-Length": size, "Accept-Ranges": "bytes" });
    return fs.createReadStream(file).pipe(res);
  }
  const start = m[1] ? +m[1] : size - +m[2];
  const end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  if (start > end || start < 0) return res.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
  res.writeHead(206, { "Content-Type": TYPES[path.extname(file)], "Content-Length": end - start + 1, "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes" });
  fs.createReadStream(file, { start, end }).pipe(res);
}

http.createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405).end();
  if (API[pathname]) return API[pathname](req, res);
  if (pathname.startsWith("/media/")) return serveMedia(req, res, pathname.slice(7));
  const page = PAGES[pathname.replace(/\/$/, "") || "/"];
  if (!page) return res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
  fs.readFile(path.join(__dirname, page), (err, html) =>
    err ? res.writeHead(500).end("Page missing") : res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html));
}).listen(PORT, () => console.log(`ReleaseGuard AI: presentation http://localhost:${PORT}  ·  live demo http://localhost:${PORT}/demo`));
