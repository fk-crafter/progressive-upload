# Progressive Dither Upload (`ProgressiveImageUploader`)

Interactive image uploader where you watch your photo progressively decode during upload, built with **TanStack Start**, **React 19**, **TypeScript**, and **Tailwind CSS v4**.

## Features
- **Interactive Halftone Dropzone**: Real-time 60 FPS Bayer dot-matrix halo reacting smoothly to cursor movement and dragged image pills.
- **3-Pass Progressive Decoding**:
  1. **Pass 1 (`0% → 34%`)**: Monochrome 8×8 Bayer dithering scan.
  2. **Pass 2 (`34% → 66%`)**: High-density color halftone dot matrix scan.
  3. **Pass 3 (`66% → 100%`)**: Full-resolution crisp image scanline reveal.
- **Dithered Progress Bar**: Pixel-feathered progress bar tip with live MB/s transfer telemetry.

## Getting Started

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.
