import { expect, it } from "vitest";
import { stale } from "./clip";

const film = (s: string) => [...s].map((c, i) => ({ type: c === "K" ? "key" : "delta", timestamp: i }));
it("trims the film to start on a frame that stands on its own, never past the moment asked for", () => {
  expect(stale(film("K--K--K--"), 4)).toBe(3);
  expect(stale(film("K--K--K--"), 3)).toBe(3);
  expect(stale(film("K--K--K--"), 2)).toBe(0);
  expect(stale(film("K--K--K--"), 99)).toBe(6);
  expect(stale([], 5)).toBe(0);
});
