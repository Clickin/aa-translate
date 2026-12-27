export const isBrowserDeployTarget = (): boolean => {
  return import.meta.env?.MODE === "pages";
};
