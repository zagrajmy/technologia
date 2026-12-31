import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { tsconfigPaths: true },
  server: {
    // The page asks its own origin for /signaling and /api; `mise run signaling` and
    // `mise run service` answer.
    proxy: {
      "/signaling": { target: "http://127.0.0.1:4444", ws: true },
      "/api": "http://127.0.0.1:4445",
    },
    fs: {
      // This list replaces the default of Vite, so the first six entries repeat it. The rest
      // keep the local database of the save service and the local tool settings off the server.
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        ".npmrc",
        ".yarnrc.yml",
        "**/.git/**",
        "**/.service-data/**",
        ".mise.local.toml",
        "**/.claude/**",
      ],
    },
  },
  test: {
    // Stryker copies the tests into its working folder, and a stopped run leaves the copy behind.
    exclude: [...configDefaults.exclude, ".stryker-tmp/**"],
    coverage: {
      // The React components have no automated tests, so they would only hide a drop in the rest.
      include: ["src/mills/**", "src/links/**"],
      reporter: ["text", "html", "lcov"],
      thresholds: { 100: true },
    },
  },
  build: {
    rolldownOptions: {
      output: {
        // The canvas and the sync libraries change less often than the app,
        // so each gets a chunk the browser can keep cached.
        codeSplitting: {
          groups: [
            { name: "canvas", test: /node_modules[\\/].*(@xyflow|d3-)/ },
            {
              name: "sync",
              test: /node_modules[\\/].*(yjs|y-webrtc|y-indexeddb|y-protocols|lib0|simple-peer)/,
            },
            { name: "react", test: /node_modules[\\/].*(react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
});
