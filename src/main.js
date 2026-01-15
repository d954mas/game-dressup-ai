import { Renderer } from "./core/renderer.js";
import { createPokiSdk } from "./core/poki.js";
import { loadJson } from "./core/utils.js";

const canvas = document.getElementById("scene");
const themeLabel = document.getElementById("theme-banner");
const sceneWrap = document.getElementById("scene-wrap");
const likesLabel = document.querySelector("#likes-label .like-text");
const categoryBar = document.getElementById("category-bar");
const itemGrid = document.getElementById("item-grid");
const colorPalette = document.getElementById("color-palette");
const rateButton = document.getElementById("rate-btn");
const rateModal = document.getElementById("rate-modal");
const unlockedList = document.getElementById("unlocked-list");
const nextUnlocks = document.getElementById("next-unlocks");
const newUnlocksLabel = document.getElementById("new-unlocks-label");
const nextUnlocksLabel = document.getElementById("next-unlocks-label");
const nextThemeButton = document.getElementById("next-theme-btn");
const particleLayer = document.getElementById("particle-layer");
const confettiLayer = document.getElementById("confetti-layer");
const battleStatus = document.getElementById("battle-status");
const battleGrid = document.getElementById("battle-grid");
const battlePlayerSlot = document.getElementById("battle-player-slot");
const battleOpponentSlot = document.getElementById("battle-opponent-slot");
const battlePlayer = document.getElementById("battle-player");
const battleOpponent = document.getElementById("battle-opponent");
const battlePlayerScore = document.getElementById("battle-player-score");
const battleOpponentScore = document.getElementById("battle-opponent-score");
const battleUnlocks = document.getElementById("battle-unlocks");
const tutorialHint = document.getElementById("tutorial-hint");
const tutorialBubble = tutorialHint.querySelector(".tutorial-bubble");
const rateCard = document.querySelector(".rate-card");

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
let battleTimers = [];
let actionAnim = null;
let audioCtx = null;
let lastSoundAt = 0;

buildCategoryBar();
setSelectedCategory(state.selectedCategory || config.categories[0].id);
updateUI();
await renderer.preload(currentEquippedItems);
startBreathing();
restoreCooldown();
poki.ready.catch(() => {});
maybeShowTutorial();
initDragScroll();

window.addEventListener("resize", () => {
  queueRender();
  positionTutorialHint();
});
window.addEventListener("orientationchange", () => positionTutorialHint());

window.addEventListener("keydown", (event) => {
  if (["ArrowDown", "ArrowUp", " "].includes(event.key)) {
    event.preventDefault();
  }
});
window.addEventListener(
  "wheel",
  (event) => {
    const target = event.target;
    if (
      target.closest("#category-bar") ||
      target.closest("#item-grid") ||
      target.closest(".modal-grid") ||
      target.closest(".modal-card")
    ) {
      return;
    }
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
  playSound("rate");
  poki.gameplayStop();
  const award = calculateLikesAward();
  state.lastRated = normalizeEquipped(state.equipped);
  const newlyUnlocked = getUnlocksForLikes(state.likes + award);
  openRateModal(award, newlyUnlocked);
  startCooldown();
  burstHearts(award);
  burstStars(award);
  completeTutorial();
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
  const baseColors = buildDefaultColors();
  const storedColors = stored?.colors || {};
  const colors = { ...baseColors, ...storedColors };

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
    colors,
    selectedCategory: stored?.selectedCategory || config.categories[0].id,
    cooldownEnd: stored?.cooldownEnd || null,
    cooldownDuration: stored?.cooldownDuration || null,
    tutorialSeen: stored?.tutorialSeen || false,
    tutorialStep: stored?.tutorialStep || "select",
    lastRated: stored?.lastRated || normalizeEquipped(equipped),
    usedItems: new Set(stored?.usedItems || [])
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

function buildDefaultColors() {
  const palettes = config.colorPalettes || {};
  const defaults = {};
  for (const [categoryId, palette] of Object.entries(palettes)) {
    const defaultEntry = palette.find((entry) => entry.default) || palette[0];
    defaults[categoryId] = defaultEntry?.color ?? null;
  }
  return defaults;
}

function buildCategoryBar() {
  categoryBar.innerHTML = "";
  for (const category of config.categories) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", category.label);
    button.title = category.label;
    const icon = document.createElement("span");
    icon.className = `cat-icon cat-${category.id}`;
    icon.setAttribute("aria-hidden", "true");
    button.appendChild(icon);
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
  renderColorPalette(categoryId);
  saveState();
}

function renderColorPalette(categoryId) {
  if (!colorPalette) {
    return;
  }
  const palette = config.colorPalettes?.[categoryId];
  if (!palette || palette.length === 0) {
    colorPalette.classList.add("is-hidden");
    colorPalette.innerHTML = "";
    return;
  }
  colorPalette.classList.remove("is-hidden");
  colorPalette.innerHTML = "";
  const activeColor = state.colors?.[categoryId] ?? null;
  for (const entry of palette) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "color-swatch";
    button.setAttribute("aria-label", entry.id || "color");
    if (entry.color) {
      button.style.setProperty("--swatch-color", entry.color);
    } else {
      button.classList.add("is-none");
    }
    button.classList.toggle("is-active", activeColor === (entry.color ?? null));
    button.addEventListener("click", () => {
      ensureGameplayStart();
      setCategoryColor(categoryId, entry.color ?? null);
    });
    colorPalette.appendChild(button);
  }
}

function setCategoryColor(categoryId, color) {
  if (!state.colors) {
    state.colors = {};
  }
  if ((state.colors[categoryId] ?? null) === color) {
    return;
  }
  state.colors[categoryId] = color;
  rerenderScene();
  renderColorPalette(categoryId);
  saveState();
  updateRateAvailability();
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
    label.className = "sr-only";
    label.textContent = labelForItem(item, category);

    const isUnlocked = state.unlocked.has(item.id);
    const isActive = isItemEquipped(category, item.id);
    const isNew = isUnlocked && !state.usedItems.has(item.id) && item.id !== category.noneItemId;

    if (isActive) {
      button.classList.add("is-active");
    }
    if (isNew) {
      button.classList.add("is-new");
    }
    if (!isUnlocked) {
      button.classList.add("is-locked");
      const lock = document.createElement("span");
      lock.className = "lock";
      const icon = document.createElement("span");
      icon.className = "like-icon";
      icon.setAttribute("aria-hidden", "true");
      const value = document.createElement("span");
      value.textContent = `${item.unlock?.likes ?? 0}`;
      lock.appendChild(icon);
      lock.appendChild(value);
      button.appendChild(lock);
    }

    button.appendChild(image);
    button.appendChild(label);

    if (isNew) {
      const tag = document.createElement("div");
      tag.className = "new-tag";
      tag.textContent = "NEW";
      button.appendChild(tag);
    }

    button.addEventListener("click", () => {
      if (!isUnlocked) {
        bounceLockedCard(button);
        playSound("locked");
        return;
      }

      ensureGameplayStart();
      if (category.multi) {
        toggleAccessory(item.id, categoryId, button);
      } else {
        equipSingle(item.id, categoryId, button);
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

function isNoneItem(categoryId, itemId) {
  const category = config.categories.find((entry) => entry.id === categoryId);
  return category?.noneItemId ? category.noneItemId === itemId : false;
}

function equipSingle(itemId, categoryId, sourceButton) {
  const previousId = state.equipped[categoryId];
  if (previousId === itemId) {
    return;
  }

  state.equipped[categoryId] = itemId;
  markItemUsed(itemId);
  if (isNoneItem(categoryId, itemId)) {
    triggerUnequipFeedback(previousId, sourceButton);
  } else {
    triggerEquipFeedback(itemId, sourceButton);
  }
  rerenderScene();
  renderItemGrid(categoryId);
  saveState();
  updateRateAvailability();
  advanceTutorialAfterItem();
}

function toggleAccessory(itemId, categoryId, sourceButton) {
  const current = state.equipped[categoryId] || [];
  const index = current.indexOf(itemId);
  if (index >= 0) {
    current.splice(index, 1);
    triggerUnequipFeedback(itemId, sourceButton);
  } else {
    current.push(itemId);
    markItemUsed(itemId);
    triggerEquipFeedback(itemId, sourceButton);
  }

  state.equipped[categoryId] = current;
  rerenderScene();
  renderItemGrid(categoryId);
  saveState();
  updateRateAvailability();
  advanceTutorialAfterItem();
}

function rerenderScene() {
  const equippedItems = getEquippedItems();
  currentEquippedItems = equippedItems;
  renderer
    .preload(equippedItems)
    .then(() => renderer.draw(equippedItems, buildRenderOptions()));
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

function buildRandomOpponentItems() {
  const result = [];
  for (const category of config.categories) {
    const pool = items.filter(
      (item) => item.category === category.id && state.unlocked.has(item.id)
    );
    if (!pool.length) {
      continue;
    }
    if (category.multi) {
      const maxCount = Math.min(2, pool.length);
      const count = Math.random() < 0.4 ? 0 : 1 + Math.floor(Math.random() * maxCount);
      const shuffled = [...pool].sort(() => Math.random() - 0.5);
      result.push(...shuffled.slice(0, count));
      continue;
    }
    const nonNone = category.noneItemId
      ? pool.filter((item) => item.id !== category.noneItemId)
      : pool;
    const pickPool = nonNone.length ? nonNone : pool;
    const choice = pickPool[Math.floor(Math.random() * pickPool.length)];
    if (choice) {
      result.push(choice);
    }
  }
  return result.filter((item) => item && item.src);
}

function calculateLikesAward() {
  const themeTags = state.theme?.tags || [];
  const equippedItems = getEquippedItems();
  const changeBonus = Math.min(3, getChangeCount()) * 10;

  let bonus = 0;
  for (const item of equippedItems) {
    if (matchesTags(item.tags || [], themeTags)) {
      bonus += 2;
    }
  }

  bonus = Math.min(bonus, 60);
  return 120 + bonus + changeBonus;
}

function matchesTags(itemTags, themeTags) {
  return itemTags.some((tag) => themeTags.includes(tag));
}

function unlockItems() {
  const newlyUnlocked = [];
  for (const item of items) {
    const threshold = item.unlock?.likes ?? 0;
    if (state.likes >= threshold && !state.unlocked.has(item.id)) {
      state.unlocked.add(item.id);
      newlyUnlocked.push(item);
    }
  }
  return newlyUnlocked;
}

function getUnlocksForLikes(targetLikes) {
  return items.filter((item) => {
    const threshold = item.unlock?.likes ?? 0;
    return threshold <= targetLikes && !state.unlocked.has(item.id);
  });
}

function applyAwardAndUnlock(award, newlyUnlocked) {
  state.likes += award;
  for (const item of newlyUnlocked) {
    state.unlocked.add(item.id);
  }
  updateUI();
  saveState();
  launchLikesToCounter(award);
  popLikes();
  playSound("unlock");
  triggerCharacterBounce(0.9, 260);
  triggerSceneBounce();
}

function updateUI() {
  likesLabel.textContent = `${state.likes}`;
  themeLabel.textContent = `${state.theme?.label || "-"}`;
  renderItemGrid(state.selectedCategory);
  renderColorPalette(state.selectedCategory);
  updateUnlockProgress();
  updateRateAvailability();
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
    colors: state.colors,
    cooldownEnd: state.cooldownEnd,
    cooldownDuration: state.cooldownDuration || null,
    tutorialSeen: state.tutorialSeen,
    tutorialStep: state.tutorialStep,
    lastRated: state.lastRated,
    usedItems: [...state.usedItems]
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

function openRateModal(award, newlyUnlocked) {
  nextThemeButton.disabled = true;
  nextThemeButton.classList.add("is-hidden");
  battleStatus.textContent = "Searching...";
  battleGrid.classList.add("is-hidden");
  battleUnlocks.classList.add("is-hidden");
  battlePlayerScore.textContent = "0";
  battleOpponentScore.textContent = "0";
  battlePlayerSlot.classList.remove("is-winner");
  battleOpponentSlot.classList.remove("is-loser");
  setupBattleImages(buildRandomOpponentItems());
  rateModal.classList.remove("is-hidden");
  rateButton.classList.add("is-disabled", "rate-pulse");
  rateButton.classList.remove("is-ready");
  rateButton.disabled = true;
  runBattleSequence(award, newlyUnlocked);
}

function closeRateModal() {
  rateModal.classList.add("is-hidden");
  rateButton.classList.remove("rate-pulse");
  nextThemeButton.classList.remove("is-hidden");
  battleTimers.forEach((timer) => clearTimeout(timer));
  battleTimers = [];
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
    updateRateAvailability();
    return;
  }
  const remaining = Math.max(0, state.cooldownEnd - Date.now());
  const duration = state.cooldownDuration || RATE_COOLDOWN_DEFAULT_MS;
  const progress = 1 - remaining / duration;
  rateButton.style.setProperty("--rate-fill", Math.min(Math.max(progress, 0), 1));
  if (remaining > 0) {
    const seconds = Math.ceil(remaining / 1000);
    rateButton.setAttribute("aria-label", `Rate in ${seconds}s`);
    rateButton.classList.add("is-disabled");
    rateButton.classList.remove("is-ready");
    rateButton.disabled = true;
  } else {
    state.cooldownEnd = null;
    state.cooldownDuration = null;
    saveState();
    updateRateAvailability();
    if (cooldownTimer) {
      clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
  }
}

function setRateReady() {
  rateButton.style.setProperty("--rate-fill", 1);
  rateButton.setAttribute("aria-label", "Rate");
  updateRateAvailability();
}

function setInputsDisabled(disabled) {
  inputsDisabled = disabled;
  document.body.classList.toggle("is-input-disabled", disabled);
}

function ensureGameplayStart() {
  if (!hasGameplayStarted) {
    hasGameplayStarted = true;
    poki.gameplayStart();
    initAudio();
  }
}

function updateRateAvailability() {
  if (state.cooldownEnd && state.cooldownEnd > Date.now()) {
    return;
  }
  rateButton.style.setProperty("--rate-fill", 1);
  rateButton.setAttribute("aria-label", "Rate");
  rateButton.classList.remove("is-disabled");
  rateButton.disabled = false;
  rateButton.classList.add("is-ready");
}

function markItemUsed(itemId) {
  state.usedItems.add(itemId);
}

function setupBattleImages(opponentItems) {
  const dataUrl = canvas.toDataURL("image/png");
  battlePlayer.src = dataUrl;
  if (!opponentItems || opponentItems.length === 0) {
    battleOpponent.src = dataUrl;
    return;
  }
  renderer
    .preload(opponentItems)
    .then(() => {
      const size = renderer.designSize || config.designSize || 768;
      const tempCanvas = document.createElement("canvas");
      tempCanvas.width = size;
      tempCanvas.height = size;
      renderer.drawToCanvas(opponentItems, {}, tempCanvas);
      battleOpponent.src = tempCanvas.toDataURL("image/png");
    })
    .catch(() => {
      battleOpponent.src = dataUrl;
    });
}

function runBattleSequence(award, newlyUnlocked) {
  const searchTimer = setTimeout(() => {
    battleStatus.textContent = "";
    battleGrid.classList.remove("is-hidden");
    const playerTarget = award;
    const opponentTarget = Math.max(0, playerTarget - (20 + Math.floor(Math.random() * 40)));
    animateCount(battlePlayerScore, playerTarget, 900);
    animateCount(battleOpponentScore, opponentTarget, 900);
    const finishTimer = setTimeout(() => {
      battlePlayerSlot.classList.add("is-winner");
      battleOpponentSlot.classList.add("is-loser");
      battleUnlocks.classList.remove("is-hidden");
      battleUnlocks.classList.remove("win-pop");
      void battleUnlocks.offsetWidth;
      battleUnlocks.classList.add("win-pop");
      renderModalUnlocks(newlyUnlocked);
      burstWinHearts();
      burstWinSparkles();
      launchVictoryConfetti();
      nextThemeButton.disabled = false;
      nextThemeButton.classList.remove("is-hidden");
      const applyTimer = setTimeout(() => {
        applyAwardAndUnlock(award, newlyUnlocked);
      }, 200);
      battleTimers.push(applyTimer);
    }, 1100);
    battleTimers.push(finishTimer);
  }, 900);
  battleTimers.push(searchTimer);
}

function animateCount(node, target, duration) {
  const start = performance.now();
  const from = 0;
  const tick = (now) => {
    const progress = Math.min((now - start) / duration, 1);
    const value = Math.round(from + (target - from) * easeOutCubic(progress));
    node.textContent = value.toString();
    if (progress < 1) {
      requestAnimationFrame(tick);
    }
  };
  requestAnimationFrame(tick);
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function burstWinHearts() {
  const rect = battlePlayerSlot.getBoundingClientRect();
  const containerRect = rateModal.getBoundingClientRect();
  const originX = rect.left + rect.width / 2 - containerRect.left;
  const originY = rect.top + rect.height / 2 - containerRect.top;
  const count = 10;

  for (let i = 0; i < count; i += 1) {
    const heart = document.createElement("div");
    heart.className = "heart-particle";
    const angle = Math.random() * Math.PI * 2;
    const distance = 30 + Math.random() * 60;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance - 20;
    const rot = (Math.random() * 40 - 20).toFixed(1);
    heart.style.left = `${originX}px`;
    heart.style.top = `${originY}px`;
    heart.style.setProperty("--dx", `${dx.toFixed(1)}px`);
    heart.style.setProperty("--dy", `${dy.toFixed(1)}px`);
    heart.style.setProperty("--rot", `${rot}deg`);
    rateModal.appendChild(heart);

    heart.addEventListener("animationend", () => {
      heart.remove();
    });
  }
}

function burstWinSparkles() {
  const rect = battlePlayerSlot.getBoundingClientRect();
  const containerRect = rateModal.getBoundingClientRect();
  const originX = rect.left + rect.width / 2 - containerRect.left;
  const originY = rect.top + rect.height / 2 - containerRect.top;
  const count = 8;

  for (let i = 0; i < count; i += 1) {
    const sparkle = document.createElement("div");
    sparkle.className = "battle-sparkle";
    const angle = Math.random() * Math.PI * 2;
    const distance = 20 + Math.random() * 50;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance - 10;
    const rot = (Math.random() * 40 - 20).toFixed(1);
    sparkle.style.left = `${originX}px`;
    sparkle.style.top = `${originY}px`;
    sparkle.style.setProperty("--dx", `${dx.toFixed(1)}px`);
    sparkle.style.setProperty("--dy", `${dy.toFixed(1)}px`);
    sparkle.style.setProperty("--rot", `${rot}deg`);
    rateModal.appendChild(sparkle);

    sparkle.addEventListener("animationend", () => {
      sparkle.remove();
    });
  }
}

function launchVictoryConfetti() {
  if (!confettiLayer) {
    return;
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  const pieces = 64;
  const fallBase = height + 220;

  for (let i = 0; i < pieces; i += 1) {
    const isHeart = Math.random() < 0.6;
    const piece = document.createElement("div");
    piece.className = isHeart ? "confetti-heart" : "confetti-star";

    const size = 16 + Math.random() * 16;
    const left = Math.random() * width;
    const top = -60 - Math.random() * (height * 0.25);
    const drift = (Math.random() * 2 - 1) * 140;
    const fall = fallBase + Math.random() * 220;
    const rot = Math.random() * 220 - 110;
    const duration = 1400 + Math.random() * 900;
    const delay = Math.random() * 250;

    piece.style.width = `${size}px`;
    piece.style.height = `${size}px`;
    piece.style.left = `${left}px`;
    piece.style.top = `${top}px`;
    piece.style.setProperty("--drift", `${drift.toFixed(1)}px`);
    piece.style.setProperty("--fall", `${fall.toFixed(1)}px`);
    piece.style.setProperty("--rot", `${rot.toFixed(1)}deg`);
    piece.style.animationDuration = `${duration.toFixed(0)}ms`;
    piece.style.animationDelay = `${delay.toFixed(0)}ms`;
    confettiLayer.appendChild(piece);

    piece.addEventListener("animationend", () => {
      piece.remove();
    });
  }
}

function normalizeEquipped(equipped) {
  const normalized = {};
  for (const category of config.categories) {
    const value = equipped[category.id];
    if (category.multi) {
      normalized[category.id] = [...(value || [])].sort();
    } else {
      normalized[category.id] = value || null;
    }
  }
  return normalized;
}

function getChangeCount() {
  const current = normalizeEquipped(state.equipped);
  const lastRated = state.lastRated || {};
  let count = 0;

  for (const category of config.categories) {
    const id = category.id;
    const currentValue = current[id];
    const lastValue = lastRated[id];
    if (category.multi) {
      const currentSet = new Set(currentValue || []);
      const lastSet = new Set(lastValue || []);
      for (const val of currentSet) {
        if (!lastSet.has(val)) {
          count += 1;
        }
      }
      for (const val of lastSet) {
        if (!currentSet.has(val)) {
          count += 1;
        }
      }
    } else if (currentValue !== lastValue) {
      count += 1;
    }
  }

  return count;
}

function advanceTutorialAfterItem() {
  if (state.tutorialSeen || state.tutorialStep !== "select") {
    return;
  }
  state.tutorialStep = "rate";
  saveState();
  updateTutorialContent();
  positionTutorialHint();
}

function completeTutorial() {
  if (state.tutorialSeen) {
    return;
  }
  state.tutorialSeen = true;
  saveState();
  tutorialHint.classList.add("is-hidden");
}

function updateTutorialContent() {
  if (state.tutorialStep === "rate") {
    tutorialBubble.textContent = "Press Rate to get likes!";
    tutorialHint.dataset.pos = "top";
    return;
  }
  tutorialBubble.textContent = "Pick any item to start!";
  tutorialHint.dataset.pos = "bottom";
}

function positionTutorialHint() {
  if (state.tutorialSeen) {
    tutorialHint.classList.add("is-hidden");
    return;
  }
  const target = state.tutorialStep === "rate" ? rateButton : itemGrid;
  if (!target) {
    return;
  }
  const rect = target.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = state.tutorialStep === "rate" ? rect.top - 10 : rect.bottom + 10;
  tutorialHint.style.left = `${x}px`;
  tutorialHint.style.top = `${y}px`;
}

function maybeShowTutorial() {
  if (state.tutorialSeen) {
    return;
  }
  tutorialHint.classList.remove("is-hidden");
  updateTutorialContent();
  requestAnimationFrame(() => positionTutorialHint());
  localStorage.removeItem("marshmallow_tutorial_seen");
}

function initDragScroll() {
  const scrollables = [categoryBar, colorPalette, itemGrid, unlockedList, nextUnlocks, rateCard].filter(Boolean);
  scrollables.forEach((element) => enableDragScroll(element));
  enableWheelScroll(categoryBar, "horizontal");
  enableWheelScroll(colorPalette, "horizontal");
  enableWheelScroll(unlockedList, "horizontal");
  enableWheelScroll(nextUnlocks, "horizontal");
}

function enableDragScroll(element) {
  let isDown = false;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let startScrollLeft = 0;
  let startScrollTop = 0;

  element.addEventListener("dragstart", (event) => {
    event.preventDefault();
  });

  element.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    isDown = true;
    dragging = false;
    element.dataset.dragging = "0";
    startX = event.clientX;
    startY = event.clientY;
    startScrollLeft = element.scrollLeft;
    startScrollTop = element.scrollTop;
    const onMove = (moveEvent) => {
      if (!isDown) {
        return;
      }
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) < 4) {
        return;
      }
      dragging = true;
      moveEvent.preventDefault();
      element.scrollLeft = startScrollLeft - dx;
      element.scrollTop = startScrollTop - dy;
    };
    const endDrag = () => {
      if (!isDown) {
        return;
      }
      isDown = false;
      if (dragging) {
        element.dataset.dragging = "1";
      }
      dragging = false;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("pointercancel", endDrag);
    };

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
  });
  element.addEventListener(
    "click",
    (event) => {
      if (element.dataset.dragging === "1") {
        event.preventDefault();
        event.stopPropagation();
        element.dataset.dragging = "0";
      }
    },
    true
  );
}

function enableWheelScroll(element, axis = "vertical") {
  if (!element) {
    return;
  }
  element.addEventListener(
    "wheel",
    (event) => {
      if (axis === "horizontal") {
        const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
        element.scrollLeft += delta;
        event.preventDefault();
      }
    },
    { passive: false }
  );
}

function updateUnlockProgress() {
  const nextThreshold = getNextThreshold();
  if (!nextThreshold) {
    return;
  }
}

function getNextThreshold() {
  let next = null;
  for (const item of items) {
    const threshold = item.unlock?.likes ?? 0;
    if (threshold > state.likes) {
      if (next === null || threshold < next) {
        next = threshold;
      }
    }
  }
  return next;
}

function renderModalUnlocks(newlyUnlocked) {
  unlockedList.innerHTML = "";
  nextUnlocks.innerHTML = "";

  if (!newlyUnlocked.length) {
    unlockedList.classList.add("is-hidden");
    newUnlocksLabel.classList.add("is-hidden");
  } else {
    unlockedList.classList.remove("is-hidden");
    newUnlocksLabel.classList.remove("is-hidden");
    renderItemCards(unlockedList, newlyUnlocked, false, true);
  }

  nextUnlocks.classList.add("is-hidden");
  nextUnlocksLabel.classList.add("is-hidden");
}

function renderItemCards(container, list, showUnlockTag = false, showNewTag = false) {
  for (const item of list) {
    if (!item.src) {
      continue;
    }
    const card = document.createElement("div");
    card.className = "modal-item";
    if (showNewTag) {
      card.classList.add("unlock-pop");
    }
    const badge = document.createElement("span");
    badge.className = `cat-icon cat-${item.category}`;
    badge.setAttribute("aria-hidden", "true");
    const img = document.createElement("img");
    img.src = item.icon || item.src;
    img.alt = item.id;
    const label = document.createElement("div");
    label.className = "sr-only";
    label.textContent = item.id.replace(/_/g, " ");
    card.title = item.id.replace(/_/g, " ");
    if (showUnlockTag) {
      const tag = document.createElement("div");
      tag.className = "unlock-tag";
      const icon = document.createElement("span");
      icon.className = "like-icon";
      icon.setAttribute("aria-hidden", "true");
      const value = document.createElement("span");
      value.textContent = `${item.unlock?.likes ?? 0}`;
      tag.appendChild(icon);
      tag.appendChild(value);
      card.appendChild(tag);
    }
    if (showNewTag) {
      const tag = document.createElement("div");
      tag.className = "new-tag";
      tag.textContent = "NEW";
      card.appendChild(tag);
    }
    card.appendChild(badge);
    card.appendChild(img);
    card.appendChild(label);
    container.appendChild(card);
  }
}

function getNextUnlockGroups(limit) {
  const thresholds = new Map();
  for (const item of items) {
    const threshold = item.unlock?.likes ?? 0;
    if (threshold > state.likes) {
      if (!thresholds.has(threshold)) {
        thresholds.set(threshold, []);
      }
      thresholds.get(threshold).push(item);
    }
  }
  const sorted = [...thresholds.entries()].sort((a, b) => a[0] - b[0]);
  return sorted.slice(0, limit).map(([threshold, groupItems]) => ({
    threshold,
    items: groupItems
  }));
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

function initAudio() {
  if (audioCtx) {
    return;
  }
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) {
    return;
  }
  audioCtx = new AudioContext();
}

function playSound(type) {
  if (!audioCtx) {
    initAudio();
  }
  if (!audioCtx) {
    return;
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  const now = performance.now();
  if (now - lastSoundAt < 60) {
    return;
  }
  lastSoundAt = now;

  switch (type) {
    case "equip":
      playTone(520, 0.14, "triangle", 0.12);
      playTone(760, 0.08, "sine", 0.09, 0.04);
      break;
    case "unequip":
      playTone(260, 0.12, "triangle", 0.1);
      playTone(420, 0.08, "sine", 0.08, 0.04);
      break;
    case "rate":
      playTone(380, 0.18, "triangle", 0.16);
      playTone(620, 0.14, "sine", 0.12, 0.06);
      break;
    case "unlock":
      playTone(420, 0.22, "triangle", 0.16);
      playTone(740, 0.18, "sine", 0.12, 0.08);
      playTone(980, 0.12, "sine", 0.1, 0.12);
      break;
    case "locked":
      playTone(180, 0.08, "square", 0.08);
      break;
    default:
      break;
  }
}

function playTone(freq, duration, type, volume, delay = 0) {
  const startAt = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startAt);
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(volume, startAt + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.05);
}

function startBreathing() {
  if (animationId) {
    cancelAnimationFrame(animationId);
  }
  const loop = () => {
    renderer.draw(currentEquippedItems, buildRenderOptions());
    animationId = requestAnimationFrame(loop);
  };
  animationId = requestAnimationFrame(loop);
}

function getBreathScale() {
  return 1 + Math.sin(performance.now() / 1000 * Math.PI * 2 * 0.25) * 0.012;
}

function buildRenderOptions() {
  const action = getActionTransform();
  return {
    breathScale: getBreathScale(),
    squashX: action.squashX,
    squashY: action.squashY,
    rotate: action.rotate,
    tints: buildTintOptions()
  };
}

function buildTintOptions() {
  const tints = {};
  for (const [categoryId, color] of Object.entries(state.colors || {})) {
    if (color) {
      tints[categoryId] = color;
    }
  }
  return tints;
}

function triggerEquipFeedback(itemId, sourceButton) {
  const item = itemById.get(itemId);
  if (sourceButton) {
    popItemButton(sourceButton);
  }
  triggerCharacterBounce(1, 240);
  triggerSceneBounce();
  if (item) {
    launchItemFly(item, sourceButton);
  }
  burstEquipSparkles();
  spawnSceneFlash();
  playSound("equip");
}

function triggerUnequipFeedback(itemId, sourceButton) {
  if (sourceButton) {
    popItemButtonOff(sourceButton);
  }
  triggerCharacterBounce(0.7, 200);
  triggerSceneBounce();
  const item = itemById.get(itemId);
  if (item) {
    launchItemReturn(item, sourceButton);
  }
  spawnScenePuff();
  playSound("unequip");
}

function triggerCharacterBounce(strength = 1, duration = 240) {
  actionAnim = {
    start: performance.now(),
    duration,
    strength
  };
}

function getActionTransform() {
  if (!actionAnim) {
    return { squashX: 1, squashY: 1, rotate: 0 };
  }
  const now = performance.now();
  const progress = Math.min((now - actionAnim.start) / actionAnim.duration, 1);
  if (progress >= 1) {
    actionAnim = null;
    return { squashX: 1, squashY: 1, rotate: 0 };
  }
  const bounce = Math.sin(progress * Math.PI);
  const strength = actionAnim.strength ?? 1;
  const squashX = 1 + bounce * 0.08 * strength;
  const squashY = 1 - bounce * 0.06 * strength;
  const rotate = (bounce * 2.5 * Math.PI * strength) / 180;
  return { squashX, squashY, rotate };
}

function triggerSceneBounce() {
  if (!sceneWrap) {
    return;
  }
  sceneWrap.classList.remove("scene-bounce");
  void sceneWrap.offsetWidth;
  sceneWrap.classList.add("scene-bounce");
}

function popItemButton(button) {
  button.classList.remove("item-pop");
  void button.offsetWidth;
  button.classList.add("item-pop");
}

function popItemButtonOff(button) {
  button.classList.remove("item-pop-off");
  void button.offsetWidth;
  button.classList.add("item-pop-off");
}

function bounceLockedCard(button) {
  button.classList.remove("locked-bump");
  void button.offsetWidth;
  button.classList.add("locked-bump");
}

function spawnSceneFlash() {
  if (!sceneWrap) {
    return;
  }
  const flash = document.createElement("div");
  flash.className = "scene-flash";
  sceneWrap.appendChild(flash);
  flash.addEventListener("animationend", () => {
    flash.remove();
  });
}

function spawnScenePuff() {
  if (!sceneWrap) {
    return;
  }
  const puff = document.createElement("div");
  puff.className = "scene-puff";
  sceneWrap.appendChild(puff);
  puff.addEventListener("animationend", () => {
    puff.remove();
  });
}

function getSceneCenter() {
  if (!sceneWrap) {
    return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  }
  const rect = sceneWrap.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function launchItemFly(item, sourceButton) {
  if (!sourceButton) {
    return;
  }
  const sourceRect = sourceButton.getBoundingClientRect();
  const target = getSceneCenter();
  const startX = sourceRect.left + sourceRect.width / 2;
  const startY = sourceRect.top + sourceRect.height / 2;
  const dx = target.x - startX;
  const dy = target.y - startY;
  const flyer = document.createElement("div");
  flyer.className = "flying-item";
  const img = document.createElement("img");
  img.src = item.icon || item.src || "assets/ui/none.svg";
  img.alt = item.id;
  flyer.appendChild(img);
  flyer.style.left = `${startX}px`;
  flyer.style.top = `${startY}px`;
  flyer.style.setProperty("--tx", `${dx.toFixed(1)}px`);
  flyer.style.setProperty("--ty", `${dy.toFixed(1)}px`);
  flyer.style.setProperty("--rot", `${(Math.random() * 40 - 20).toFixed(1)}deg`);
  document.body.appendChild(flyer);
  flyer.addEventListener("animationend", () => {
    flyer.remove();
  });
}

function launchItemReturn(item, sourceButton) {
  if (!sourceButton) {
    return;
  }
  const targetRect = sourceButton.getBoundingClientRect();
  const origin = getSceneCenter();
  const startX = origin.x;
  const startY = origin.y;
  const endX = targetRect.left + targetRect.width / 2;
  const endY = targetRect.top + targetRect.height / 2;
  const dx = endX - startX;
  const dy = endY - startY;
  const flyer = document.createElement("div");
  flyer.className = "flying-item is-return";
  const img = document.createElement("img");
  img.src = item.icon || item.src || "assets/ui/none.svg";
  img.alt = item.id;
  flyer.appendChild(img);
  flyer.style.left = `${startX}px`;
  flyer.style.top = `${startY}px`;
  flyer.style.setProperty("--tx", `${dx.toFixed(1)}px`);
  flyer.style.setProperty("--ty", `${dy.toFixed(1)}px`);
  flyer.style.setProperty("--rot", `${(Math.random() * 30 - 15).toFixed(1)}deg`);
  document.body.appendChild(flyer);
  flyer.addEventListener("animationend", () => {
    flyer.remove();
  });
}

function burstEquipSparkles() {
  if (!particleLayer) {
    return;
  }
  const containerRect = particleLayer.getBoundingClientRect();
  const origin = getSceneCenter();
  const originX = origin.x - containerRect.left;
  const originY = origin.y - containerRect.top;
  const count = 6;

  for (let i = 0; i < count; i += 1) {
    const sparkle = document.createElement("div");
    sparkle.className = "equip-sparkle";
    const angle = Math.random() * Math.PI * 2;
    const distance = 18 + Math.random() * 30;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance - 10;
    const rot = (Math.random() * 60 - 30).toFixed(1);
    sparkle.style.left = `${originX}px`;
    sparkle.style.top = `${originY}px`;
    sparkle.style.setProperty("--dx", `${dx.toFixed(1)}px`);
    sparkle.style.setProperty("--dy", `${dy.toFixed(1)}px`);
    sparkle.style.setProperty("--rot", `${rot}deg`);
    particleLayer.appendChild(sparkle);

    sparkle.addEventListener("animationend", () => {
      sparkle.remove();
    });
  }
}

function burstHearts(award) {
  const containerRect = particleLayer.getBoundingClientRect();
  const origin = getSceneCenter();
  const originX = origin.x - containerRect.left;
  const originY = origin.y - containerRect.top;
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

function burstStars(award) {
  const containerRect = particleLayer.getBoundingClientRect();
  const origin = getSceneCenter();
  const originX = origin.x - containerRect.left;
  const originY = origin.y - containerRect.top;
  const count = Math.min(14, 4 + Math.floor(award / 3));

  for (let i = 0; i < count; i += 1) {
    const star = document.createElement("div");
    star.className = "star-particle";
    const angle = Math.random() * Math.PI * 2;
    const distance = 30 + Math.random() * 50;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance - 20;
    const rot = (Math.random() * 40 - 20).toFixed(1);
    star.style.left = `${originX}px`;
    star.style.top = `${originY}px`;
    star.style.setProperty("--dx", `${dx.toFixed(1)}px`);
    star.style.setProperty("--dy", `${dy.toFixed(1)}px`);
    star.style.setProperty("--rot", `${rot}deg`);
    particleLayer.appendChild(star);

    star.addEventListener("animationend", () => {
      star.remove();
    });
  }
}

function popLikes() {
  likesLabel.classList.remove("like-pop");
  void likesLabel.offsetWidth;
  likesLabel.classList.add("like-pop");
}

function launchLikesToCounter(award) {
  if (!particleLayer || !likesLabel) {
    return;
  }
  const containerRect = particleLayer.getBoundingClientRect();
  const origin = getSceneCenter();
  const targetRect = likesLabel.getBoundingClientRect();
  const originX = origin.x - containerRect.left;
  const originY = origin.y - containerRect.top;
  const targetX = targetRect.left + targetRect.width / 2 - containerRect.left;
  const targetY = targetRect.top + targetRect.height / 2 - containerRect.top;
  const count = Math.min(12, 4 + Math.floor(award / 10));

  for (let i = 0; i < count; i += 1) {
    const heart = document.createElement("div");
    heart.className = "like-fly";
    const scatterX = (Math.random() * 16 - 8).toFixed(1);
    const scatterY = (Math.random() * 16 - 8).toFixed(1);
    const dx = targetX - originX;
    const dy = targetY - originY;
    heart.style.left = `${originX}px`;
    heart.style.top = `${originY}px`;
    heart.style.setProperty("--dx", `${dx.toFixed(1)}px`);
    heart.style.setProperty("--dy", `${dy.toFixed(1)}px`);
    heart.style.setProperty("--sx", `${scatterX}px`);
    heart.style.setProperty("--sy", `${scatterY}px`);
    particleLayer.appendChild(heart);

    heart.addEventListener("animationend", () => {
      heart.remove();
    });
  }
}
