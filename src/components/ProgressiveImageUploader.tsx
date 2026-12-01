import React, { useCallback, useEffect, useRef, useState } from 'react'

export interface ProgressiveImageUploaderProps {
  uploadDuration?: number
}

interface UserPhotoItem {
  id: string
  file: File
  name: string
  sizeMB: number
  thumbUrl: string
}

const BAYER_8X8 = [
  [0, 48, 12, 60, 3, 51, 15, 63],
  [32, 16, 44, 28, 35, 19, 47, 31],
  [8, 56, 4, 52, 11, 59, 7, 55],
  [40, 24, 36, 20, 43, 27, 39, 23],
  [2, 50, 14, 62, 1, 49, 13, 61],
  [34, 18, 46, 30, 33, 17, 45, 29],
  [10, 58, 6, 54, 9, 57, 5, 53],
  [42, 26, 38, 22, 41, 25, 37, 21],
]

const CANVAS_W = 680
const CANVAS_H = 440

function buildProgressiveLayers(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
) {
  const hdCanvas = document.createElement('canvas')
  hdCanvas.width = CANVAS_W
  hdCanvas.height = CANVAS_H
  const hdCtx = hdCanvas.getContext('2d')!

  const scale = Math.max(CANVAS_W / srcW, CANVAS_H / srcH)
  const drawW = srcW * scale
  const drawH = srcH * scale
  const offsetX = (CANVAS_W - drawW) / 2
  const offsetY = (CANVAS_H - drawH) / 2

  hdCtx.fillStyle = '#f5efe8'
  hdCtx.fillRect(0, 0, CANVAS_W, CANVAS_H)
  hdCtx.drawImage(source, offsetX, offsetY, drawW, drawH)

  const hdData = hdCtx.getImageData(0, 0, CANVAS_W, CANVAS_H).data

  const pass1Canvas = document.createElement('canvas')
  pass1Canvas.width = CANVAS_W
  pass1Canvas.height = CANVAS_H
  const p1Ctx = pass1Canvas.getContext('2d')!
  p1Ctx.fillStyle = '#f6f1eb'
  p1Ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)

  const cell1 = 7
  const cols1 = Math.ceil(CANVAS_W / cell1)
  const rows1 = Math.ceil(CANVAS_H / cell1)

  for (let gy = 0; gy < rows1; gy++) {
    for (let gx = 0; gx < cols1; gx++) {
      const px = Math.min(CANVAS_W - 1, gx * cell1 + Math.floor(cell1 / 2))
      const py = Math.min(CANVAS_H - 1, gy * cell1 + Math.floor(cell1 / 2))
      const idx = (py * CANVAS_W + px) * 4

      const r = hdData[idx]
      const g = hdData[idx + 1]
      const b = hdData[idx + 2]
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
      const contrastedLum = Math.max(0, Math.min(1, (lum - 0.12) / 0.78))

      const bayerThreshold = (BAYER_8X8[gy % 8][gx % 8] + 0.5) / 64

      if (contrastedLum < bayerThreshold) {
        p1Ctx.fillStyle =
          contrastedLum < bayerThreshold * 0.55 ? '#1b1a18' : '#3a3733'
        const dotSize = contrastedLum < 0.35 ? cell1 - 0.5 : cell1 - 1.8
        const pad = (cell1 - dotSize) / 2
        p1Ctx.fillRect(gx * cell1 + pad, gy * cell1 + pad, dotSize, dotSize)
      }
    }
  }

  const pass2Canvas = document.createElement('canvas')
  pass2Canvas.width = CANVAS_W
  pass2Canvas.height = CANVAS_H
  const p2Ctx = pass2Canvas.getContext('2d')!
  p2Ctx.fillStyle = '#f6f0e8'
  p2Ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)

  const cell2 = 5
  const cols2 = Math.ceil(CANVAS_W / cell2)
  const rows2 = Math.ceil(CANVAS_H / cell2)

  for (let gy = 0; gy < rows2; gy++) {
    for (let gx = 0; gx < cols2; gx++) {
      const px = Math.min(CANVAS_W - 1, gx * cell2 + Math.floor(cell2 / 2))
      const py = Math.min(CANVAS_H - 1, gy * cell2 + Math.floor(cell2 / 2))
      const idx = (py * CANVAS_W + px) * 4

      const r = hdData[idx]
      const g = hdData[idx + 1]
      const b = hdData[idx + 2]
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255

      const isChecker = (gx + gy) % 2 === 0
      p2Ctx.fillStyle = `rgb(${r}, ${g}, ${b})`

      if (isChecker) {
        const size = cell2 - 0.8
        p2Ctx.fillRect(gx * cell2 + 0.4, gy * cell2 + 0.4, size, size)
      } else {
        const fillFactor = Math.max(0.28, 1 - lum * 0.68)
        const size = cell2 * fillFactor
        const pad = (cell2 - size) / 2
        p2Ctx.fillRect(gx * cell2 + pad, gy * cell2 + pad, size, size)
      }
    }
  }

  return { pass1Canvas, pass2Canvas, hdCanvas }
}

function getFileSizeMB(bytes: number): number {
  const mb = bytes / (1024 * 1024)
  return Math.max(0.1, +mb.toFixed(1))
}

export function ProgressiveImageUploader({
  uploadDuration = 6.0,
}: ProgressiveImageUploaderProps) {
  const [stage, setStage] = useState<'dropzone' | 'uploading' | 'completed'>(
    'dropzone',
  )
  const [progress, setProgress] = useState(0)
  const [fileName, setFileName] = useState('')
  const [fileSizeMB, setFileSizeMB] = useState(1.0)
  const [isDraggingOver, setIsDraggingOver] = useState(false)

  const [userPhotos, setUserPhotos] = useState<UserPhotoItem[]>([])
  const [activePointerDrag, setActivePointerDrag] = useState<{
    photo: UserPhotoItem
    x: number
    y: number
    tilt: number
  } | null>(null)

  const haloStateRef = useRef<{
    x: number
    y: number
    targetStrength: number
    currentStrength: number
    currentX: number
    currentY: number
  }>({
    x: 0.58,
    y: 0.52,
    targetStrength: 0,
    currentStrength: 0,
    currentX: 0.58,
    currentY: 0.52,
  })

  const dropzoneBoxRef = useRef<HTMLDivElement | null>(null)
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const dropzoneCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const trayInputRef = useRef<HTMLInputElement | null>(null)

  const layersRef = useRef<{
    pass1Canvas: HTMLCanvasElement
    pass2Canvas: HTMLCanvasElement
    hdCanvas: HTMLCanvasElement
  } | null>(null)

  const handleUndoToDropzone = useCallback(() => {
    setStage('dropzone')
    setProgress(0)
    haloStateRef.current.targetStrength = 0
  }, [])

  const registerAndOptionallyStart = useCallback(
    (file: File, startImmediately: boolean) => {
      const reader = new FileReader()
      reader.onload = () => {
        const dataUrl = reader.result as string
        const img = new Image()
        img.onload = () => {
          const sizeMB = getFileSizeMB(file.size)
          const newItem: UserPhotoItem = {
            id: `${file.name}-${Date.now()}`,
            file,
            name: file.name,
            sizeMB,
            thumbUrl: dataUrl,
          }

          setUserPhotos((prev) => {
            const filtered = prev.filter((p) => p.name !== file.name)
            return [newItem, ...filtered].slice(0, 5)
          })

          if (startImmediately) {
            layersRef.current = buildProgressiveLayers(
              img,
              img.naturalWidth || CANVAS_W,
              img.naturalHeight || CANVAS_H,
            )
            setFileName(file.name)
            setFileSizeMB(sizeMB)
            setProgress(0.01)
            setStage('uploading')
          }
        }
        img.src = dataUrl
      }
      reader.readAsDataURL(file)
    },
    [],
  )

  useEffect(() => {
    if (stage !== 'dropzone') return
    const canvas = dropzoneCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animId: number
    const renderDropzoneDots = () => {
      const w = canvas.width
      const h = canvas.height
      ctx.clearRect(0, 0, w, h)

      const st = haloStateRef.current
      const anchoredTargetX = 0.54 + (st.x - 0.5) * 0.35
      const anchoredTargetY = 0.5 + (st.y - 0.5) * 0.35

      st.currentX += (anchoredTargetX - st.currentX) * 0.14
      st.currentY += (anchoredTargetY - st.currentY) * 0.14
      st.currentStrength += (st.targetStrength - st.currentStrength) * 0.12

      const spacing = 10
      const cols = Math.floor(w / spacing)
      const rows = Math.floor(h / spacing)

      const centerX = st.currentX * w
      const centerY = st.currentY * h
      const maxRadius = Math.min(w, h) * 0.46 * st.currentStrength

      for (let r = 1; r < rows; r++) {
        for (let c = 1; c < cols; c++) {
          const x = c * spacing
          const y = r * spacing
          const dist = Math.hypot(x - centerX, y - centerY)

          let dotSize = 1.2
          let alpha = 0.15

          if (maxRadius > 2 && dist < maxRadius) {
            const norm = 1 - dist / maxRadius
            const isChecker = (r + c) % 2 === 0
            const bayerVal = (BAYER_8X8[r % 8][c % 8] + 0.5) / 64

            if (isChecker && norm > 0.12) {
              dotSize = 1.4 + Math.pow(norm, 0.95) * 3.4
              alpha = 0.25 + Math.pow(norm, 0.9) * 0.65
            } else if (norm > bayerVal * 0.75) {
              dotSize = 1.3 + Math.pow(norm, 1.3) * 2.8
              alpha = 0.2 + Math.pow(norm, 1.1) * 0.55
            }
          }

          ctx.fillStyle = `rgba(38, 35, 32, ${alpha.toFixed(3)})`
          ctx.fillRect(x - dotSize / 2, y - dotSize / 2, dotSize, dotSize)
        }
      }

      animId = requestAnimationFrame(renderDropzoneDots)
    }

    animId = requestAnimationFrame(renderDropzoneDots)
    return () => cancelAnimationFrame(animId)
  }, [stage])

  useEffect(() => {
    if (!activePointerDrag) return

    let lastX = activePointerDrag.x

    const onPointerMove = (e: PointerEvent) => {
      const vx = Math.max(-10, Math.min(10, (e.clientX - lastX) * 0.35))
      lastX = e.clientX

      setActivePointerDrag((prev) =>
        prev ? { ...prev, x: e.clientX, y: e.clientY, tilt: vx } : null,
      )

      const box = dropzoneBoxRef.current
      if (box) {
        const rect = box.getBoundingClientRect()
        const inside =
          e.clientX >= rect.left - 30 &&
          e.clientX <= rect.right + 30 &&
          e.clientY >= rect.top - 30 &&
          e.clientY <= rect.bottom + 30

        setIsDraggingOver(inside)
        haloStateRef.current.x = Math.max(
          0,
          Math.min(1, (e.clientX - rect.left) / rect.width),
        )
        haloStateRef.current.y = Math.max(
          0,
          Math.min(1, (e.clientY - rect.top) / rect.height),
        )
        haloStateRef.current.targetStrength = inside ? 1 : 0.35
      }
    }

    const onPointerUp = (e: PointerEvent) => {
      const box = dropzoneBoxRef.current
      if (box) {
        const rect = box.getBoundingClientRect()
        const inside =
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom

        if (inside) {
          registerAndOptionallyStart(activePointerDrag.photo.file, true)
        }
      }
      setActivePointerDrag(null)
      setIsDraggingOver(false)
      haloStateRef.current.targetStrength = 0
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }
  }, [activePointerDrag, registerAndOptionallyStart])

  const renderProgressiveFrame = useCallback((p: number) => {
    const canvas = previewCanvasRef.current
    const layers = layersRef.current
    if (!canvas || !layers) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const { pass1Canvas, pass2Canvas, hdCanvas } = layers

    ctx.fillStyle = '#f6f1eb'
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)
    const p1 = Math.max(0, Math.min(1, p / 0.36))
    if (p1 > 0) {
      const scanY1 = p1 * (CANVAS_H + 90)
      const solidY1 = Math.max(0, Math.min(CANVAS_H, scanY1 - 75))

      if (solidY1 > 0) {
        ctx.drawImage(
          pass1Canvas,
          0,
          0,
          CANVAS_W,
          solidY1,
          0,
          0,
          CANVAS_W,
          solidY1,
        )
      }

      const frontierEnd1 = Math.min(CANVAS_H, scanY1)
      const step = 14
      for (
        let y = Math.floor(solidY1 / step) * step;
        y < frontierEnd1;
        y += step
      ) {
        const bandProgress = 1 - (y - solidY1) / 80
        for (let x = 0; x < CANVAS_W; x += step) {
          const gx = Math.floor(x / step)
          const gy = Math.floor(y / step)
          const threshold = (BAYER_8X8[gy % 8][gx % 8] + 0.5) / 64
          if (bandProgress > threshold) {
            ctx.drawImage(pass1Canvas, x, y, step, step, x, y, step, step)
          }
        }
      }
    }
    const p2 = Math.max(0, Math.min(1, (p - 0.3) / 0.38))
    if (p2 > 0) {
      const scanY2 = p2 * (CANVAS_H + 64)
      const solidY2 = Math.max(0, Math.min(CANVAS_H, scanY2 - 52))

      if (solidY2 > 0) {
        ctx.drawImage(
          pass2Canvas,
          0,
          0,
          CANVAS_W,
          solidY2,
          0,
          0,
          CANVAS_W,
          solidY2,
        )
      }

      const frontierEnd2 = Math.min(CANVAS_H, scanY2)
      const step2 = 8
      for (
        let y = Math.floor(solidY2 / step2) * step2;
        y < frontierEnd2;
        y += step2
      ) {
        const bandProgress = 1 - (y - solidY2) / 56
        for (let x = 0; x < CANVAS_W; x += step2) {
          const gx = Math.floor(x / step2)
          const gy = Math.floor(y / step2)
          const threshold = (BAYER_8X8[gy % 8][gx % 8] + 0.5) / 64
          if (bandProgress > threshold) {
            ctx.drawImage(pass2Canvas, x, y, step2, step2, x, y, step2, step2)
          }
        }
      }
    }

    const p3 = Math.max(0, Math.min(1, (p - 0.64) / 0.36))
    if (p3 > 0) {
      const scanY3 = Math.round(p3 * CANVAS_H)

      if (scanY3 > 0) {
        ctx.drawImage(
          hdCanvas,
          0,
          0,
          CANVAS_W,
          scanY3,
          0,
          0,
          CANVAS_W,
          scanY3,
        )
      }

      if (p3 > 0.01 && p3 < 0.99) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)'
        ctx.fillRect(0, scanY3 - 1, CANVAS_W, 2)
      }
    }
  }, [])

  useEffect(() => {
    if (stage !== 'uploading') return

    let animId: number
    let lastTime = performance.now()

    const tick = (now: number) => {
      const dt = (now - lastTime) / 1000
      lastTime = now

      setProgress((prev) => {
        const next = prev + dt / Math.max(1, uploadDuration)
        if (next >= 1) {
          setStage('completed')
          return 1
        }
        return next
      })

      animId = requestAnimationFrame(tick)
    }

    animId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(animId)
  }, [stage, uploadDuration])

  useEffect(() => {
    if (stage === 'uploading' || stage === 'completed') {
      renderProgressiveFrame(progress)
    }
  }, [progress, stage, renderProgressiveFrame])

  const handleNativeDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    const rect = e.currentTarget.getBoundingClientRect()
    haloStateRef.current.x = (e.clientX - rect.left) / rect.width
    haloStateRef.current.y = (e.clientY - rect.top) / rect.height
    haloStateRef.current.targetStrength = 1
    setIsDraggingOver(true)
  }

  const handleNativeDragLeave = () => {
    setIsDraggingOver(false)
    haloStateRef.current.targetStrength = 0
  }

  const handleNativeDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDraggingOver(false)
    haloStateRef.current.targetStrength = 0

    const droppedFile = e.dataTransfer.files?.[0]
    if (droppedFile) {
      registerAndOptionallyStart(droppedFile, true)
    }
  }

  const uploadedMB = (progress * fileSizeMB).toFixed(1)
  const currentSpeedMBps = Math.max(
    0.1,
    +(
      (fileSizeMB / Math.max(1, uploadDuration)) *
      (0.85 + progress * 0.3)
    ).toFixed(1),
  )
  const secondsLeft = Math.max(0, Math.ceil((1 - progress) * uploadDuration))

  return (
    <div className="relative flex w-full flex-col items-center select-none">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) registerAndOptionallyStart(f, true)
          e.target.value = ''
        }}
      />

      <input
        ref={trayInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || [])
          files.forEach((f) => registerAndOptionallyStart(f, false))
          e.target.value = ''
        }}
      />

      {stage !== 'dropzone' && (
        <div className="mb-4 flex w-full max-w-[560px] items-center justify-end">
          <button
            type="button"
            onClick={handleUndoToDropzone}
            title="Annuler / Mettre une autre image"
            className="group flex cursor-pointer items-center gap-2 rounded-full border border-stone-200/90 bg-white/90 px-3.5 py-1.5 text-xs font-medium text-stone-700 shadow-xs backdrop-blur-md transition hover:-translate-y-0.5 hover:border-stone-300 hover:bg-white hover:text-stone-950 hover:shadow-md"
          >
            <svg
              className="h-3.5 w-3.5 text-stone-600 transition-transform duration-200 group-hover:scale-110 group-hover:text-stone-950"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 7v6h6" />
              <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
            </svg>
          </button>
        </div>
      )}

      {activePointerDrag && (
        <div
          style={{
            left: `${activePointerDrag.x}px`,
            top: `${activePointerDrag.y}px`,
            transform: `translate(10px, -45%) rotate(${(-3 + activePointerDrag.tilt * 0.5).toFixed(1)}deg)`,
          }}
          className="pointer-events-none fixed z-50 flex items-center gap-3 rounded-[18px] bg-white px-3.5 py-2.5 shadow-[0_16px_38px_rgba(0,0,0,0.16),0_0_0_1px_rgba(0,0,0,0.05)]"
        >
          <img
            src={activePointerDrag.photo.thumbUrl}
            alt=""
            className="h-9 w-9 rounded-[10px] object-cover shadow-xs"
          />
          <span className="font-mono text-[13.5px] font-medium tracking-tight text-stone-800">
            {activePointerDrag.photo.name}
          </span>
        </div>
      )}

      {stage === 'dropzone' ? (
        <>
          <div
            ref={dropzoneBoxRef}
            onDragOver={handleNativeDragOver}
            onDragLeave={handleNativeDragLeave}
            onDrop={handleNativeDrop}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              haloStateRef.current.x = (e.clientX - rect.left) / rect.width
              haloStateRef.current.y = (e.clientY - rect.top) / rect.height
              haloStateRef.current.targetStrength = 1
            }}
            onMouseLeave={() => {
              if (!activePointerDrag) {
                haloStateRef.current.targetStrength = 0
              }
            }}
            className={`group relative w-full max-w-[560px] rounded-[28px] bg-[#fcfbfa] p-3.5 shadow-[0_22px_50px_-12px_rgba(0,0,0,0.12),0_0_0_1px_rgba(0,0,0,0.04)] transition-all duration-300 ${
              isDraggingOver
                ? 'scale-[1.01] shadow-[0_30px_65px_-12px_rgba(0,0,0,0.16)]'
                : ''
            }`}
          >
            <div
              className={`relative flex h-[310px] w-full flex-col items-center justify-center overflow-hidden rounded-[20px] border-[1.5px] border-dashed transition-colors ${
                isDraggingOver
                  ? 'border-stone-700 bg-[#f8f6f1]'
                  : 'border-stone-400/80 bg-[#faf8f5]'
              }`}
            >
              <canvas
                ref={dropzoneCanvasRef}
                width={540}
                height={310}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />

              <div className="relative z-10 flex flex-col items-center text-center">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`mb-3.5 flex h-12 w-12 cursor-pointer items-center justify-center rounded-2xl bg-white shadow-[0_4px_14px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.04)] transition-transform duration-300 ${
                    isDraggingOver
                      ? '-translate-y-1 scale-105'
                      : 'hover:-translate-y-0.5'
                  }`}
                >
                  <svg
                    className="h-5 w-5 text-stone-800"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 16V4" />
                    <path d="m7 9 5-5 5 5" />
                    <path d="M20 16v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2" />
                  </svg>
                </button>

                <p className="text-[15px] font-semibold tracking-tight text-stone-900">
                  Drop to upload
                </p>
                <p className="mt-1 text-[13px] text-stone-500">
                  or{' '}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="cursor-pointer font-medium text-stone-700 underline decoration-stone-400 underline-offset-2 hover:text-stone-950"
                  >
                    browse
                  </button>{' '}
                  · JPG, PNG or HEIC
                </p>
              </div>
            </div>
          </div>

          {userPhotos.length > 0 && (
            <div className="mt-5 flex w-full max-w-[560px] flex-wrap items-center justify-center gap-2.5">
              {userPhotos.map((photo) => (
                <div
                  key={photo.id}
                  onPointerDown={(e) => {
                    e.preventDefault()
                    setActivePointerDrag({
                      photo,
                      x: e.clientX,
                      y: e.clientY,
                      tilt: 0,
                    })
                    haloStateRef.current.targetStrength = 0.65
                  }}
                  className={`flex cursor-grab items-center gap-2.5 rounded-[16px] border border-stone-200/90 bg-white px-3 py-2 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md active:cursor-grabbing ${
                    activePointerDrag?.photo.id === photo.id
                      ? 'scale-95 opacity-35'
                      : ''
                  }`}
                >
                  <img
                    src={photo.thumbUrl}
                    alt={photo.name}
                    className="h-8 w-8 rounded-lg object-cover"
                  />
                  <span className="font-mono text-[12.5px] font-medium text-stone-800">
                    {photo.name}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (   
        <div className="w-full max-w-[560px] rounded-[28px] bg-white p-4 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.12),0_0_0_1px_rgba(0,0,0,0.04)]">
          <div className="relative aspect-[680/440] w-full overflow-hidden rounded-[18px] bg-[#f6f1eb] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.05)]">
            <canvas
              ref={previewCanvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              className="h-full w-full object-cover"
            />
          </div>

          <div className="mt-4 px-1.5 pb-1">
            <div className="flex items-baseline justify-between gap-4">
              <span className="truncate font-mono text-[14.5px] font-medium tracking-tight text-stone-800">
                {fileName}
              </span>
              <span className="shrink-0 font-sans text-[13px] font-medium tabular-nums text-stone-400">
                {stage === 'completed'
                  ? '100%'
                  : `${currentSpeedMBps} MB/s · ${secondsLeft} s left`}
              </span>
            </div>

            <div className="mt-1 flex items-center justify-between">
              <span className="font-sans text-[13px] font-medium tabular-nums text-stone-400">
                {uploadedMB} of {fileSizeMB.toFixed(1)} MB
              </span>
            </div>

            <div className="relative mt-3 h-[9px] w-full overflow-hidden rounded-full bg-[#efedea]">
              <div
                className="relative h-full bg-[#52504e] transition-[width] duration-75"
                style={{
                  width: `${Math.min(100, progress * 100)}%`,
                }}
              >
                {progress < 0.99 && (
                  <div
                    aria-hidden="true"
                    className="dither-progress-tip absolute -right-5 top-0 h-full w-6"
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
