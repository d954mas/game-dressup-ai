#!/usr/bin/env node
import fs from "fs/promises";
import path from "path";
import sharp from "sharp";

const DEFAULT_PIVOT = { x: 384, y: 384 };
const DEFAULT_Z = {
  background: 0,
  body: 100,
  bottom: 200,
  top: 300,
  face: 400,
  accessories: 500,
};

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      args[key] = next;
      i += 1;
    } else {
      args[key] = true;
    }
  }
  return args;
}

function parseNumber(value, fallback) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseCsv(value) {
  if (!value) {
    return [];
  }
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function parsePivot(value) {
  if (!value) {
    return { ...DEFAULT_PIVOT };
  }
  const [x, y] = value.split(",").map((part) => Number(part.trim()));
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error(`Invalid pivot value: ${value}`);
  }
  return { x, y };
}

function toPosix(value) {
  return value.split(path.sep).join("/");
}

function formatJson(value, indentLevel = 0, indentStep = 3) {
  const pad = " ".repeat(indentLevel);
  if (value === null) {
    return "null";
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return "[]";
    }
    const inner = value
      .map((entry) => `${" ".repeat(indentLevel + indentStep)}${formatJson(entry, indentLevel + indentStep, indentStep)}`)
      .join(",\n");
    return `[\n${inner}\n${pad}]`;
  }
  const keys = Object.keys(value);
  if (keys.length === 0) {
    return "{}";
  }
  const inner = keys
    .map((key) => {
      const formattedValue = formatJson(value[key], indentLevel + indentStep, indentStep);
      return `${" ".repeat(indentLevel + indentStep)}${JSON.stringify(key)} : ${formattedValue}`;
    })
    .join(",\n");
  return `{\n${inner}\n${pad}}`;
}

function computeAlphaBounds(data, width, height, alphaThreshold) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > alphaThreshold) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX === -1) {
    return { left: 0, top: 0, width, height, empty: true };
  }
  return {
    left: minX,
    top: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    empty: false,
  };
}

function clampBounds(bounds, width, height) {
  const left = Math.max(0, Math.min(bounds.left, width - 1));
  const top = Math.max(0, Math.min(bounds.top, height - 1));
  const maxWidth = width - left;
  const maxHeight = height - top;
  const clampedWidth = Math.max(1, Math.min(bounds.width, maxWidth));
  const clampedHeight = Math.max(1, Math.min(bounds.height, maxHeight));
  return {
    left,
    top,
    width: clampedWidth,
    height: clampedHeight,
  };
}

function buildItem({
  id,
  category,
  src,
  layer,
  z,
  tags,
  pivot,
  offset,
  likes,
}) {
  return {
    id,
    category,
    src,
    icon: src,
    layer,
    z,
    tags,
    pivot,
    offset,
    unlock: { likes },
  };
}

function resolvePivot(options, cellWidth, cellHeight) {
  if (options.pivotMode === "center-bottom") {
    const offsetX = parseNumber(options.pivotOffsetX, 0);
    const offsetY = parseNumber(options.pivotOffsetY, 0);
    return {
      x: Math.round(cellWidth / 2 + offsetX),
      y: Math.round(cellHeight - offsetY),
    };
  }
  return options.pivot || { ...DEFAULT_PIVOT };
}

export async function prepareArt(options) {
  const input = options.input;
  if (!input) {
    throw new Error("Missing input");
  }
  const category = options.category;
  if (!category) {
    throw new Error("Missing category");
  }

  const outputDir = options.outputDir || `assets/${category}`;
  const configPath = options.configPath || "src/data/items.json";
  const layer = options.layer || category;
  const tags = options.tags || [];
  const likes = parseNumber(options.likes, 0);
  const pivot = options.pivot || { ...DEFAULT_PIVOT };
  const rows = Math.max(1, parseInt(parseNumber(options.rows, 1), 10));
  const cols = Math.max(1, parseInt(parseNumber(options.cols, 1), 10));
  const cellWidthArg = parseNumber(options.cellWidth, null);
  const cellHeightArg = parseNumber(options.cellHeight, null);
  const startX = parseNumber(options.startX, 0);
  const startY = parseNumber(options.startY, 0);
  const spacingX = parseNumber(options.spacingX, 0);
  const spacingY = parseNumber(options.spacingY, 0);
  const alphaThreshold = parseNumber(options.alphaThreshold, 0);
  const z =
    parseNumber(options.z, null) ??
    (DEFAULT_Z[category] !== undefined ? DEFAULT_Z[category] : 0);

  const namePrefix =
    options.namePrefix || path.basename(input, path.extname(input));
  const names = options.names || [];

  const source = sharp(input);
  const metadata = await source.metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error("Unable to read source image size.");
  }

  const strictGrid = Boolean(options.strictGrid);
  if (!cellWidthArg && metadata.width % cols !== 0) {
    if (strictGrid) {
      throw new Error(`Image width ${metadata.width} is not divisible by cols ${cols}. Use --cell-width.`);
    }
    console.warn(
      `Warning: width ${metadata.width} not divisible by cols ${cols}. Using floor cellWidth; extra pixels will be ignored.`
    );
  }
  if (!cellHeightArg && metadata.height % rows !== 0) {
    if (strictGrid) {
      throw new Error(`Image height ${metadata.height} is not divisible by rows ${rows}. Use --cell-height.`);
    }
    console.warn(
      `Warning: height ${metadata.height} not divisible by rows ${rows}. Using floor cellHeight; extra pixels will be ignored.`
    );
  }
  const cellWidth = cellWidthArg ?? Math.floor(metadata.width / cols);
  const cellHeight = cellHeightArg ?? Math.floor(metadata.height / rows);
  if (!cellWidth || !cellHeight) {
    throw new Error("Invalid cell size.");
  }

  await fs.mkdir(outputDir, { recursive: true });

  const configRaw = await fs.readFile(configPath, "utf8");
  const config = JSON.parse(configRaw);
  const items = Array.isArray(config.items) ? config.items : [];
  const existingBySrc = new Set(items.map((item) => item?.src).filter(Boolean));
  const existingById = new Set(items.map((item) => item?.id).filter(Boolean));

  const totalCells = rows * cols;
  const padSize = String(totalCells).length;

  const rowDefs = Array.isArray(options.rowDefs) ? options.rowDefs : null;
  if (rowDefs && rowDefs.length !== rows) {
    throw new Error(`rowDefs length ${rowDefs.length} must match rows ${rows}.`);
  }
  for (let row = 0; row < rows; row += 1) {
    const rowTop = rowDefs ? parseNumber(rowDefs[row]?.top, 0) : null;
    const rowHeight = rowDefs ? parseNumber(rowDefs[row]?.height, cellHeight) : null;
    for (let col = 0; col < cols; col += 1) {
      const index = row * cols + col;
      const name = names[index] || `${namePrefix}_${String(index + 1).padStart(padSize, "0")}`;
      if (!name) {
        throw new Error(`Missing name for cell ${index + 1}`);
      }
      const left = Math.round(startX + col * (cellWidth + spacingX));
      const top = rowDefs ? Math.round(rowTop) : Math.round(startY + row * (cellHeight + spacingY));
      const height = rowDefs ? Math.round(rowHeight) : cellHeight;
      const resolvedPivot = resolvePivot(options, cellWidth, height);
      if (left + cellWidth > metadata.width || top + height > metadata.height) {
        throw new Error(`Cell ${index + 1} exceeds source bounds. Check --start-* and --spacing-*.`);
      }
      console.log(
        `Cell ${index + 1}/${totalCells} (${row},${col}) -> extract left=${left} top=${top} w=${cellWidth} h=${height}`
      );

      const cell = source
        .clone()
        .extract({ left, top, width: cellWidth, height })
        .ensureAlpha();
      const { data, info } = await cell.raw().toBuffer({ resolveWithObject: true });
      const rawBounds = computeAlphaBounds(data, info.width, info.height, alphaThreshold);
      const bounds = rawBounds.empty
        ? { left: 0, top: 0, width: info.width, height: info.height }
        : clampBounds(rawBounds, info.width, info.height);
      console.log(
        `Trim ${name}: left=${bounds.left} top=${bounds.top} w=${bounds.width} h=${bounds.height}`
      );

      const trimmed = sharp(data, {
        raw: { width: info.width, height: info.height, channels: info.channels },
      }).extract(bounds);

      const outputPath = path.join(outputDir, `${name}.png`);
      await trimmed.png({
        compressionLevel: 9,
        adaptiveFiltering: true,
        palette: true,
        effort: 10,
      }).toFile(outputPath);
      console.log(`Wrote ${outputPath}`);

      const src = toPosix(path.join(outputDir, `${name}.png`));
      const id = name;

      if (!existingBySrc.has(src) && !existingById.has(id)) {
        items.push(
          buildItem({
            id,
            category,
            src,
            layer,
            z,
            tags,
            pivot: resolvedPivot,
            offset: { x: bounds.left, y: bounds.top },
            likes,
          })
        );
        existingBySrc.add(src);
        existingById.add(id);
        console.log(`Added item: ${id}`);
      } else {
        console.log(`Skipped existing item: ${id}`);
      }
    }
  }

  config.items = items;
  await fs.writeFile(configPath, `${formatJson(config)}\n`, "utf8");
  console.log(`Updated config: ${configPath}`);
}

function usage() {
  console.log(`Usage:
  node scripts/prepare-art.mjs --input assets/sources/body_1.png --category body --output-dir assets/body --rows 3 --cols 3 --name-prefix body_round

Options:
  --input           Source PNG file.
  --output-dir      Output directory for sliced PNGs (default: assets/<category>).
  --config          Items config JSON (default: src/data/items.json).
  --category        Item category (background/body/face/top/bottom/accessories).
  --layer           Render layer (default: same as category).
  --z               Z order (default: based on category).
  --tags            Comma-separated tags.
  --likes           Unlock likes (default: 0).
  --pivot           Pivot as "x,y" (default: 384,384).
  --rows            Grid rows (default: 1).
  --cols            Grid cols (default: 1).
  --cell-width      Cell width (optional).
  --cell-height     Cell height (optional).
  --start-x         Grid start X (default: 0).
  --start-y         Grid start Y (default: 0).
  --spacing-x       Grid spacing X (default: 0).
  --spacing-y       Grid spacing Y (default: 0).
  --row-defs        JSON array for per-row top/height.
  --pivot-mode      center-bottom for bottom-aligned pivot.
  --pivot-offset-x  Pivot offset on X (pixels).
  --pivot-offset-y  Pivot offset on Y from bottom (pixels).
  --strict-grid     Fail when size is not divisible (default: off).
  --name-prefix     Base file/id prefix when names are not provided.
  --names           Comma-separated names for each cell (overrides name-prefix).
  --alpha-threshold Alpha trim threshold (default: 0).
`);
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help || args.h) {
    usage();
    return;
  }

  const input = args.input || args.i;
  const category = args.category;
  const outputDir = args["output-dir"];
  const configPath = args.config;

  await prepareArt({
    input,
    category,
    outputDir,
    configPath,
    layer: args.layer,
    z: args.z,
    tags: parseCsv(args.tags),
    likes: args.likes,
    pivot: parsePivot(args.pivot),
    rows: args.rows,
    cols: args.cols,
    cellWidth: args["cell-width"],
    cellHeight: args["cell-height"],
    startX: args["start-x"],
    startY: args["start-y"],
    spacingX: args["spacing-x"],
    spacingY: args["spacing-y"],
    rowDefs: args["row-defs"] ? JSON.parse(args["row-defs"]) : null,
    strictGrid: args["strict-grid"],
    pivotMode: args["pivot-mode"],
    pivotOffsetX: args["pivot-offset-x"],
    pivotOffsetY: args["pivot-offset-y"],
    namePrefix: args["name-prefix"],
    names: parseCsv(args.names),
    alphaThreshold: args["alpha-threshold"],
  });
}

if (process.argv[1] && process.argv[1].includes("prepare-art.mjs")) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}
