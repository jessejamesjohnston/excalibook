// SPDX-License-Identifier: MIT
import { createRoot } from "react-dom/client";
import "@excalidraw/excalidraw/index.css";
// Figtree, the interface typeface of Merriment Labs' apps, for the app's own panels (Settings,
// the startup notice).
import "@fontsource/figtree/latin-400.css";
import "@fontsource/figtree/latin-500.css";
import "@fontsource/figtree/latin-600.css";
import "./app.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(<App />);
