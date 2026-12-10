import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "./i18n";
import { CloudApp } from "./CloudApp";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider><CloudApp /></I18nProvider>
  </StrictMode>,
);

