/** A phone or tablet: fingers are the main pointer, so the match shows touch controls. */
export const isTouch = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
