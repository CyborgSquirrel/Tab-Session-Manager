import React, { useState } from "react";
import browser from "webextension-polyfill";
import { setSettings, getSettings } from "src/settings/settings";
import "../styles/WindowTitlePrefixForm.scss";

// Text field for the window title prefix, with a preview that makes its spaces visible
export default () => {
  const [template, setTemplate] = useState(getSettings("windowTitlePrefix") || "");

  const handleChange = e => {
    setTemplate(e.target.value);
    setSettings("windowTitlePrefix", e.target.value);
  };

  const prefix = template.replaceAll(
    "{session}",
    browser.i18n.getMessage("windowTitlePrefixExampleSession")
  );

  return (
    <div className="windowTitlePrefixForm">
      <input
        type="text"
        id="windowTitlePrefix"
        placeholder="{session} · "
        value={template}
        onChange={handleChange}
      />
      <p className="preview" title={browser.i18n.getMessage("windowTitlePrefixPreviewLabel")}>
        {prefix && <span className="prefix">{prefix}</span>}
        <span className="pageTitle">{browser.i18n.getMessage("windowTitlePrefixExamplePage")}</span>
      </p>
    </div>
  );
};
