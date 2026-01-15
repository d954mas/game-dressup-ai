#!/usr/bin/env node
import path from "path";
import { prepareArt } from "./prepare-art.mjs";

const configPath = "src/data/items.json";
const jobs = [
  {
    input: "assets/sources/body_1.png",
    category: "body",
    outputDir: "assets/body",
    rows: 3,
    cols: 3,
    cellWidth: 340,
    rowDefs: [
      { top: 667, height: 284 },
      { top: 388, height: 236 },
      { top: 62, height: 271 },
    ],
    startX: 1,
    spacingX: 1,
    namePrefix: "body_1",
    pivotMode: "center-bottom",
    pivotOffsetY: 12,
    alphaThreshold: 0,
  },
];

async function main() {
  for (const job of jobs) {
    await prepareArt({
      ...job,
      input: path.resolve(process.cwd(), job.input),
      configPath,
    });
  }
}

if (process.argv[1] && process.argv[1].includes("prepare-art-batch.mjs")) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}
