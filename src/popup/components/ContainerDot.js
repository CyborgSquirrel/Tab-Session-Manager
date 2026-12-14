import React from "react";

export default ({ color }) => (
  <span
    className="containerDot"
    style={{
      display: "inline-block",
      width: 8,
      height: 8,
      borderRadius: "50%",
      marginRight: 4,
      flexShrink: 0,
      backgroundColor: color || "transparent",
      border: color ? "none" : "1px solid currentColor",
      boxSizing: "border-box"
    }}
  />
);
