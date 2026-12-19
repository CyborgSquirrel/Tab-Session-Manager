import React from "react";
import browser from "webextension-polyfill";

export default props => {
  const handlesaveAllWindows = () => {
    props.saveSession(props.name, "saveAllWindows");
  };
  const handlesaveOnlyCurrentWindow = () => {
    props.saveSession(props.name, "saveOnlyCurrentWindow");
  };
  const handleNewTrackingSession = () => {
    props.trackSession(props.newWindowName, true);
  };
  const handleTrackCurrentWindow = () => {
    props.trackSession(props.name, false);
  };
  const handleClickSection = e => {
    e.stopPropagation();
  };

  return (
    <ul>
      <li className="section" onClick={handleClickSection}>
        {browser.i18n.getMessage("saveSessionLabel")}
      </li>
      <li>
        <button onClick={handlesaveAllWindows}>
          {browser.i18n.getMessage("saveAllWindowsLabel")}
        </button>
      </li>
      <li>
        <button onClick={handlesaveOnlyCurrentWindow}>
          {browser.i18n.getMessage("saveOnlyCurrentWindowLabel")}
        </button>
      </li>
      <hr />
      <li className="section" onClick={handleClickSection}>
        {browser.i18n.getMessage("trackingSessionLabel")}
      </li>
      <li>
        <button onClick={handleNewTrackingSession}>
          {browser.i18n.getMessage("newTrackingSessionLabel")}
        </button>
      </li>
      <li>
        <button onClick={handleTrackCurrentWindow}>
          {browser.i18n.getMessage("trackCurrentWindowLabel")}
        </button>
      </li>
    </ul>
  );
};
