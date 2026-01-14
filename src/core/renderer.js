export class Renderer {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.designSize = options.designSize || 768;
    this.origin = options.origin || { x: this.designSize / 2, y: this.designSize / 2 };
    this.images = new Map();
    this.scale = 1;
    this.dpr = window.devicePixelRatio || 1;

    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const minSide = Math.min(rect.width, rect.height);
    const safeMargin = minSide < this.designSize * 0.9 ? 0.92 : 1;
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
    this.ctx.save();
    this.ctx.translate(this.origin.x, this.origin.y);
    this.ctx.scale(breathScale, breathScale);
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
      this.ctx.drawImage(image, drawX, drawY);
    }

    this.ctx.restore();
  }
}
