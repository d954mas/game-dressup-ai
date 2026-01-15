import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWriteStream } from "node:fs";
import archiver from "archiver";
import CleanCSS from "clean-css";
import { minify as minifyHtml } from "html-minifier-terser";
import { minify as minifyJs } from "terser";

const __filename = fileURLToPath(import.meta.url);
const rootDir = path.dirname(__filename);
const buildDir = path.join(rootDir, "build");
const zipPath = path.join(rootDir, "poki_build.zip");
const mode = process.argv.includes("--mode=dev") ? "dev" : "prod";

await fs.rm(buildDir, { recursive: true, force: true });
await fs.mkdir(buildDir, { recursive: true });

await copyDir(path.join(rootDir, "assets"), path.join(buildDir, "assets"), {
  ignore: new Set(["sources"])
});
await copyDir(path.join(rootDir, "src"), path.join(buildDir, "src"));

if (mode === "prod") {
  await minifyHtmlFile(path.join(rootDir, "index.html"), path.join(buildDir, "index.html"), {
    stripDebug: true
  });
  await minifyCssFile(path.join(rootDir, "styles.css"), path.join(buildDir, "styles.css"));
  await minifyJsTree(path.join(buildDir, "src"));
} else {
  await fs.copyFile(path.join(rootDir, "index.html"), path.join(buildDir, "index.html"));
  await fs.copyFile(path.join(rootDir, "styles.css"), path.join(buildDir, "styles.css"));
}

await zipBuild(buildDir, zipPath);

console.log(`Mode: ${mode}`);
console.log(`Wrote ${zipPath}`);

async function copyDir(src, dest, options = {}) {
  const ignore = options.ignore || new Set();
  const entries = await fs.readdir(src, { withFileTypes: true });
  await fs.mkdir(dest, { recursive: true });
  for (const entry of entries) {
    if (ignore.has(entry.name)) {
      continue;
    }
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath, options);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function minifyHtmlFile(src, dest, options = {}) {
  const html = await fs.readFile(src, "utf8");
  const prepared = options.stripDebug ? stripDebugMarkup(html) : html;
  const output = await minifyHtml(prepared, {
    collapseWhitespace: true,
    removeComments: true,
    minifyCSS: true,
    minifyJS: true
  });
  await fs.writeFile(dest, output, "utf8");
}

function stripDebugMarkup(html) {
  return html.replace(/<!-- DEBUG-START -->[\s\S]*?<!-- DEBUG-END -->/g, "");
}

async function minifyCssFile(src, dest) {
  const css = await fs.readFile(src, "utf8");
  const output = new CleanCSS({}).minify(css).styles;
  await fs.writeFile(dest, output, "utf8");
}

async function minifyJsTree(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await minifyJsTree(fullPath);
      continue;
    }
    if (!entry.name.endsWith(".js")) {
      continue;
    }
    const code = await fs.readFile(fullPath, "utf8");
    const result = await minifyJs(code, { module: true });
    if (result.code) {
      await fs.writeFile(fullPath, result.code, "utf8");
    }
  }
}

async function zipBuild(sourceDir, outputPath) {
  await fs.rm(outputPath, { force: true });
  await new Promise((resolve, reject) => {
    const output = createWriteStream(outputPath);
    const archive = archiver("zip", { zlib: { level: 9 } });

    output.on("close", resolve);
    archive.on("error", reject);

    archive.pipe(output);
    archive.directory(sourceDir, false);
    archive.finalize();
  });
}
