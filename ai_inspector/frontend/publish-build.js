import { copyFile, readFile, writeFile } from "node:fs/promises";
const web = new URL("../src/ai_inspector/web/", import.meta.url);
await copyFile(
  new URL("./dist/workspace-app.js", import.meta.url),
  new URL("workspace-app.js", web),
);
const page = await readFile(new URL("./index.html", import.meta.url), "utf8");
await writeFile(
  new URL("demo.html", web),
  page.replace("/src/main.js", "/ui/workspace-app.js"),
);
