const CARD_WIDTH = 1400;
const CARD_HEIGHT = 800;
const PADDING = 88;
const MIN_FONT_SIZE = 32;
const MAX_FONT_SIZE = 76;

function wrapParagraph(
  context: CanvasRenderingContext2D,
  paragraph: string,
  maximumWidth: number,
) {
  const words = paragraph.trim().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return [""];

  const lines: string[] = [];
  let line = "";

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && context.measureText(candidate).width > maximumWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }

  if (line) lines.push(line);
  return lines;
}

/**
 * The wall stores image assets in Cloudinary. Render typed feedback into a
 * transparent PNG so the typed-feedback flow keeps that durable contract.
 */
export function createFeedbackImage(feedback: string) {
  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;

  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser cannot prepare the feedback card.");

  const maximumWidth = CARD_WIDTH - PADDING * 2;
  const maximumHeight = CARD_HEIGHT - PADDING * 2;
  let fontSize = MAX_FONT_SIZE;
  let lines: string[] = [];

  for (; fontSize >= MIN_FONT_SIZE; fontSize -= 2) {
    context.font = `600 ${fontSize}px Arial, sans-serif`;
    lines = feedback
      .split(/\r?\n/u)
      .flatMap((paragraph) => wrapParagraph(context, paragraph, maximumWidth));

    if (lines.length * fontSize * 1.3 <= maximumHeight) break;
  }

  context.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  context.fillStyle = "#111111";
  context.textBaseline = "top";
  context.font = `600 ${fontSize}px Arial, sans-serif`;

  const lineHeight = fontSize * 1.3;
  const contentHeight = lines.length * lineHeight;
  let y = Math.max(PADDING, (CARD_HEIGHT - contentHeight) / 2);
  for (const line of lines) {
    context.fillText(line, PADDING, y, maximumWidth);
    y += lineHeight;
  }

  return canvas.toDataURL("image/png");
}
