#!/usr/bin/env node
import path from "path";
import { prepareArt } from "./prepare-art.mjs";

const root = process.cwd();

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
  {
    input: "assets/sources/face_1.png",
    category: "face",
    outputDir: "assets/face",
    rows: 3,
    cols: 3,
    namePrefix: "face_1",
    pivot: { x: 384, y: 384 },
    alphaThreshold: 0,
  },
];

async function main() {
  for (const job of jobs) {
    await prepareArt({
      ...job,
      input: path.resolve(root, job.input),
    });
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
