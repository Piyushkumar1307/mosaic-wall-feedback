"use client";

import { getStroke } from "perfect-freehand";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";

const STROKE_COLOR = "#000000";
const STROKE_SIZE = 6;

type InputPoint = [x: number, y: number, pressure: number];

export type DoodleCanvasHandle = {
  clear: () => void;
  hasDrawing: () => boolean;
  toDataUrl: () => string | null;
};

type DoodleCanvasProps = {
  onDrawingChange?: (hasDrawing: boolean) => void;
  disabled?: boolean;
  thickness: number;
  smoothness: number;
  strokeStyle: "uniform" | "natural" | "tapered";
};

function cropCanvasToDataUrl(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const { width, height } = canvas;
  const pixels = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = pixels[(y * width + x) * 4 + 3];
      if (alpha > 0) {
        found = true;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }

  if (!found) return null;

  const padding = Math.round(STROKE_SIZE * 3 * (window.devicePixelRatio || 1));
  minX = Math.max(0, minX - padding);
  minY = Math.max(0, minY - padding);
  maxX = Math.min(width - 1, maxX + padding);
  maxY = Math.min(height - 1, maxY + padding);

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const cropped = document.createElement("canvas");
  cropped.width = cropW;
  cropped.height = cropH;

  const cropCtx = cropped.getContext("2d");
  if (!cropCtx) return null;

  cropCtx.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
  return cropped.toDataURL("image/png");
}

function getPoint(canvas: HTMLCanvasElement, event: PointerEvent): InputPoint {
  const rect = canvas.getBoundingClientRect();
  return [
    event.clientX - rect.left,
    event.clientY - rect.top,
    Math.max(0.1, event.pressure || 0.5),
  ];
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  points: InputPoint[],
  isComplete: boolean,
  thickness: number,
  smoothness: number,
  strokeStyle: DoodleCanvasProps["strokeStyle"],
) {
  if (points.length === 0) return;

  const outline = getStroke(points, {
    size: thickness,
    thinning: strokeStyle === "uniform" ? 0 : 0.4,
    smoothing: smoothness,
    streamline: smoothness,
    simulatePressure: strokeStyle !== "uniform",
    last: isComplete,
    start: { cap: true },
    end: { cap: true, taper: strokeStyle === "tapered" ? thickness * 4 : 0 },
  });

  if (outline.length === 0) return;

  ctx.beginPath();
  const first = outline[0];
  const last = outline[outline.length - 1];
  ctx.moveTo((first[0] + last[0]) / 2, (first[1] + last[1]) / 2);
  for (let index = 0; index < outline.length; index += 1) {
    const point = outline[index];
    const next = outline[(index + 1) % outline.length];
    ctx.quadraticCurveTo(
      point[0], point[1],
      (point[0] + next[0]) / 2, (point[1] + next[1]) / 2,
    );
  }
  ctx.closePath();
  ctx.fill();
}

const DoodleCanvas = forwardRef<DoodleCanvasHandle, DoodleCanvasProps>(
  function DoodleCanvas({ onDrawingChange, disabled = false, thickness, smoothness, strokeStyle }, ref) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const strokesRef = useRef<InputPoint[][]>([]);
    const activeStrokeRef = useRef<InputPoint[] | null>(null);
    const activePointerRef = useRef<number | null>(null);
    const sizeRef = useRef({ width: 0, height: 0, ratio: 1 });

    const notifyChange = useCallback(
      (hasDrawing: boolean) => {
        onDrawingChange?.(hasDrawing);
      },
      [onDrawingChange],
    );

    const render = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const { width, height, ratio } = sizeRef.current;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = STROKE_COLOR;

      for (const stroke of strokesRef.current) {
        drawStroke(ctx, stroke, true, thickness, smoothness, strokeStyle);
      }
      if (activeStrokeRef.current) {
        drawStroke(ctx, activeStrokeRef.current, false, thickness, smoothness, strokeStyle);
      }
    }, [thickness, smoothness, strokeStyle]);

    const setupCanvas = useCallback(() => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const ratio = window.devicePixelRatio || 1;
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) return;

      sizeRef.current = { width, height, ratio };
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      render();
    }, [render]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      setupCanvas();
      const observer = new ResizeObserver(setupCanvas);
      observer.observe(container);
      return () => observer.disconnect();
    }, [setupCanvas]);

    const appendPoint = useCallback((event: PointerEvent) => {
      const canvas = canvasRef.current;
      const activeStroke = activeStrokeRef.current;
      if (!canvas || !activeStroke) return;

      const coalesced = event.getCoalescedEvents?.();
      const events = coalesced?.length ? coalesced : [event];
      for (const pointerEvent of events) {
        const point = getPoint(canvas, pointerEvent);
        const previous = activeStroke.at(-1);
        if (
          !previous ||
          Math.hypot(point[0] - previous[0], point[1] - previous[1]) > 0.1
        ) {
          activeStroke.push(point);
        }
      }
    }, []);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const onPointerDown = (event: PointerEvent) => {
        if (disabled || activePointerRef.current !== null) return;

        event.preventDefault();
        canvas.setPointerCapture(event.pointerId);
        activePointerRef.current = event.pointerId;
        activeStrokeRef.current = [getPoint(canvas, event)];
        notifyChange(true);
        render();
      };

      const onPointerMove = (event: PointerEvent) => {
        if (activePointerRef.current !== event.pointerId) return;

        event.preventDefault();
        appendPoint(event);
        render();
      };

      const endStroke = (event: PointerEvent) => {
        if (activePointerRef.current !== event.pointerId) return;

        event.preventDefault();
        appendPoint(event);
        const activeStroke = activeStrokeRef.current;
        if (activeStroke?.length) strokesRef.current.push(activeStroke);
        activeStrokeRef.current = null;
        activePointerRef.current = null;
        if (canvas.hasPointerCapture(event.pointerId)) {
          canvas.releasePointerCapture(event.pointerId);
        }
        render();
      };

      canvas.addEventListener("pointerdown", onPointerDown);
      canvas.addEventListener("pointermove", onPointerMove);
      canvas.addEventListener("pointerup", endStroke);
      canvas.addEventListener("pointercancel", endStroke);

      return () => {
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointermove", onPointerMove);
        canvas.removeEventListener("pointerup", endStroke);
        canvas.removeEventListener("pointercancel", endStroke);
      };
    }, [appendPoint, disabled, notifyChange, render]);

    useImperativeHandle(ref, () => ({
      clear: () => {
        strokesRef.current = [];
        activeStrokeRef.current = null;
        render();
        notifyChange(false);
      },
      hasDrawing: () =>
        strokesRef.current.length > 0 || activeStrokeRef.current !== null,
      toDataUrl: () => {
        const canvas = canvasRef.current;
        if (!canvas || strokesRef.current.length === 0) return null;
        return cropCanvasToDataUrl(canvas);
      },
    }));

    return (
      <div ref={containerRef} className="doodle-wrap">
        <canvas
          ref={canvasRef}
          className="doodle-canvas"
          aria-label="Draw your signature with finger or mouse"
          aria-disabled={disabled}
        />
      </div>
    );
  },
);

export default DoodleCanvas;
