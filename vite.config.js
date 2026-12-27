import { readFileSync } from "node:fs";
import { request } from "node:http";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `python extractor/extract_tone.py --dev` writes its port and token here. The
// page only knows /analyzer; the token stays between Vite and the helper.
const ANALYZER = new URL("./node_modules/.epiktone-analyzer.json", import.meta.url);

function analyzerProxy() {
  return {
    name: "epiktone-analyzer",
    configureServer(server) {
      server.middlewares.use("/analyzer", (req, res) => {
        const fail = () => {
          if (!res.headersSent) res.writeHead(502);
          res.end();
        };
        let address;
        try {
          address = JSON.parse(readFileSync(ANALYZER, "utf8"));
        } catch {
          return fail();
        }
        const headers = { ...req.headers, host: `127.0.0.1:${address.port}`, "x-epiktone-token": address.token };
        const forward = request({ host: "127.0.0.1", port: address.port, method: req.method, path: req.url, headers }, reply => {
          res.writeHead(reply.statusCode, reply.headers);
          reply.pipe(res);
        });
        forward.on("error", fail);
        res.on("close", () => forward.destroy());
        req.pipe(forward);
      });
    }
  };
}

export default defineConfig({
  // Production assets are relative so the JUCE resource root (https://juce.backend/) can serve them.
  // The dev server still uses "/".
  base: "./",
  plugins: [react(), analyzerProxy()],
  server: {
    port: 5173,
    strictPort: true
  }
});
