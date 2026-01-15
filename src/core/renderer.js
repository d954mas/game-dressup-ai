export class Renderer {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.designSize = options.designSize || 768;
    this.origin = options.origin || { x: this.designSize / 2, y: this.designSize / 2 };
    this.images = new Map();
    this.tintCache = new Map();
    this.scale = 1;
    this.dpr = window.devicePixelRatio || 1;

    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const minSide = Math.min(rect.width, rect.height);
    const safeMargin = 1;
    const scale = (minSide / this.designSize) * safeMargin;

    this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    this.scale = scale;
    this.dpr = dpr;

    this.applyTransform();
  }

  applyTransform() {
    const scale = this.scale * this.dpr;
    this.ctx.setTransform(scale, 0, 0, scale, 0, 0);
  }

  clear() {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.applyTransform();
  }

  async loadImage(src) {
    if (this.images.has(src)) {
      return this.images.get(src);
    }

    const image = new Image();
    const promise = new Promise((resolve, reject) => {
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    });

    image.src = src;
    const loaded = await promise;
    this.images.set(src, loaded);
    return loaded;
  }

  async preload(items) {
    const sources = new Set();
    for (const item of items) {
      if (item && item.src) {
        sources.add(item.src);
      }
    }

    await Promise.all([...sources].map((src) => this.loadImage(src)));
  }

  draw(items, options = {}) {
    this.clear();
    const breathScale = options.breathScale || 1;
    const squashX = options.squashX || 1;
    const squashY = options.squashY || 1;
    const rotate = options.rotate || 0;
    const tints = options.tints || {};
    this.ctx.save();
    this.ctx.translate(this.origin.x, this.origin.y);
    this.ctx.scale(breathScale * squashX, breathScale * squashY);
    if (rotate) {
      this.ctx.rotate(rotate);
    }
    this.ctx.translate(-this.origin.x, -this.origin.y);

    const sorted = [...items].filter(Boolean).sort((a, b) => (a.z || 0) - (b.z || 0));
    for (const item of sorted) {
      if (!item.src) {
        continue;
      }
      const image = this.images.get(item.src);
      if (!image) {
        continue;
      }

      const pivot = item.pivot || this.origin;
      const offset = item.offset || { x: 0, y: 0 };
      const drawX = this.origin.x - pivot.x + offset.x;
      const drawY = this.origin.y - pivot.y + offset.y;
      const itemScale = item.scale ?? (item.category === "body" ? 1.5 : 1);
      const tint = tints[item.category];
      const source = tint ? this.getTintedImage(image, tint) : image;
      if (itemScale !== 1) {
        this.ctx.save();
        this.ctx.translate(this.origin.x, this.origin.y);
        this.ctx.scale(itemScale, itemScale);
        this.ctx.translate(-this.origin.x, -this.origin.y);
      }
      this.ctx.drawImage(source, drawX, drawY);
      if (itemScale !== 1) {
        this.ctx.restore();
      }
    }

    this.ctx.restore();
  }

  drawToCanvas(items, options = {}, targetCanvas) {
    if (!targetCanvas) {
      return;
    }
    const ctx = targetCanvas.getContext("2d");
    if (!ctx) {
      return;
    }
    const scale = targetCanvas.width / this.designSize;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    const breathScale = options.breathScale || 1;
    const squashX = options.squashX || 1;
    const squashY = options.squashY || 1;
    const rotate = options.rotate || 0;
    const tints = options.tints || {};
    ctx.save();
    ctx.translate(this.origin.x, this.origin.y);
    ctx.scale(breathScale * squashX, breathScale * squashY);
    if (rotate) {
      ctx.rotate(rotate);
    }
    ctx.translate(-this.origin.x, -this.origin.y);

    const sorted = [...items].filter(Boolean).sort((a, b) => (a.z || 0) - (b.z || 0));
    for (const item of sorted) {
      if (!item.src) {
        continue;
      }
      const image = this.images.get(item.src);
      if (!image) {
        continue;
      }
      const pivot = item.pivot || this.origin;
      const offset = item.offset || { x: 0, y: 0 };
      const drawX = this.origin.x - pivot.x + offset.x;
      const drawY = this.origin.y - pivot.y + offset.y;
      const itemScale = item.scale ?? (item.category === "body" ? 1.5 : 1);
      const tint = tints[item.category];
      const source = tint ? this.getTintedImage(image, tint) : image;
      if (itemScale !== 1) {
        ctx.save();
        ctx.translate(this.origin.x, this.origin.y);
        ctx.scale(itemScale, itemScale);
        ctx.translate(-this.origin.x, -this.origin.y);
      }
      ctx.drawImage(source, drawX, drawY);
      if (itemScale !== 1) {
        ctx.restore();
      }
    }

    ctx.restore();
  }

  getTintedImage(image, tint) {
    const key = `${image.src}|${tint}`;
    if (this.tintCache.has(key)) {
      return this.tintCache.get(key);
    }
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) {
      return image;
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(image, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    this.tintCache.set(key, canvas);
    return canvas;
  }
}
