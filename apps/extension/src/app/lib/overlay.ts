/** True while a dialog, menu or select is open. Those handle Escape and the arrow keys themselves. */
export const overlayOpen = () => !!document.querySelector('[role=dialog], [role=menu], [data-slot=select-content][data-open]');
