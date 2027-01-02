import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { useStore } from "./core/store";

void useStore.getState().loadCatalog();
void useStore.getState().loadDocuments();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
