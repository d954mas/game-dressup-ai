import { Renderer } from "./core/renderer.js";
import { loadJson } from "./core/utils.js";

const canvas = document.getElementById("scene");
const themeLabel = document.getElementById("theme-label");

const config = await loadJson("./data/config.json");
const itemsData = await loadJson("./data/items.json");
const themesData = await loadJson("./data/themes.json");

const renderer = new Renderer(canvas, config);
const equippedItems = pickDefaultItems(config, itemsData.items);

await renderer.preload(equippedItems);
renderer.draw(equippedItems);

if (themesData.themes && themesData.themes.length > 0) {
  themeLabel.textContent = `Theme: ${themesData.themes[0].label}`;
}

function pickDefaultItems(configData, items) {
  const result = [];

  for (const category of configData.categories) {
    const pool = items.filter((item) => item.category === category.id);

    if (category.id === "accessories") {
      result.push(...pool.slice(0, 2));
      continue;
    }

    const candidate = pool.find((item) => item.id !== category.noneItemId) || pool[0];
    if (candidate) {
      result.push(candidate);
    }
  }

  return result;
}
