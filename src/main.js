import { Renderer } from "./core/renderer.js";
import { createPokiSdk } from "./core/poki.js";
import { loadJson } from "./core/utils.js";

const canvas = document.getElementById("scene");
const themeLabel = document.getElementById("theme-banner");
const likesLabel = document.querySelector("#likes-label .like-text");
const categoryBar = document.getElementById("category-bar");
const itemGrid = document.getElementById("item-grid");
const rateButton = document.getElementById("rate-btn");
const rateLabel = rateButton.querySelector("span");
const rateModal = document.getElementById("rate-modal");
const rateAward = document.getElementById("rate-award");
const rateTotal = document.getElementById("rate-total");
const nextThemeButton = document.getElementById("next-theme-btn");
const particleLayer = document.getElementById("particle-layer");

const STORAGE_KEY = "marshmallow_dressup_v1";
const RATE_COOLDOWN_DEFAULT_MS = 30000;
const RATE_COOLDOWN_EARLY_MS = 15000;

const config = await loadJson("./src/data/config.json");
const itemsData = await loadJson("./src/data/items.json");
const themesData = await loadJson("./src/data/themes.json");

const items = itemsData.items;
const itemById = new Map(items.map((item) => [item.id, item]));

const renderer = new Renderer(canvas, config);
const poki = createPokiSdk();
const state = initState();
let renderQueued = false;
let cooldownTimer = null;
let currentEquippedItems = getEquippedItems();
let animationId = null;
let inputsDisabled = false;
let hasGameplayStarted = false;

buildCategoryBar();
setSelectedCategory(state.selectedCategory || config.categories[0].id);
updateUI();
await renderer.preload(currentEquippedItems);
startBreathing();
restoreCooldown();
poki.ready.catch(() => {});

window.addEventListener("keydown", (event) => {
  if (["ArrowDown", "ArrowUp", " "].includes(event.key)) {
    event.preventDefault();
  }
});
window.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
  },
  { passive: false }
);

window.addEventListener("resize", () => queueRender());

rateButton.addEventListener("click", () => {
  if (rateButton.classList.contains("is-disabled")) {
    return;
  }
  ensureGameplayStart();
  poki.gameplayStop();
  const award = calculateLikesAward();
  state.likes += award;
  unlockItems();
  updateUI();
  saveState();
  openRateModal(award);
  startCooldown();
  burstHearts(award);
  popLikes();
});

nextThemeButton.addEventListener("click", () => {
  closeRateModal();
  state.theme = pickNextTheme();
  updateUI();
  saveState();
  poki.gameplayStart();
});

rateButton.addEventListener("animationend", () => {
  rateButton.classList.remove("rate-pulse");
});

function initState() {
  const stored = loadState();
  const likes = stored?.likes ?? 0;
  const unlocked = new Set();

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
    selectedCategory: stored?.selectedCategory || config.categories[0].id,
    cooldownEnd: stored?.cooldownEnd || null,
    cooldownDuration: stored?.cooldownDuration || null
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
    button.addEventListener("click", () => {
      ensureGameplayStart();
      setSelectedCategory(category.id);
    });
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

      ensureGameplayStart();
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
  currentEquippedItems = equippedItems;
  renderer.preload(equippedItems).then(() => renderer.draw(equippedItems, { breathScale: getBreathScale() }));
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
    equipped: state.equipped,
    themeId: state.theme?.id || null,
    selectedCategory: state.selectedCategory,
    cooldownEnd: state.cooldownEnd,
    cooldownDuration: state.cooldownDuration || null
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

function openRateModal(award) {
  rateAward.textContent = `+${award} likes`;
  rateTotal.textContent = `Total: ${state.likes}`;
  rateModal.classList.remove("is-hidden");
  rateButton.classList.add("is-disabled", "rate-pulse");
  rateButton.classList.remove("is-ready");
  rateButton.disabled = true;
}

function closeRateModal() {
  rateModal.classList.add("is-hidden");
  rateButton.classList.remove("rate-pulse");
}

function startCooldown() {
  const cooldownMs = state.likes < 100 ? RATE_COOLDOWN_EARLY_MS : RATE_COOLDOWN_DEFAULT_MS;
  state.cooldownEnd = Date.now() + cooldownMs;
  state.cooldownDuration = cooldownMs;
  saveState();
  updateCooldownUI();
  if (cooldownTimer) {
    clearInterval(cooldownTimer);
  }
  cooldownTimer = setInterval(updateCooldownUI, 250);
}

function restoreCooldown() {
  if (state.cooldownEnd && state.cooldownEnd > Date.now()) {
    updateCooldownUI();
    cooldownTimer = setInterval(updateCooldownUI, 250);
  } else {
    state.cooldownDuration = null;
    state.cooldownEnd = null;
    setRateReady();
  }
}

function updateCooldownUI() {
  if (!state.cooldownEnd) {
    setRateReady();
    return;
  }
  const remaining = Math.max(0, state.cooldownEnd - Date.now());
  const duration = state.cooldownDuration || RATE_COOLDOWN_DEFAULT_MS;
  const progress = 1 - remaining / duration;
  rateButton.style.setProperty("--rate-fill", Math.min(Math.max(progress, 0), 1));
  if (remaining > 0) {
    const seconds = Math.ceil(remaining / 1000);
    rateLabel.textContent = `Rate in ${seconds}s`;
    rateButton.classList.add("is-disabled");
    rateButton.classList.remove("is-ready");
    rateButton.disabled = true;
  } else {
    state.cooldownEnd = null;
    state.cooldownDuration = null;
    saveState();
    setRateReady();
    if (cooldownTimer) {
      clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
  }
}

function setRateReady() {
  rateButton.style.setProperty("--rate-fill", 1);
  rateLabel.textContent = "Rate";
  rateButton.classList.remove("is-disabled");
  rateButton.disabled = false;
  rateButton.classList.add("is-ready");
}

function setInputsDisabled(disabled) {
  inputsDisabled = disabled;
  document.body.classList.toggle("is-input-disabled", disabled);
}

function ensureGameplayStart() {
  if (!hasGameplayStarted) {
    hasGameplayStarted = true;
    poki.gameplayStart();
  }
}

export async function runCommercialBreak() {
  if (inputsDisabled) {
    return;
  }
  poki.gameplayStop();
  setInputsDisabled(true);
  await poki.commercialBreak(() => {
    setInputsDisabled(true);
  });
  setInputsDisabled(false);
  poki.gameplayStart();
}

export async function runRewardedBreak() {
  if (inputsDisabled) {
    return false;
  }
  poki.gameplayStop();
  setInputsDisabled(true);
  const success = await poki.rewardedBreak();
  setInputsDisabled(false);
  poki.gameplayStart();
  return success;
}

function startBreathing() {
  if (animationId) {
    cancelAnimationFrame(animationId);
  }
  const start = performance.now();
  const loop = (now) => {
    const elapsed = (now - start) / 1000;
    const breathScale = 1 + Math.sin(elapsed * Math.PI * 2 * 0.25) * 0.012;
    renderer.draw(currentEquippedItems, { breathScale });
    animationId = requestAnimationFrame(loop);
  };
  animationId = requestAnimationFrame(loop);
}

function getBreathScale() {
  return 1 + Math.sin(performance.now() / 1000 * Math.PI * 2 * 0.25) * 0.012;
}

function burstHearts(award) {
  const rect = rateButton.getBoundingClientRect();
  const containerRect = particleLayer.getBoundingClientRect();
  const originX = rect.left + rect.width / 2 - containerRect.left;
  const originY = rect.top + rect.height / 2 - containerRect.top;
  const count = Math.min(20, 6 + Math.floor(award / 2));

  for (let i = 0; i < count; i += 1) {
    const heart = document.createElement("div");
    heart.className = "heart-particle";
    const angle = Math.random() * Math.PI * 2;
    const distance = 40 + Math.random() * 60;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance - 30;
    const rot = (Math.random() * 40 - 20).toFixed(1);
    heart.style.left = `${originX}px`;
    heart.style.top = `${originY}px`;
    heart.style.setProperty("--dx", `${dx.toFixed(1)}px`);
    heart.style.setProperty("--dy", `${dy.toFixed(1)}px`);
    heart.style.setProperty("--rot", `${rot}deg`);
    particleLayer.appendChild(heart);

    heart.addEventListener("animationend", () => {
      heart.remove();
    });
  }
}

function popLikes() {
  likesLabel.classList.remove("like-pop");
  void likesLabel.offsetWidth;
  likesLabel.classList.add("like-pop");
}
