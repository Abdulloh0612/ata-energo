import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

// Сайт мониторинга для клиентов — второе приложение сборки: /monitoring/* отдаёт monitoring.html
// (в продакшене то же делает Go-сервер).
function monitoringRoutes(): Plugin {
  return {
    name: "monitoring-routes",
    configureServer(server) {
      server.middlewares.use((req: { url?: string }, _res: unknown, next: () => void) => {
        const path = req.url?.split("?")[0] ?? "";
        if (path === "/monitoring" || (path.startsWith("/monitoring/") && !path.includes("."))) {
          req.url = "/monitoring.html" + (req.url!.includes("?") ? req.url!.slice(req.url!.indexOf("?")) : "");
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwind(), monitoringRoutes()],
  build: {
    rollupOptions: {
      input: { main: "index.html", monitoring: "monitoring.html" },
    },
  },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8000",
      "/ws": { target: "ws://127.0.0.1:8000", ws: true },
    },
  },
});
