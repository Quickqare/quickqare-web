import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.4;
const DOUBLE_TAP_MS = 280;
const TAP_SLOP = 10;

type Point = { x: number; y: number };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export default function PhotoViewer({
  photos,
  alt,
  initialIndex = 0,
  children,
}: {
  photos: string[];
  alt: string;
  initialIndex?: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(initialIndex);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const areaRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef({
    startX: 0,
    startY: 0,
    startOffset: { x: 0, y: 0 },
    startScale: 1,
    startDistance: 0,
    moved: false,
    pinched: false,
    startedAt: 0,
    lastTapAt: 0,
    lastTapX: 0,
    lastTapY: 0,
  });

  const getAreaSize = () => {
    const rect = areaRef.current?.getBoundingClientRect();
    return { width: rect?.width || 1, height: rect?.height || 1 };
  };

  const clampOffset = (nextScale: number, x: number, y: number): Point => {
    const { width, height } = getAreaSize();
    return {
      x: clamp(x, -(width * (nextScale - 1)) / 2, (width * (nextScale - 1)) / 2),
      y: clamp(y, -(height * (nextScale - 1)) / 2, (height * (nextScale - 1)) / 2),
    };
  };

  const resetZoom = () => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      if (scale <= 1.01 && event.key === "ArrowLeft") setIndex((current) => (current - 1 + photos.length) % photos.length);
      if (scale <= 1.01 && event.key === "ArrowRight") setIndex((current) => (current + 1) % photos.length);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, photos.length, scale]);

  useEffect(() => resetZoom(), [index]);

  if (!photos.length) return <>{children}</>;

  const openViewer = () => {
    setIndex(clamp(initialIndex, 0, photos.length - 1));
    resetZoom();
    setOpen(true);
  };

  const distanceBetween = (a: Point, b: Point) => Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const active = [...pointers.current.values()];
    if (active.length >= 2) {
      gesture.current.startDistance = distanceBetween(active[0], active[1]);
      gesture.current.startScale = scale;
      gesture.current.pinched = true;
      gesture.current.moved = true;
      return;
    }
    gesture.current = {
      ...gesture.current,
      startX: event.clientX,
      startY: event.clientY,
      startOffset: offset,
      startScale: scale,
      moved: false,
      pinched: false,
      startedAt: Date.now(),
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const active = [...pointers.current.values()];
    if (active.length >= 2) {
      const nextScale = clamp(
        gesture.current.startScale * (distanceBetween(active[0], active[1]) / gesture.current.startDistance),
        1,
        MAX_SCALE
      );
      setScale(nextScale);
      setOffset((current) => clampOffset(nextScale, current.x, current.y));
      gesture.current.moved = true;
      return;
    }
    if (scale <= 1.01 || gesture.current.pinched) return;
    const dx = event.clientX - gesture.current.startX;
    const dy = event.clientY - gesture.current.startY;
    setOffset(clampOffset(scale, gesture.current.startOffset.x + dx, gesture.current.startOffset.y + dy));
    gesture.current.moved = gesture.current.moved || Math.abs(dx) > TAP_SLOP || Math.abs(dy) > TAP_SLOP;
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = gesture.current;
    const dx = event.clientX - start.startX;
    const dy = event.clientY - start.startY;
    pointers.current.delete(event.pointerId);
    if (pointers.current.size > 0) return;

    if (scale <= 1.05 && (scale !== 1 || offset.x !== 0 || offset.y !== 0)) resetZoom();
    if (start.pinched || scale > 1.01) return;

    const duration = Date.now() - start.startedAt;
    if (photos.length > 1 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      setIndex((current) => (dx < 0 ? (current + 1) % photos.length : (current - 1 + photos.length) % photos.length));
      return;
    }
    if (start.moved || duration > 250 || Math.abs(dx) > TAP_SLOP || Math.abs(dy) > TAP_SLOP) return;

    const now = Date.now();
    const isDoubleTap = now - start.lastTapAt < DOUBLE_TAP_MS &&
      Math.abs(event.clientX - start.lastTapX) < 40 && Math.abs(event.clientY - start.lastTapY) < 40;
    if (isDoubleTap) {
      gesture.current.lastTapAt = 0;
      if (scale > 1.01) {
        resetZoom();
      } else {
        const rect = areaRef.current?.getBoundingClientRect();
        const { width, height } = getAreaSize();
        const localX = event.clientX - (rect?.left || 0);
        const localY = event.clientY - (rect?.top || 0);
        setScale(DOUBLE_TAP_SCALE);
        setOffset(clampOffset(
          DOUBLE_TAP_SCALE,
          (width / 2 - localX) * (DOUBLE_TAP_SCALE - 1),
          (height / 2 - localY) * (DOUBLE_TAP_SCALE - 1)
        ));
      }
    } else {
      gesture.current.lastTapAt = now;
      gesture.current.lastTapX = event.clientX;
      gesture.current.lastTapY = event.clientY;
    }
  };

  const viewer = open ? createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`${alt} photo viewer`}
      onClick={() => setOpen(false)}
    >
      <div className="relative h-[90vw] w-[90vw] max-h-[640px] max-w-[640px] overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div
          ref={areaRef}
          className="h-full w-full touch-none select-none overflow-hidden"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <img
            src={photos[index]}
            alt={alt}
            draggable={false}
            className="h-full w-full object-cover"
            style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`, transformOrigin: "center center", transition: gesture.current.moved ? "none" : "transform 180ms ease-out" }}
            onError={(event) => { (event.target as HTMLImageElement).style.display = "none"; }}
          />
        </div>

        <button type="button" aria-label="Close photo viewer" className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-lg leading-none text-white" onClick={() => setOpen(false)}>×</button>
        {photos.length > 1 && scale <= 1.01 ? (
          <>
            <button type="button" aria-label="Previous photo" className="absolute left-3 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-3xl leading-none text-white" onClick={() => setIndex((current) => (current - 1 + photos.length) % photos.length)}>‹</button>
            <button type="button" aria-label="Next photo" className="absolute right-3 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-3xl leading-none text-white" onClick={() => setIndex((current) => (current + 1) % photos.length)}>›</button>
            <div className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-black/45 px-2.5 py-1 text-xs font-bold text-white">{index + 1} / {photos.length}</div>
          </>
        ) : null}
      </div>
    </div>,
    document.body
  ) : null;

  return (
    <>
      <div
        className="h-full w-full cursor-zoom-in"
        role="button"
        tabIndex={0}
        aria-label={`Open ${alt} photo`}
        onClick={(event) => { event.stopPropagation(); openViewer(); }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            openViewer();
          }
        }}
      >
        {children}
      </div>
      {viewer}
    </>
  );
}
