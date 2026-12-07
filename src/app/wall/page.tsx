"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WALL_SIZE } from "@/lib/constants";
import { getSlotLayout } from "@/lib/wall-layout";

const IDLE_REPLAY_DELAY_MS = 10 * 60 * 1000;
const ENTRY_ANIMATION_MS = 2_000;
const REPLAY_INTERVAL_MS = ENTRY_ANIMATION_MS + 450;
type WallItem = {
  slotIndex: number;
  feedbackId: string;
  name: string;
  feedback?: string;
  imageData: string;
  createdAt: string;
};

function isValidImageData(value: string) {
  return (
    value.startsWith("data:image/") ||
    value.startsWith("https://res.cloudinary.com/")
  );
}

type WallDoodleProps = {
  item: WallItem;
  itemCount: number;
  isEntering: boolean;
  onEnterComplete: (id: string) => void;
  onError: (id: string) => void;
};

function FeedbackText({ feedback }: { feedback: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const box = boxRef.current;
    const text = textRef.current;
    if (!box || !text) return;

    const resize = () => {
      const style = window.getComputedStyle(box);
      const width = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const height = box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      if (!width || !height) return;

      // Find the largest font that fits the actual message and slot dimensions.
      let low = 1;
      let high = Math.max(1, Math.min(Math.floor(height * 0.65), Math.floor(parseFloat(style.fontSize))));
      while (low < high) {
        const size = Math.ceil((low + high) / 2);
        text.style.fontSize = `${size}px`;
        if (text.scrollWidth <= text.clientWidth && text.scrollHeight <= height) {
          low = size;
        } else {
          high = size - 1;
        }
      }
      text.style.fontSize = `${low}px`;
      box.parentElement?.style.setProperty("--feedback-name-size", `${low + 4}px`);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(box);
    return () => observer.disconnect();
  }, [feedback]);

  return (
    <div ref={boxRef} className="feedback-card-text">
      <span ref={textRef}>{feedback}</span>
    </div>
  );
}

function WallDoodle({
  item,
  itemCount,
  isEntering,
  onEnterComplete,
  onError,
}: WallDoodleProps) {
  const layout = getSlotLayout(item.slotIndex, itemCount);

  return (
    <div
      className={`signature-card ${isEntering ? "signature-card-enter" : ""}`}
      style={{
        left: `${layout.posX}%`,
        top: `${layout.posY}%`,
        width: `${layout.slotWidthPct}%`,
        height: `${layout.slotHeightPct}%`,
        ["--final-left" as string]: `${layout.posX}%`,
        ["--final-top" as string]: `${layout.posY}%`,
        ["--card-scale" as string]: layout.scale,
      }}
      onAnimationEnd={(event) => {
        if (
          isEntering &&
          event.animationName === "signature-card-enter"
        ) {
          onEnterComplete(item.feedbackId);
        }
      }}
    >
      {item.feedback ? (
        <FeedbackText feedback={item.feedback} />
      ) : (
        <img
          src={item.imageData}
          alt={`Feedback from ${item.name || "guest"}`}
          className="signature-card-image"
          draggable={false}
          onError={() => onError(item.feedbackId)}
        />
      )}
      <p className="signature-card-name">{item.name || "Guest"}</p>
    </div>
  );
}

export default function WallPage() {
  const [items, setItems] = useState<WallItem[]>([]);
  const [enteringIds, setEnteringIds] = useState<Set<string>>(new Set());
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [lastActivityAt, setLastActivityAt] = useState<number | null>(null);
  const [fullWallSnapshotKey, setFullWallSnapshotKey] = useState<string | null>(
    null,
  );
  const wallArtboardRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<WallItem[]>([]);
  const initialFetchDoneRef = useRef(false);

  const handleEnterComplete = useCallback((id: string) => {
    setEnteringIds((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  }, []);

  const handleImageError = useCallback((id: string) => {
    setHiddenIds((current) => new Set(current).add(id));
  }, []);

  const triggerEntrance = useCallback((id: string) => {
    setEnteringIds((current) => new Set(current).add(id));
  }, []);

  const downloadFullWallSnapshot = useCallback(async () => {
    const artboard = wallArtboardRef.current;
    if (!artboard) return;

    try {
      const { default: html2canvas } = await import("html2canvas");
      const canvas = await html2canvas(artboard, {
        backgroundColor: "#000000",
        scale: 2,
        useCORS: true,
        logging: false,
        onclone: (clonedDocument) => {
          const clonedArtboard = clonedDocument.querySelector<HTMLElement>(
            ".wall-artboard",
          );
          if (!clonedArtboard) return;

          // Keep the clone at the exact visible wall dimensions.
          clonedArtboard.style.width = `${artboard.clientWidth}px`;
          clonedArtboard.style.height = `${artboard.clientHeight}px`;
          clonedArtboard.style.aspectRatio = "auto";

          const sourceImages = artboard.querySelectorAll<HTMLImageElement>(
            ".signature-card-image",
          );
          const clonedImages = clonedArtboard.querySelectorAll<HTMLImageElement>(
            ".signature-card-image",
          );

          // html2canvas can stretch <img> elements with object-fit in a flex
          // layout. Background images retain the correct contained proportions.
          for (const [index, clonedImage] of clonedImages.entries()) {
            const sourceImage = sourceImages[index];
            if (!sourceImage) continue;

            const snapshotImage = clonedDocument.createElement("div");
            snapshotImage.className = clonedImage.className;
            snapshotImage.style.backgroundImage = `url(${JSON.stringify(
              sourceImage.currentSrc || sourceImage.src,
            )})`;
            snapshotImage.style.backgroundPosition = "center";
            snapshotImage.style.backgroundRepeat = "no-repeat";
            snapshotImage.style.backgroundSize = "contain";
            snapshotImage.style.height = "70%";
            snapshotImage.style.minHeight = "0";
            snapshotImage.style.flex = "0 0 70%";
            clonedImage.replaceWith(snapshotImage);
          }

          // Reserve a dedicated, visible text band below each signature.
          for (const name of clonedArtboard.querySelectorAll<HTMLElement>(
            ".signature-card-name",
          )) {
            name.style.height = "30%";
            name.style.minHeight = "0";
            name.style.flex = "0 0 30%";
            name.style.display = "flex";
            name.style.alignItems = "center";
            name.style.justifyContent = "center";
            name.style.overflow = "visible";
          }

          // Snap every card to its final grid position for the saved image.
          for (const card of clonedArtboard.querySelectorAll<HTMLElement>(
            ".signature-card",
          )) {
            card.classList.remove("signature-card-enter");
            card.style.animation = "none";
            card.style.transform = "translate(-50%, -50%) scale(1)";
          }
        },
      });

      canvas.toBlob((blob) => {
        if (!blob) return;

        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const timestamp = new Date()
          .toISOString()
          .replace(/[:.]/g, "-");
        link.href = url;
        link.download = `signature-wall-${timestamp}.png`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, "image/png");
    } catch {
      // The wall remains usable if a browser blocks an automatic download.
    }
  }, []);

  const applyItems = useCallback(
    (incoming: WallItem[], options?: { fromInitialFetch?: boolean }) => {
      const validItems = incoming.filter((item) =>
        isValidImageData(item.imageData),
      );
      const previousIds = new Set(
        itemsRef.current.map((item) => item.feedbackId),
      );
      const addedIds = validItems
        .filter((item) => !previousIds.has(item.feedbackId))
        .map((item) => item.feedbackId);

      if (options?.fromInitialFetch) {
        // Existing feedback on page load — show without entry animation.
      } else if (addedIds.length > 0 && initialFetchDoneRef.current) {
        for (const id of addedIds) triggerEntrance(id);
      }

      itemsRef.current = validItems;
      setItems(validItems);

      if (options?.fromInitialFetch) {
        const latestSavedAt = Math.max(
          ...validItems.map((item) => Date.parse(item.createdAt) || 0),
        );
        setLastActivityAt(latestSavedAt || Date.now());
        if (validItems.length >= WALL_SIZE) {
          setFullWallSnapshotKey(
            validItems.map((item) => item.feedbackId).join(","),
          );
        }
      } else if (addedIds.length > 0) {
        // A new feedback item pauses any idle replay for another ten minutes.
        setLastActivityAt(Date.now());
        if (validItems.length >= WALL_SIZE) {
          // Every replacement creates a new full-wall snapshot.
          setFullWallSnapshotKey(addedIds.join(","));
        }
      }
    },
    [triggerEntrance],
  );

  useEffect(() => {
    if (items.length < WALL_SIZE || lastActivityAt === null) return;

    let replayInterval: number | undefined;
    let replayCursor = 0;
    const delay = Math.max(
      0,
      lastActivityAt + IDLE_REPLAY_DELAY_MS - Date.now(),
    );

    const startReplay = () => {
      const replayNext = () => {
        const wallItems = [...itemsRef.current].sort(
          (a, b) => a.slotIndex - b.slotIndex,
        );
        const item = wallItems[replayCursor % wallItems.length];
        if (!item) return;

        triggerEntrance(item.feedbackId);
        replayCursor += 1;
      };

      replayNext();
      replayInterval = window.setInterval(replayNext, REPLAY_INTERVAL_MS);
    };

    const replayTimeout = window.setTimeout(startReplay, delay);

    return () => {
      window.clearTimeout(replayTimeout);
      if (replayInterval !== undefined) window.clearInterval(replayInterval);
    };
  }, [items.length, lastActivityAt, triggerEntrance]);

  useEffect(() => {
    let source: EventSource | null = null;
    let cancelled = false;

    const connect = () => {
      source = new EventSource("/api/feedback/stream");

      source.onmessage = (event) => {
        if (!event.data?.trim()) return;

        try {
          const data = JSON.parse(event.data) as { items: WallItem[] };
          applyItems(data.items);
        } catch {
          // ignore malformed payloads
        }
      };
      source.onerror = () => {
        source?.close();
        window.setTimeout(() => {
          if (!cancelled) connect();
        }, 1000);
      };
    };

    fetch("/api/feedback")
      .then(async (response) => {
        if (!response.ok) throw new Error("Failed to load feedback");
        const text = await response.text();
        if (!text.trim()) return { items: [] as WallItem[] };
        return JSON.parse(text) as { items: WallItem[] };
      })
      .then((data: { items: WallItem[] }) =>
        applyItems(data.items, { fromInitialFetch: true }),
      )
      .catch(() => {
        // ignore initial fetch errors; SSE will still connect
      })
      .finally(() => {
        if (cancelled) return;
        initialFetchDoneRef.current = true;
        connect();
      });

    return () => {
      cancelled = true;
      source?.close();
    };
  }, [applyItems]);

  const visibleItems = useMemo(
    () => items.filter((item) => !hiddenIds.has(item.feedbackId)),
    [items, hiddenIds],
  );

  const itemCount = visibleItems.length;

  useEffect(() => {
    if (itemCount < WALL_SIZE || !fullWallSnapshotKey) return;

    // Wait until the feedback that fills or replaces a full wall has settled.
    const snapshotTimer = window.setTimeout(
      () => void downloadFullWallSnapshot(),
      ENTRY_ANIMATION_MS + 200,
    );

    return () => window.clearTimeout(snapshotTimer);
  }, [downloadFullWallSnapshot, fullWallSnapshotKey, itemCount]);

  return (
    <main className="wall-shell">
      <section className="wall-canvas" aria-label="Signed feedback">
        <h1 className="sr-only">Feedback Wall</h1>
        <div ref={wallArtboardRef} className="wall-artboard">
          <div className="signature-card-list">
            {visibleItems.map((item) => (
              <WallDoodle
                key={item.feedbackId}
                item={item}
                itemCount={itemCount}
                isEntering={enteringIds.has(item.feedbackId)}
                onEnterComplete={handleEnterComplete}
                onError={handleImageError}
              />
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
