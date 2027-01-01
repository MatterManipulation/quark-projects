import { useCall } from "@matter/sdk/window";
import { useState } from "react";
import { projectsService } from "../src/service.js";
import { useNewChatField } from "./NewChatField.js";
import type { Shown } from "./ProjectsWindow.js";

/** A new chat in a project, opened once made: one at a time, which every
 * project's New chat waits on. `from` is where it was asked, the head or a
 * block, where a refusal is said. */
export function useNewChat(show: (shown: Shown) => void) {
  const { run, busy, problem } = useCall(projectsService.startChat);
  const [from, setFrom] = useState<"head" | "block">();
  const { hold, goOn, giveBack } = useNewChatField();
  const start = (project: string, at: "head" | "block") => {
    setFrom(at);
    hold();
    void run({ project }).then((made) => {
      if (made.ok) {
        show({ chat: made.value.id });
        goOn(made.value.id);
        // A press while one starts asks nothing, and ends nothing.
      } else if (made.reason !== "busy") giveBack();
    });
  };
  return { start, busy, problem, from };
}
