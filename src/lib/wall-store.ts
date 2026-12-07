import "server-only";

import { v2 as cloudinary } from "cloudinary";
import { WALL_SIZE } from "@/lib/constants";

// Keep the original folder so existing wall items remain available.
const FEEDBACK_FOLDER = "mosaicwall-feedback/signatures";

export type WallItem = {
  slotIndex: number;
  feedbackId: string;
  name: string;
  feedback?: string;
  imageData: string;
  createdAt: string;
};

type WallListener = (items: WallItem[]) => void;

type CloudinaryAsset = {
  public_id: string;
  secure_url: string;
  created_at: string;
  context?: {
    custom?: Record<string, string>;
  };
};

type CloudinaryProvider = {
  id: string;
  options: {
    cloud_name: string;
    api_key: string;
    api_secret: string;
    secure: true;
  };
};

type StoredWallItem = WallItem & {
  provider: CloudinaryProvider;
};

const listeners = new Set<WallListener>();

function getCloudinaryProviders(): CloudinaryProvider[] {
  const providers: CloudinaryProvider[] = [];

  const addProvider = (id: string, cloudName?: string, apiKey?: string, apiSecret?: string) => {
    const values = [cloudName, apiKey, apiSecret];
    if (values.every(Boolean)) {
      providers.push({
        id,
        options: {
          cloud_name: cloudName!,
          api_key: apiKey!,
          api_secret: apiSecret!,
          secure: true,
        },
      });
      return;
    }

    if (values.some(Boolean)) {
      throw new Error(`Cloudinary ${id} is incomplete. Configure its cloud name, API key, and API secret.`);
    }
  };

  addProvider(
    "primary",
    process.env.CLOUDINARY_CLOUD_NAME,
    process.env.CLOUDINARY_API_KEY,
    process.env.CLOUDINARY_API_SECRET,
  );

  for (let index = 1; ; index += 1) {
    const prefix = `CLOUDINARY_FALLBACK_${index}`;
    const cloudName = process.env[`${prefix}_CLOUD_NAME`];
    const apiKey = process.env[`${prefix}_API_KEY`];
    const apiSecret = process.env[`${prefix}_API_SECRET`];

    if (!cloudName && !apiKey && !apiSecret) break;
    addProvider(`fallback ${index}`, cloudName, apiKey, apiSecret);
  }

  if (providers.length === 0) {
    throw new Error(
      "Cloudinary is not configured. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.",
    );
  }

  return providers;
}

function toWallItem(asset: CloudinaryAsset, fallbackSlotIndex: number): WallItem {
  const context = asset.context?.custom ?? {};
  const parsedSlotIndex = Number.parseInt(context.slotIndex ?? "", 10);
  const slotIndex =
    Number.isInteger(parsedSlotIndex) &&
    parsedSlotIndex >= 0 &&
    parsedSlotIndex < WALL_SIZE
      ? parsedSlotIndex
      : fallbackSlotIndex;

  return {
    slotIndex,
    feedbackId: asset.public_id,
    name: context.name || "Guest",
    feedback: context.feedback || undefined,
    imageData: asset.secure_url,
    createdAt: asset.created_at,
  };
}

function toPublicWallItem(item: StoredWallItem): WallItem {
  const { provider, ...publicItem } = item;
  void provider;
  return publicItem;
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    return String(error.message);
  }
  return String(error);
}

function shouldTryFallback(error: unknown) {
  const cloudinaryError = error as {
    http_code?: number;
    statusCode?: number;
    code?: string;
    message?: string;
  };
  const status = cloudinaryError.http_code ?? cloudinaryError.statusCode;
  const message = getErrorMessage(error).toLowerCase();

  return (
    status === 401 ||
    status === 402 ||
    status === 403 ||
    status === 420 ||
    status === 429 ||
    (typeof status === "number" && status >= 500) ||
    /(?:quota|credit|usage|rate limit|too many requests|limit exceeded|temporar(?:ily)? unavailable|account.*disabled)/.test(
      message,
    ) ||
    ["ECONNRESET", "ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT"].includes(
      cloudinaryError.code ?? "",
    )
  );
}

async function getStoredItems(): Promise<StoredWallItem[]> {
  const providers = getCloudinaryProviders();
  const results = await Promise.allSettled(
    providers.map(async (provider) => {
      const result = await cloudinary.api.resources({
        resource_type: "image",
        type: "upload",
        prefix: `${FEEDBACK_FOLDER}/`,
        max_results: 100,
        context: true,
        ...provider.options,
      });

      return (result.resources as CloudinaryAsset[]).map((asset) => ({
        asset,
        provider,
      }));
    }),
  );

  const availableAssets = results.flatMap((result, index) => {
    if (result.status === "fulfilled") return result.value;

    console.warn(
      `Could not read Cloudinary ${providers[index].id}; continuing with the available accounts:`,
      getErrorMessage(result.reason),
    );
    return [];
  });

  if (availableAssets.length === 0 && results.every((result) => result.status === "rejected")) {
    throw new Error("Could not read any configured Cloudinary account.");
  }

  const assets = availableAssets
    .sort(
      (a, b) =>
        Date.parse(a.asset.created_at || "") - Date.parse(b.asset.created_at || ""),
    )
    .slice(-WALL_SIZE);

  const items = assets.map(({ asset, provider }, index) => ({
    ...toWallItem(asset, index),
    provider,
  }));
  const occupied = new Set<number>();
  const collisions: WallItem[] = [];

  // Older uploads or simultaneous submissions can share a saved slot.
  // Reserve each distinct slot first, then put collisions in free slots.
  for (const item of items) {
    if (occupied.has(item.slotIndex)) {
      collisions.push(item);
    } else {
      occupied.add(item.slotIndex);
    }
  }

  for (const item of collisions) {
    const available = Array.from({ length: WALL_SIZE }, (_, index) => index)
      .find((index) => !occupied.has(index));
    if (available === undefined) break;
    item.slotIndex = available;
    occupied.add(available);
  }

  return items;
}

function notify(items: WallItem[]) {
  for (const listener of listeners) {
    listener(items);
  }
}

export async function getWallItems(): Promise<WallItem[]> {
  return (await getStoredItems()).map(toPublicWallItem);
}

export function subscribe(listener: WallListener) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export async function submitFeedback({
  name,
  feedback,
  imageData,
}: Pick<WallItem, "name" | "feedback" | "imageData">): Promise<WallItem> {
  const existingItems = await getStoredItems();
  const oldestItem =
    existingItems.length >= WALL_SIZE ? existingItems[0] : undefined;
  const usedSlots = new Set(existingItems.map((item) => item.slotIndex));
  const slotIndex =
    oldestItem?.slotIndex ??
    Array.from({ length: WALL_SIZE }, (_, index) => index).find(
      (index) => !usedSlots.has(index),
    ) ?? 0;

  let upload: Awaited<ReturnType<typeof cloudinary.uploader.upload>> | undefined;
  let uploadProvider: CloudinaryProvider | undefined;
  let lastError: unknown;
  const providers = getCloudinaryProviders();

  for (const [index, provider] of providers.entries()) {
    try {
      upload = await cloudinary.uploader.upload(imageData, {
        folder: FEEDBACK_FOLDER,
        public_id: `feedback-${Date.now()}-${crypto.randomUUID()}`,
        resource_type: "image",
        overwrite: false,
        context: {
          name,
          feedback: feedback ?? "",
          slotIndex: String(slotIndex),
        },
        ...provider.options,
      });
      uploadProvider = provider;
      break;
    } catch (error) {
      lastError = error;
      if (index === providers.length - 1 || !shouldTryFallback(error)) {
        throw error;
      }

      console.warn(
        `Cloudinary ${provider.id} could not accept the upload; trying the next account:`,
        getErrorMessage(error),
      );
    }
  }

  if (!upload || !uploadProvider) {
    throw lastError ?? new Error("No configured Cloudinary account accepted the upload.");
  }

  if (oldestItem) {
    try {
      await cloudinary.uploader.destroy(oldestItem.feedbackId, {
        resource_type: "image",
        invalidate: true,
        ...oldestItem.provider.options,
      });
    } catch (error) {
      // The new feedback was stored successfully, so keep it visible even if
      // Cloudinary cannot immediately remove the superseded asset.
      console.warn(
        "Could not remove the oldest Cloudinary feedback item:",
        getErrorMessage(error),
      );
    }
  }

  const item = toWallItem(
    {
      public_id: upload.public_id,
      secure_url: upload.secure_url,
      created_at: upload.created_at,
      context: {
        custom: { name, feedback: feedback ?? "", slotIndex: String(slotIndex) },
      },
    },
    slotIndex,
  );
  try {
    notify((await getStoredItems()).map(toPublicWallItem));
  } catch (error) {
    // SSE is an enhancement; do not report a successful upload as a failure
    // just because the refreshed wall snapshot is temporarily unavailable.
    console.warn("Could not refresh the live wall after upload:", getErrorMessage(error));
  }

  return item;
}
