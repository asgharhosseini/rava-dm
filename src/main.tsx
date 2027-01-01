import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { ProgressWindow } from "./ProgressWindow";
import { EndActionWindow } from "./EndActions";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {new URLSearchParams(location.search).has("end-action") ? (
      <EndActionWindow />
    ) : new URLSearchParams(location.search).get("download") ? (
      <ProgressWindow
        id={new URLSearchParams(location.search).get("download")!}
      />
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
