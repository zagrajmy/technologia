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
    // Only what the app loads. A list of private files to refuse misses the next one.
    fs: { allow: ["index.html", "src", "node_modules"] },
  },
  test: {
    // Vitest clears its module cache on a lockfile change, but does not know the lockfile of aube.
    // A cached module then loads a moved package from its old place, past the fake of a test.
    fsModuleCache: false,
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
