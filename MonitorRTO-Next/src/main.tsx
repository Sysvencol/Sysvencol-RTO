import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { WidgetView } from "./components/WidgetView";
import "./index.css";

const isWidgetWindow = window.location.hash === "#widget";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {isWidgetWindow ? <WidgetView /> : <App />}
  </React.StrictMode>
);
