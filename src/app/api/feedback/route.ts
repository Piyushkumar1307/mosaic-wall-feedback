import { NextResponse } from "next/server";
import { getWallItems, submitFeedback } from "@/lib/wall-store";

const MAX_IMAGE_BYTES = 2_000_000;
const MAX_NAME_LENGTH = 80;
const MAX_FEEDBACK_LENGTH = 240;

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ items: await getWallItems() });
  } catch (error) {
    console.error("Failed to load wall items:", error);
    return NextResponse.json(
      { error: "Cloudinary storage is not configured" },
      { status: 503 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const imageData =
      typeof body.imageData === "string" ? body.imageData.trim() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const feedback =
      typeof body.feedback === "string" ? body.feedback.trim() : "";

    if (!name) {
      return NextResponse.json(
        { error: "Please enter your name before sending feedback" },
        { status: 400 },
      );
    }

    if (name.length > MAX_NAME_LENGTH) {
      return NextResponse.json(
        { error: `Name must be ${MAX_NAME_LENGTH} characters or fewer` },
        { status: 400 },
      );
    }

    if (!feedback) {
      return NextResponse.json(
        { error: "Please enter your feedback before sending" },
        { status: 400 },
      );
    }

    if (feedback.length > MAX_FEEDBACK_LENGTH) {
      return NextResponse.json(
        {
          error: `Feedback must be ${MAX_FEEDBACK_LENGTH} characters or fewer`,
        },
        { status: 400 },
      );
    }

    if (!imageData) {
      return NextResponse.json(
        { error: "Feedback image is required" },
        { status: 400 },
      );
    }

    if (!imageData.startsWith("data:image/png;base64,")) {
      return NextResponse.json(
        { error: "Invalid feedback image format" },
        { status: 400 },
      );
    }

    const base64Length = imageData.length - "data:image/png;base64,".length;
    const approximateBytes = (base64Length * 3) / 4;

    if (approximateBytes > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        { error: "Feedback is too large. Try a shorter message." },
        { status: 400 },
      );
    }

    const item = await submitFeedback({ name, feedback, imageData });

    return NextResponse.json({ item }, { status: 201 });
  } catch (error) {
    console.error("Failed to submit feedback:", error);
    return NextResponse.json(
      { error: "Failed to submit feedback" },
      { status: 500 },
    );
  }
}
