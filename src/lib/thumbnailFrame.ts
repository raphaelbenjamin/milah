// A small sample is enough to identify matching black bars without decoding a
// full-size thumbnail into a second full-resolution canvas.
const width = 64;
const height = 36;

export function thumbnailFrame(pixels: Uint8ClampedArray, aspect: number) {
  const black = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return pixels[i + 3] === 255 && Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) < 22;
  };
  function bars(size: number, length: number, at: (x: number, y: number) => boolean) {
    function edge(start: number, step: number) {
      let n = 0;
      while (n < size / 3) {
        let i = 0;
        while (i < length && at(start + step * n, i)) i++;
        if (i < length) break;
        n++;
      }
      return n;
    }
    const a = edge(0, 1);
    const b = edge(size - 1, -1);
    return Math.min(a, b) >= 2 && Math.abs(a - b) <= 1 && Math.max(a, b) < size / 3
      ? 1 - 2 * Math.min(a, b) / size : 1;
  }
  const visibleWidth = bars(width, height, black);
  const visibleHeight = bars(height, width, (y, x) => black(x, y));
  // The unscaled landscape image already fills the width of a 3:4 frame.
  return {
    scale: Math.min(1 / visibleWidth, aspect * 4 / 3 / visibleHeight),
    clipPath: visibleHeight < 1 ? `inset(${50 * (1 - visibleHeight * 0.75 / aspect)}% 0)` : undefined,
  };
}

export function measureThumbnail(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { scale: 1 };
  try {
    ctx.drawImage(image, 0, 0, width, height);
    return thumbnailFrame(ctx.getImageData(0, 0, width, height).data, image.naturalWidth / image.naturalHeight);
  } catch {
    // Some media origins allow display only.
    return { scale: 1 };
  }
}
