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

  clientToDesign(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left) / this.scale,
      y: (clientY - rect.top) / this.scale
    };
  }

  getItemScale(item) {
    const rawScale = item.scale ?? (item.category === "body" ? 1.5 : 1);
    if (typeof rawScale === "number") {
      return { x: rawScale, y: rawScale };
    }
    if (rawScale && typeof rawScale === "object") {
      return {
        x: rawScale.x ?? 1,
        y: rawScale.y ?? 1
      };
    }
    return { x: 1, y: 1 };
  }

  getItemTransformData(item) {
    if (!item?.src) {
      return null;
    }
    const image = this.images.get(item.src);
    if (!image) {
      return null;
    }
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) {
      return null;
    }
    const pivot = this.resolvePivot(item, width, height);
    const offset = item.offset || { x: 0, y: 0 };
    const rotation = (item.rotation || 0) * (Math.PI / 180);
    const scale = this.getItemScale(item);
    const targetX = this.origin.x + offset.x;
    const targetY = this.origin.y + offset.y;

    return {
      image,
      width,
      height,
      pivot,
      offset,
      rotation,
      scaleX: scale.x,
      scaleY: scale.y,
      targetX,
      targetY
    };
  }

  resolvePivot(item, width, height) {
    const pivot = item.pivot;
    if (pivot && this.isNormalizedPivot(pivot)) {
      return {
        x: pivot.x * width,
        y: pivot.y * height
      };
    }
    return pivot || this.origin;
  }

  isNormalizedPivot(pivot) {
    return (
      pivot &&
      typeof pivot.x === "number" &&
      typeof pivot.y === "number" &&
      pivot.x >= 0 &&
      pivot.x <= 1 &&
      pivot.y >= 0 &&
      pivot.y <= 1
    );
  }

  transformPoint(data, x, y) {
    const dx = (x - data.pivot.x) * data.scaleX;
    const dy = (y - data.pivot.y) * data.scaleY;
    const cos = Math.cos(data.rotation);
    const sin = Math.sin(data.rotation);
    return {
      x: dx * cos - dy * sin + data.targetX,
      y: dx * sin + dy * cos + data.targetY
    };
  }

  isPointInItem(item, x, y) {
    const data = this.getItemTransformData(item);
    if (!data) {
      return false;
    }
    const dx = x - data.targetX;
    const dy = y - data.targetY;
    const cos = Math.cos(-data.rotation);
    const sin = Math.sin(-data.rotation);
    const localX = (dx * cos - dy * sin) / data.scaleX + data.pivot.x;
    const localY = (dx * sin + dy * cos) / data.scaleY + data.pivot.y;
    return localX >= 0 && localX <= data.width && localY >= 0 && localY <= data.height;
  }

  hitTest(items, x, y) {
    const sorted = [...items].filter(Boolean).sort((a, b) => (b.z || 0) - (a.z || 0));
    for (const item of sorted) {
      if (this.isPointInItem(item, x, y)) {
        return item;
      }
    }
    return null;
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
      const data = this.getItemTransformData(item);
      if (!data) {
        continue;
      }
      const tint = tints[item.category];
      const source = tint ? this.getTintedImage(data.image, tint) : data.image;
      this.ctx.save();
      this.ctx.translate(data.targetX, data.targetY);
      this.ctx.rotate(data.rotation);
      this.ctx.scale(data.scaleX, data.scaleY);
      this.ctx.translate(-data.pivot.x, -data.pivot.y);
      this.ctx.drawImage(source, 0, 0);
      this.ctx.restore();
    }

    if (options.debug?.enabled && options.debug?.selectedItem) {
      this.drawDebugGizmo(options.debug.selectedItem, options.debug);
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
      const data = this.getItemTransformData(item);
      if (!data) {
        continue;
      }
      const tint = tints[item.category];
      const source = tint ? this.getTintedImage(data.image, tint) : data.image;
      ctx.save();
      ctx.translate(data.targetX, data.targetY);
      ctx.rotate(data.rotation);
      ctx.scale(data.scaleX, data.scaleY);
      ctx.translate(-data.pivot.x, -data.pivot.y);
      ctx.drawImage(source, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  drawDebugGizmo(item, options = {}) {
    const data = this.getItemTransformData(item);
    if (!data) {
      return;
    }
    const ctx = this.ctx;
    const handleRadius = options.handleRadius ?? 8;
    const rotateOffset = options.rotateHandleOffset ?? 26;

    const topLeft = this.transformPoint(data, 0, 0);
    const topRight = this.transformPoint(data, data.width, 0);
    const bottomRight = this.transformPoint(data, data.width, data.height);
    const bottomLeft = this.transformPoint(data, 0, data.height);
    const rightMiddle = {
      x: (topRight.x + bottomRight.x) * 0.5,
      y: (topRight.y + bottomRight.y) * 0.5
    };
    const bottomMiddle = {
      x: (bottomLeft.x + bottomRight.x) * 0.5,
      y: (bottomLeft.y + bottomRight.y) * 0.5
    };
    const topCenter = {
      x: (topLeft.x + topRight.x) * 0.5,
      y: (topLeft.y + topRight.y) * 0.5
    };
    const pivotPoint = { x: data.targetX, y: data.targetY };
    const toTop = {
      x: topCenter.x - pivotPoint.x,
      y: topCenter.y - pivotPoint.y
    };
    const length = Math.hypot(toTop.x, toTop.y) || 1;
    const rotateHandle = {
      x: topCenter.x + (toTop.x / length) * rotateOffset,
      y: topCenter.y + (toTop.y / length) * rotateOffset
    };

    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(70, 120, 255, 0.85)";
    ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
    ctx.beginPath();
    ctx.moveTo(topLeft.x, topLeft.y);
    ctx.lineTo(topRight.x, topRight.y);
    ctx.lineTo(bottomRight.x, bottomRight.y);
    ctx.lineTo(bottomLeft.x, bottomLeft.y);
    ctx.closePath();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pivotPoint.x - 6, pivotPoint.y);
    ctx.lineTo(pivotPoint.x + 6, pivotPoint.y);
    ctx.moveTo(pivotPoint.x, pivotPoint.y - 6);
    ctx.lineTo(pivotPoint.x, pivotPoint.y + 6);
    ctx.stroke();
    ctx.fillStyle = "rgba(255, 92, 92, 0.95)";
    ctx.beginPath();
    ctx.arc(pivotPoint.x, pivotPoint.y, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(topCenter.x, topCenter.y);
    ctx.lineTo(rotateHandle.x, rotateHandle.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(bottomRight.x, bottomRight.y, handleRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(rightMiddle.x, rightMiddle.y, handleRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(bottomMiddle.x, bottomMiddle.y, handleRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(rotateHandle.x, rotateHandle.y, handleRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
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
