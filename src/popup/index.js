import React from "react";
import ReactDOM from "react-dom";
import PopupPage from "./components/PopupPage";
import { loadContainers } from "./actions/containers";
import "./styles/body.scss";

loadContainers().finally(() => {
  ReactDOM.render(<PopupPage />, document.getElementById("root"));
});
