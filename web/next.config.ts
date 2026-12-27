import type { NextConfig } from "next";

// Built to static files and served by Muster itself at /demo, so one process runs the
// whole demo and the browser talks to the API on its own origin.
const dev = process.env.NODE_ENV === "development";

const config: NextConfig = {
  basePath: "/demo",
  trailingSlash: true,
  reactStrictMode: true,
  ...(dev
    ? {
        async rewrites() {
          const api = process.env.MUSTER_API ?? "http://localhost:8080";
          return [{ source: "/v1/:path*", destination: `${api}/v1/:path*`, basePath: false }];
        },
      }
    : { output: "export" }),
};

export default config;
