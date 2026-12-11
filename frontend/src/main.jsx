import React from "react";
import ReactDOM from "react-dom/client";

import "leaflet/dist/leaflet.css";
import "./styles.css";

const root = typeof document !== "undefined" ? document.getElementById("root") : null;

async function bootstrap() {
  if (!root) {
    return;
  }

  const { default: App } = await import("./App.jsx");
  const { HashRouter } = await import("react-router-dom");

  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <HashRouter>
        <App />
      </HashRouter>
    </React.StrictMode>
  );
}

bootstrap().catch((error) => {
  if (root) {
    root.innerHTML = '<div style="padding:16px;font-family:sans-serif">Failed to load VeloCY.</div>';
  }
  console.error(error);
});
