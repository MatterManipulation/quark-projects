// The field a press on New chat gives the focus on an iPhone, until the chat's
// own box is there to take it: its keyboard comes only for a focus given in the
// press itself, and stays as it goes on from one field to another.
import { useInHand, useWindowInSight } from "@matter/ui";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";

const onIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

const NewChatFieldContext = createContext({
  /** In the press itself: it takes the focus, empty, and no longer waits for an earlier chat. */
  hold: () => {},
  /** The chat came: its box takes what was typed once it takes words, and the
   * focus where the field still has it. Leaving its page before ends that. */
  goOn: (_chat: string) => {},
  /** No chat came: the focus goes back to what had it. */
  giveBack: () => {},
});

export const useNewChatField = () => useContext(NewChatFieldContext);

/** Draws `children` and the field beside them, not in them: Matter moves the
 * focus as its pages change, and takes it from the page that goes. */
export function NewChatField({ children }: { children: ReactNode }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const from = useRef<Element | null>(null);
  const [acts] = useState(() => {
    let waits: MutationObserver | undefined;
    /** The wait ends: the focus goes where the field still has it, and what was typed. */
    const putAway = () => {
      waits?.disconnect();
      const own = field.current;
      if (!own) return;
      own.blur();
      own.value = "";
      own.hidden = true;
    };
    return {
      putAway,
      hold: () => {
        const own = field.current;
        if (!own) return;
        waits?.disconnect();
        from.current = document.activeElement;
        own.value = "";
        own.hidden = false;
        own.focus({ preventScroll: true });
      },
      goOn: (chat: string) => {
        const own = field.current;
        const around = own?.parentElement;
        if (!own || !around) return;
        // Its page comes in sight, and Matter's box is off until the conversation is read:
        // nothing else says when. A chat still empty is the new one again, drawn already.
        let came = false;
        const take = () => {
          const page = around.querySelector(`[data-chat="${chat}"]`);
          const inSight = page != null && !page.closest("[inert]");
          if (came && !inSight) return putAway();
          came = inSight;
          const box = page?.querySelector<HTMLTextAreaElement>("textarea:enabled");
          if (!came || !box) return;
          if (document.activeElement === own) box.focus({ preventScroll: true });
          if (own.value) {
            box.setRangeText(own.value, box.value.length, box.value.length, "end");
            // Heard as typed: the draft is Matter's.
            box.dispatchEvent(new Event("input", { bubbles: true }));
          }
          putAway();
        };
        waits = new MutationObserver(take);
        waits.observe(around, {
          subtree: true,
          childList: true,
          attributeFilter: ["disabled", "inert"],
        });
        take();
      },
      giveBack: () => {
        if (document.activeElement === field.current && from.current instanceof HTMLElement) {
          // Not in TypeScript's own `FocusOptions` yet: a finger's press shows no ring.
          const quiet = { preventScroll: true, focusVisible: false };
          from.current.focus(quiet);
        }
        putAway();
      },
    };
  });
  // Home, or another window, is in front.
  const inSight = useWindowInSight();
  useEffect(() => {
    if (!inSight) acts.putAway();
  }, [inSight, acts]);
  return (
    <NewChatFieldContext.Provider value={acts}>
      {children}
      {useInHand() && onIphone() && (
        <textarea ref={field} hidden className="projects-new-chat-field" aria-label="Message" />
      )}
    </NewChatFieldContext.Provider>
  );
}
