import { defineUi } from "@matter/sdk/window";
import { ProjectGlance } from "./ProjectGlance.js";
import { ProjectsLayout, ProjectsPlace } from "./ProjectsWindow.js";
import { views } from "./views.js";
// Its styles by surface, in this order: each may build on the ones before it.
import "./styles/base.css";
import "./styles/sidebar.css";
import "./styles/page.css";
import "./styles/panel.css";
import "./styles/dialogs.css";
import "./styles/glance.css";
import "./styles/touch.css";
import "./styles/hand.css";

export default defineUi({
  views,
  components: { projects: ProjectsPlace, project: ProjectGlance },
  layout: ProjectsLayout,
});
