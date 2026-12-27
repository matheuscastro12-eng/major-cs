/** O título do que está na tela: recebe o foco de quem chega e dá nome ao diálogo. */
export function titleOf(pane: Element | null): HTMLElement | null {
  const title = pane?.querySelector<HTMLElement>("[data-fm-focus]") ?? pane?.querySelector<HTMLElement>("h1, h2") ?? null;
  if (title && !title.hasAttribute("tabindex")) title.tabIndex = -1;
  return title;
}
