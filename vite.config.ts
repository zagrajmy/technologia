import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { tsconfigPaths: true },
  server: {
    // The page asks its own origin for /signaling; `mise run signaling` answers.
    proxy: { "/signaling": { target: "http://localhost:4444", ws: true } },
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
