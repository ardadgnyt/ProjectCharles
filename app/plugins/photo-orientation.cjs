'use strict';
// v1.3.3: a phone can store a photo sideways and only note the turn in its EXIF data. Chromium's <img>
// follows that note, Electron's nativeImage does not: the thumbnail and the copied picture lay on their side.

/** The EXIF orientation of a JPEG, 1 to 8. 1 (upright) when there is none or it cannot be read. */
function orientationOf(bytes) {
  try {
    if (bytes.readUInt16BE(0) !== 0xffd8) return 1;
    for (let at = 2; bytes[at] === 0xff && bytes[at + 1] !== 0xda; ) {
      const size = bytes.readUInt16BE(at + 2);
      if (size < 2) return 1;
      if (bytes[at + 1] === 0xe1 && bytes.toString('latin1', at + 4, at + 10) === 'Exif\0\0') {
        const tiff = bytes.subarray(at + 10, at + 2 + size);
        const little = tiff.toString('latin1', 0, 2) === 'II';
        const u16 = (p) => (little ? tiff.readUInt16LE(p) : tiff.readUInt16BE(p));
        const dir = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
        for (let i = 0, n = u16(dir); i < n; i++) {
          const entry = dir + 2 + i * 12;
          if (u16(entry) !== 0x0112) continue;
          const value = u16(entry + 8);
          return value >= 1 && value <= 8 ? value : 1;
        }
        return 1;
      }
      at += 2 + size;
    }
  } catch {} // cut short or damaged
  return 1;
}

/** Turns 4-byte pixels upright → { width, height, pixels }. */
function turn(pixels, width, height, orientation) {
  const from = new Uint32Array(pixels.buffer.slice(pixels.byteOffset, pixels.byteOffset + width * height * 4));
  const to = new Uint32Array(from.length);
  const swap = orientation >= 5;
  const w = swap ? height : width;
  const h = swap ? width : height;
  // which source column / row the pixel at (x, y) comes from; 5 to 8 swap the two
  const flipCol = [2, 3, 7, 8].includes(orientation);
  const flipRow = [3, 4, 6, 7].includes(orientation);
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const col = swap ? y : x;
      const row = swap ? x : y;
      to[i] = from[(flipRow ? height - 1 - row : row) * width + (flipCol ? width - 1 - col : col)];
    }
  return { width: w, height: h, pixels: Buffer.from(to.buffer) };
}

/** `image` (a nativeImage made from `bytes`, at any size) the right way up. */
function upright(nativeImage, image, bytes) {
  const orientation = orientationOf(bytes);
  if (orientation === 1 || image.isEmpty()) return image;
  const { width, height } = image.getSize();
  const turned = turn(image.toBitmap(), width, height, orientation);
  return nativeImage.createFromBitmap(turned.pixels, { width: turned.width, height: turned.height });
}

module.exports = { orientationOf, turn, upright };
