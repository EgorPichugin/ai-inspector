import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

const backend = process.env.INSPECTOR_BACKEND || "http://127.0.0.1:8771";
const proxy = {
  target: backend,
  changeOrigin: true,
  configure(server) {
    server.on("proxyReq", (outgoing, incoming) => {
      if (incoming.headers.origin === "http://" + incoming.headers.host)
        outgoing.setHeader("origin", backend);
    });
  },
};
export default defineConfig({
  plugins: [
    {
      name: "workspace-address",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const url = new URL(req.url, "http://localhost");
          if (url.pathname !== "/") return next();
          res.writeHead(302, { Location: "/demo" + url.search });
          res.end();
        });
      },
    },
    vue({ template: { transformAssetUrls: false } }),
  ],
  server: {
    host: "127.0.0.1",
    proxy: { "/ui/": proxy, "/v1/": proxy, "/progress4d/": proxy },
  },
  build: {
    rollupOptions: {
      input: "src/main.js",
      output: {
        entryFileNames: "workspace-app.js",
        inlineDynamicImports: true,
      },
    },
  },
});
