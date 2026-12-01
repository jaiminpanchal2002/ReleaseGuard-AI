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

http.createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  if (req.method !== "GET") return res.writeHead(405).end();
  if (API[pathname]) return API[pathname](req, res);
  const page = PAGES[pathname.replace(/\/$/, "") || "/"];
  if (!page) return res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
  fs.readFile(path.join(__dirname, page), (err, html) =>
    err ? res.writeHead(500).end("Page missing") : res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html));
}).listen(PORT, () => console.log(`ReleaseGuard AI: presentation http://localhost:${PORT}  ·  live demo http://localhost:${PORT}/demo`));
