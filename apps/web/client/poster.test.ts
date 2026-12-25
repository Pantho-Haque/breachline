import { expect, it } from "vitest";
import { marksheet, rating } from "./poster";

const s = { kills: 9, deaths: 1, headshots: 4, accuracy: 44, score: 875 };
it("the marksheet: a golden 5, a scrape through, a fail; mercy never counts", () => {
  expect(marksheet(s)).toMatchObject({ gpa: 5, stamp: "গোল্ডেন" });
  expect(marksheet(s).rows.at(-1)).toMatchObject({ mark: 0, fail: true });
  expect(marksheet({ ...s, kills: 3, headshots: 1, accuracy: 12, score: 300 })).toMatchObject({ gpa: 2.5, stamp: "টেনেটুনে পাশ" });
  expect(marksheet({ kills: 0, deaths: 6, headshots: 0, accuracy: 0, score: 0 })).toMatchObject({ gpa: 0, stamp: "ফেল" });
});
it("the card's rating stays between 40 and 99", () => {
  expect([rating({ ...s, score: 0 }), rating(s), rating({ ...s, score: 9999 })]).toEqual([50, 94, 99]);
});
