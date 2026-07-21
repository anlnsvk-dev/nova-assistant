export type ListenResult =
  | { ok: true; transcript: string }
  | { ok: false; reason: "no-support" | "no-speech" | "denied" | "aborted" | "error" };

function getRecognitionCtor(): SpeechRecognitionStatic | undefined {
  return window.SpeechRecognition ?? window.webkitSpeechRecognition;
}

export function isSpeechSupported(): boolean {
  return Boolean(getRecognitionCtor()) && "speechSynthesis" in window;
}

/**
 * Listens for a single utterance and resolves with the final transcript.
 * Call `controller.stop()` to end listening early (e.g. user taps the orb again).
 */
export function listenOnce(): { promise: Promise<ListenResult>; stop: () => void } {
  const Ctor = getRecognitionCtor();

  if (!Ctor) {
    return {
      promise: Promise.resolve({ ok: false, reason: "no-support" }),
      stop: () => {},
    };
  }

  const recognition = new Ctor();
  recognition.lang = "en-US";
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  let settled = false;

  const promise = new Promise<ListenResult>((resolve) => {
    const finish = (result: ListenResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    recognition.onresult = (event) => {
      const transcript = event.results[event.results.length - 1]?.[0]?.transcript ?? "";
      finish({ ok: true, transcript: transcript.trim() });
    };

    recognition.onerror = (event) => {
      if (event.error === "no-speech") finish({ ok: false, reason: "no-speech" });
      else if (event.error === "not-allowed" || event.error === "service-not-allowed")
        finish({ ok: false, reason: "denied" });
      else if (event.error === "aborted") finish({ ok: false, reason: "aborted" });
      else finish({ ok: false, reason: "error" });
    };

    recognition.onend = () => {
      finish({ ok: false, reason: "no-speech" });
    };

    recognition.start();
  });

  return {
    promise,
    stop: () => recognition.stop(),
  };
}

/**
 * Speaks text aloud and resolves once speech finishes (or fails).
 */
export function speak(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window) || !text) {
      resolve();
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });
}

export function stopSpeaking(): void {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}
