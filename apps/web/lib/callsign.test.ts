// callsign (the name shown in a match) and botNames (the bots never share it).
import { describe, expect, it, vi } from "vitest";
import { callsign } from "./storage";

vi.mock("@/lib/storage", () => import("./storage"));
vi.mock("../client/render", () => ({ Renderer: class {} }));
const { botNames, NAMES } = await import("../client/game");

describe("callsign", () => {
  it("keeps a normal name", () => expect(callsign("Ada")).toBe("Ada"));
  it("falls back to Player for blank, whitespace, missing and invisible-only names", () => {
    for (const raw of ["", "   ", "\t\n", null, undefined, "​‍", "‮", "\u0000\u0007"]) expect(callsign(raw), JSON.stringify(raw)).toBe("Player");
  });
  it("strips invisible and control characters (zero-width, bidi overrides, NUL)", () => {
    expect(callsign("A​d‮a\u0000")).toBe("Ada");
  });
  it("collapses runs of spaces and trims", () => expect(callsign("  Big   \t Ada  ")).toBe("Big Ada"));
  it("caps at 16 characters, counting emoji and astral letters as one", () => {
    expect(callsign("abcdefghijklmnopqrstu")).toBe("abcdefghijklmnop");
    expect(callsign("😀".repeat(20))).toBe("😀".repeat(16));
    expect([...callsign("𝒜".repeat(17))]).toHaveLength(16);
  });
  it("doesn't end on a space after the cut", () => expect(callsign("abcdefghijklmno pq")).toBe("abcdefghijklmno"));
  it("keeps accents and non-Latin scripts", () => {
    expect(callsign("Zoë")).toBe("Zoë");
    expect(callsign("Zoé")).toBe("Zoé"); // combining mark (Mn) is not a control character
    expect(callsign("タンビル")).toBe("タンビル");
  });
  it("leaves markup as text (React escapes it)", () => expect(callsign("<b>x</b>")).toBe("<b>x</b>"));
});

describe("botNames", () => {
  it("is five distinct names", () => {
    const b = botNames("Ada");
    expect(b).toHaveLength(5);
    expect(new Set(b).size).toBe(5);
    expect(b).toEqual(NAMES.slice(0, 5));
  });
  it("never reuses your callsign, ignoring case and stray spaces", () => {
    for (const you of ["Rakib", "rook", "  ROOK ", "Mitu", "Shuvo"]) {
      const b = botNames(you);
      expect(b).toHaveLength(5);
      expect(b.map((n) => n.toLowerCase())).not.toContain(callsign(you).toLowerCase());
    }
  });
  it("keeps the order otherwise, so b1/b2 stay your teammates' names", () => {
    expect(botNames("Rakib")).toEqual(["Shuvo", "Tanvir", "Nila", "Mitu", "Jamal"]);
  });
});
