// Keep the native dialog's focus trap, Escape handling and focus restoration.
export function confirmChange({ title, message, accept, destructive = false }) {
  const dialog = document.getElementById("confirm-dialog");
  if (dialog.open) return Promise.resolve(false);
  document.getElementById("confirm-title").textContent = title;
  document.getElementById("confirm-body").textContent = message;
  const button = document.getElementById("confirm-accept");
  button.textContent = accept;
  button.classList.toggle("destructive", destructive);
  dialog.returnValue = "";
  return new Promise(resolve => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "accept"), { once: true });
    dialog.showModal();
  });
}
