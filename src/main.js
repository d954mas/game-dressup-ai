import { Renderer } from "./core/renderer.js";
import { loadJson } from "./core/utils.js";

const canvas = document.getElementById("scene");
const themeLabel = document.getElementById("theme-label");
const likesLabel = document.getElementById("likes-label");
const categoryBar = document.getElementById("category-bar");
const itemGrid = document.getElementById("item-grid");
const rateButton = document.getElementById("rate-btn");
const lastAward = document.getElementById("last-award");

const STORAGE_KEY = "marshmallow_dressup_v1";

const config = await loadJson("./src/data/config.json");
const itemsData = await loadJson("./src/data/items.json");
const themesData = await loadJson("./src/data/themes.json");

const items = itemsData.items;
const itemById = new Map(items.map((item) => [item.id, item]));

const renderer = new Renderer(canvas, config);
const state = initState();
let renderQueued = false;

buildCategoryBar();
setSelectedCategory(state.selectedCategory || config.categories[0].id);
updateUI();
await renderer.preload(getEquippedItems());
renderer.draw(getEquippedItems());

window.addEventListener("resize", () => queueRender());

rateButton.addEventListener("click", () => {
  const award = calculateLikesAward();
  state.likes += award;
  lastAward.textContent = `Last award: +${award}`;
  unlockItems();
  state.theme = pickNextTheme();
  updateUI();
  saveState();
});

function initState() {
  const stored = loadState();
  const likes = stored?.likes ?? 0;
  const unlocked = new Set(stored?.unlocked || []);

  for (const item of items) {
    if ((item.unlock?.likes ?? 0) <= likes) {
      unlocked.add(item.id);
    }
  }

  const equipped = stored?.equipped || buildDefaultEquipped(unlocked);
  const theme = pickThemeById(stored?.themeId) || pickRandomTheme();

  return {
    likes,
    unlocked,
    equipped,
    theme,
    selectedCategory: stored?.selectedCategory || config.categories[0].id
  };
}

function buildDefaultEquipped(unlocked) {
  const equipped = {};

  for (const category of config.categories) {
    const pool = items.filter((item) => item.category === category.id);

    if (category.multi) {
      const chosen = pool.filter((item) => unlocked.has(item.id)).slice(0, 2);
      equipped[category.id] = chosen.map((item) => item.id);
      continue;
    }

    const unlockedItems = pool.filter((item) => unlocked.has(item.id));
    const preferred = unlockedItems.find((item) => item.id !== category.noneItemId);
    const fallback = pool.find((item) => item.id === category.noneItemId) || pool[0];
    equipped[category.id] = (preferred || fallback)?.id || null;
  }

  return equipped;
}

function buildCategoryBar() {
  categoryBar.innerHTML = "";
  for (const category of config.categories) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = category.label;
    button.dataset.category = category.id;
    button.addEventListener("click", () => setSelectedCategory(category.id));
    categoryBar.appendChild(button);
  }
}

function setSelectedCategory(categoryId) {
  state.selectedCategory = categoryId;
  for (const button of categoryBar.querySelectorAll("button")) {
    button.classList.toggle("is-active", button.dataset.category === categoryId);
  }
  renderItemGrid(categoryId);
  saveState();
}

function renderItemGrid(categoryId) {
  itemGrid.innerHTML = "";
  const category = config.categories.find((entry) => entry.id === categoryId);
  if (!category) {
    return;
  }

  const pool = items
    .filter((item) => item.category === categoryId)
    .sort((a, b) => (a.unlock?.likes ?? 0) - (b.unlock?.likes ?? 0));

  for (const item of pool) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "item-card";

    const image = document.createElement("img");
    image.src = item.icon || "assets/ui/none.svg";
    image.alt = item.id;

    const label = document.createElement("span");
    label.textContent = labelForItem(item, category);

    const isUnlocked = state.unlocked.has(item.id);
    const isActive = isItemEquipped(category, item.id);

    if (isActive) {
      button.classList.add("is-active");
    }
    if (!isUnlocked) {
      button.classList.add("is-locked");
      const lock = document.createElement("span");
      lock.className = "lock";
      lock.textContent = `+${item.unlock?.likes ?? 0}`;
      button.appendChild(lock);
    }

    button.appendChild(image);
    button.appendChild(label);

    button.addEventListener("click", () => {
      if (!isUnlocked) {
        return;
      }

      if (category.multi) {
        toggleAccessory(item.id, categoryId);
      } else {
        equipSingle(item.id, categoryId);
      }
    });

    itemGrid.appendChild(button);
  }
}

function labelForItem(item, category) {
  if (category.noneItemId && item.id === category.noneItemId) {
    return "None";
  }
  return item.id.replace(/_/g, " ");
}

function isItemEquipped(category, itemId) {
  if (category.multi) {
    return (state.equipped[category.id] || []).includes(itemId);
  }
  return state.equipped[category.id] === itemId;
}

function equipSingle(itemId, categoryId) {
  if (state.equipped[categoryId] === itemId) {
    return;
  }

  state.equipped[categoryId] = itemId;
  rerenderScene();
  renderItemGrid(categoryId);
  saveState();
}

function toggleAccessory(itemId, categoryId) {
  const current = state.equipped[categoryId] || [];
  const index = current.indexOf(itemId);
  if (index >= 0) {
    current.splice(index, 1);
  } else {
    current.push(itemId);
  }

  state.equipped[categoryId] = current;
  rerenderScene();
  renderItemGrid(categoryId);
  saveState();
}

function rerenderScene() {
  const equippedItems = getEquippedItems();
  renderer.preload(equippedItems).then(() => renderer.draw(equippedItems));
}

function queueRender() {
  if (renderQueued) {
    return;
  }
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    renderer.resize();
    rerenderScene();
  });
}

function getEquippedItems() {
  const result = [];
  for (const category of config.categories) {
    const equippedValue = state.equipped[category.id];
    if (category.multi) {
      for (const id of equippedValue || []) {
        const item = itemById.get(id);
        if (item) {
          result.push(item);
        }
      }
    } else if (equippedValue) {
      const item = itemById.get(equippedValue);
      if (item && item.src) {
        result.push(item);
      }
    }
  }
  return result;
}

function calculateLikesAward() {
  const themeTags = state.theme?.tags || [];
  const equippedItems = getEquippedItems();

  let bonus = 0;
  for (const item of equippedItems) {
    if (matchesTags(item.tags || [], themeTags)) {
      bonus += 2;
    }
  }

  bonus = Math.min(bonus, 10);
  return 10 + bonus;
}

function matchesTags(itemTags, themeTags) {
  return itemTags.some((tag) => themeTags.includes(tag));
}

function unlockItems() {
  for (const item of items) {
    const threshold = item.unlock?.likes ?? 0;
    if (state.likes >= threshold) {
      state.unlocked.add(item.id);
    }
  }
}

function updateUI() {
  likesLabel.textContent = `Likes: ${state.likes}`;
  themeLabel.textContent = `Theme: ${state.theme?.label || "-"}`;
  renderItemGrid(state.selectedCategory);
}

function pickThemeById(themeId) {
  if (!themeId) {
    return null;
  }
  return themesData.themes.find((theme) => theme.id === themeId) || null;
}

function pickRandomTheme() {
  const themes = themesData.themes || [];
  if (!themes.length) {
    return { id: "default", label: "Any" };
  }
  const index = Math.floor(Math.random() * themes.length);
  return themes[index];
}

function pickNextTheme() {
  const themes = themesData.themes || [];
  if (themes.length <= 1) {
    return themes[0] || { id: "default", label: "Any" };
  }
  let next = pickRandomTheme();
  while (next.id === state.theme?.id) {
    next = pickRandomTheme();
  }
  return next;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function saveState() {
  const payload = {
    likes: state.likes,
    unlocked: [...state.unlocked],
    equipped: state.equipped,
    themeId: state.theme?.id || null,
    selectedCategory: state.selectedCategory
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}
