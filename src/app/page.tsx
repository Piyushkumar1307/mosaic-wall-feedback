"use client";

import { FormEvent, useState } from "react";
import { createFeedbackImage } from "@/lib/feedback-image";

const MAX_FEEDBACK_LENGTH = 240;

export default function SubmitPage() {
  const [name, setName] = useState("");
  const [feedback, setFeedback] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">(
    "idle",
  );
  const [errorMessage, setErrorMessage] = useState("");

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();

    const trimmedName = name.trim();
    const trimmedFeedback = feedback.trim();
    if (!trimmedName) {
      setErrorMessage("Please enter your name before sending feedback.");
      setStatus("error");
      return;
    }

    if (!trimmedFeedback) {
      setErrorMessage("Please enter your feedback before sending.");
      setStatus("error");
      return;
    }

    setStatus("sending");
    setErrorMessage("");

    try {
      const imageData = createFeedbackImage(trimmedFeedback);
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          feedback: trimmedFeedback,
          imageData,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? "Failed to send feedback");
      }

      setName("");
      setFeedback("");
      setStatus("sent");
      setTimeout(() => setStatus("idle"), 1500);
    } catch (error) {
      setStatus("error");
      setErrorMessage(
        error instanceof Error ? error.message : "Something went wrong",
      );
    }
  }

  return (
    <main className="submit-shell">
      <section className="submit-panel" aria-label="Send feedback to the wall">
        <form id="feedback-form" onSubmit={handleSubmit} className="submit-form">
          <label className="name-field">
            <span className="sr-only">Your name</span>
            <input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (status === "error") setStatus("idle");
              }}
              className="name-input"
              type="text"
              name="name"
              autoComplete="name"
              maxLength={80}
              placeholder="Enter your name"
              disabled={status === "sending"}
              required
            />
          </label>

          <label className="feedback-field">
            <span className="sr-only">Your feedback</span>
            <textarea
              value={feedback}
              onChange={(event) => {
                setFeedback(event.target.value);
                if (status === "error") setStatus("idle");
              }}
              className="feedback-input"
              name="feedback"
              maxLength={MAX_FEEDBACK_LENGTH}
              placeholder="Type your feedback here"
              autoCapitalize="sentences"
              inputMode="text"
              disabled={status === "sending"}
              required
            />
            <span className="feedback-character-count" aria-live="polite">
              {feedback.length}/{MAX_FEEDBACK_LENGTH}
            </span>
          </label>

          {status === "sent" && (
            <p className="submit-message success" role="status">
              Your feedback is on the wall.
            </p>
          )}
          {status === "error" && errorMessage && (
            <p className="submit-message error" role="alert">
              {errorMessage}
            </p>
          )}
        </form>
      </section>
      <div className="submit-controls">
        <div className="submit-footer">
          <button
            type="button"
            className="submit-clear-button"
            onClick={() => {
              setName("");
              setFeedback("");
              setErrorMessage("");
              setStatus("idle");
            }}
            disabled={(!name && !feedback) || status === "sending"}
          >
            Clear
          </button>
          <button
            type="submit"
            form="feedback-form"
            disabled={status === "sending" || !name.trim() || !feedback.trim()}
            className="submit-button"
          >
            {status === "sending" ? "Sending…" : "Send"}
          </button>
        </div>
      </div>
    </main>
  );
}
