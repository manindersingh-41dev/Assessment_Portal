import React, { useEffect } from 'react';
import { Outlet } from 'react-router-dom';

const StudentPortalProtection = () => {
  useEffect(() => {
    const preventContextMenu = (event) => event.preventDefault();
    const blockDeveloperToolsShortcuts = (event) => {
      const key = event.key.toLowerCase();
      const modifier = event.ctrlKey || event.metaKey;
      const inspectShortcut = modifier && event.shiftKey && ['i', 'j', 'c', 'k', 'm', 'p'].includes(key);
      const macInspectShortcut = event.metaKey && event.altKey && ['i', 'j', 'c'].includes(key);
      // View source: Ctrl/Cmd+U, and Cmd+Option+U in Chrome on macOS. It is
      // blocked everywhere and counts as a warning during an assessment attempt.
      const viewSourceShortcut = (modifier && key === 'u');
      // Print and save page are blocked silently.
      const printOrSaveShortcut = modifier && !event.shiftKey && !event.altKey && ['p', 's'].includes(key);
      const blocked = key === 'f12'
        || viewSourceShortcut
        || printOrSaveShortcut
        || inspectShortcut
        || macInspectShortcut;

      if (blocked) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      if (viewSourceShortcut && !event.repeat) {
        window.dispatchEvent(new CustomEvent('portal:view-source-attempt'));
      }
    };

    document.addEventListener('contextmenu', preventContextMenu, true);
    document.addEventListener('keydown', blockDeveloperToolsShortcuts, true);
    return () => {
      document.removeEventListener('contextmenu', preventContextMenu, true);
      document.removeEventListener('keydown', blockDeveloperToolsShortcuts, true);
    };
  }, []);

  return <Outlet />;
};

export default StudentPortalProtection;
