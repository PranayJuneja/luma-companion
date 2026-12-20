import fs from "node:fs";
const assets = [
  "/",
  "/192.png",
  "/512.png",
  "/manifest.webmanifest",
  ...fs.readdirSync("dist/assets").map((x) => "/assets/" + x),
];
fs.writeFileSync(
  "dist/offline.js",
  'const CACHE="luma-' +
    Date.now() +
    '", files=' +
    JSON.stringify(assets) +
    ";\n" +
    fs.readFileSync("public/offline.js", "utf8"),
);
