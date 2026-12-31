/**
 * One line of text asked from the person, in place of `window.prompt`.
 *
 * The desktop application has no `window.prompt`, and a browser may suppress
 * it: in both, the button that called it did nothing and said nothing. This is
 * the page's own dialog, called the same way: the text, or null when cancelled.
 * `secret` hides what is typed.
 */
export function askText(question: string, initial = "", secret = false): Promise<string | null> {
  return new Promise((resolve) => {
    const before = document.activeElement as HTMLElement | null;
    const dialog = document.createElement("dialog");
    dialog.className = "m-auto w-[min(420px,calc(100vw-2rem))] rounded-xl border border-line-strong bg-canvas-raised p-4 text-ink shadow-2xl backdrop:bg-canvas/70";
    dialog.setAttribute("aria-label", question);

    const form = document.createElement("form");
    form.className = "flex flex-col gap-3";
    const label = document.createElement("label");
    label.className = "flex flex-col gap-2 whitespace-pre-line text-[15px]";
    // As text, never as markup: a question may carry a name someone typed.
    label.append(document.createTextNode(question));
    const input = document.createElement("input");
    input.value = initial;
    if (secret) {
      input.type = "password";
      input.autocomplete = "current-password";
    }
    input.className = "min-h-11 rounded-xl bg-canvas px-3 text-[15px] text-ink outline-none ring-1 ring-line focus:ring-brand-edge";
    label.append(input);

    const row = document.createElement("div");
    row.className = "flex justify-end gap-2";
    const button = (text: string, type: "button" | "submit", look: string) => {
      const b = document.createElement("button");
      b.type = type;
      b.textContent = text;
      b.className = `min-h-10 rounded-full px-4 text-[14px] ${look}`;
      return b;
    };
    const cancel = button("Cancel", "button", "bg-surface-hover text-ink");
    row.append(cancel, button("OK", "submit", "bg-ink text-inverse"));
    form.append(label, row);
    dialog.append(form);

    let done = false;
    const end = (value: string | null) => {
      if (done) return;
      done = true;
      dialog.remove();
      before?.focus?.();
      resolve(value);
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      end(input.value);
    });
    cancel.addEventListener("click", () => end(null));
    // Escape: the browser cancels, then closes.
    dialog.addEventListener("cancel", () => end(null));
    dialog.addEventListener("close", () => end(null));

    // Under `.studio` the theme's rules for fields apply as on the page.
    (document.querySelector(".studio") ?? document.body).append(dialog);
    dialog.showModal();
    input.focus();
    input.select();
  });
}
