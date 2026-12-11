import { describe, expect, it } from "vitest";
import { moveEdge, percentOf, ticks, timeAt, viewAround } from "./timeline-geometry";

describe("viewAround", () => {
  it("shows the whole lecture with no focused section", () => {
    expect(viewAround(null, 3600)).toEqual({ start: 0, end: 3600 });
  });

  it("pads the focused section and stays inside the recording", () => {
    expect(viewAround({ start: 1000, end: 1200 }, 3600)).toEqual({ start: 930, end: 1270 });
    expect(viewAround({ start: 5, end: 15 }, 30)).toEqual({ start: 0, end: 30 });
  });
});

describe("percentOf and timeAt", () => {
  const view = { start: 100, end: 300 };
  it("map seconds to lane position and back", () => {
    expect(percentOf(150, view)).toBe(25);
    expect(timeAt(0.25, view)).toBe(150);
  });
  it("clamp a pointer outside the lane to its ends", () => {
    expect(timeAt(-0.5, view)).toBe(100);
    expect(timeAt(1.5, view)).toBe(300);
  });
});

describe("moveEdge", () => {
  const time = { start: 60, end: 120 };
  it("moves the dragged edge to the hundredth of a second", () => {
    expect(moveEdge(time, "start", 45.678, 600)).toEqual({ start: 45.68, end: 120 });
    expect(moveEdge(time, "end", 130.001, 600)).toEqual({ start: 60, end: 130 });
  });
  it("never crosses the other edge or leaves the recording", () => {
    expect(moveEdge(time, "start", 200, 600)).toEqual({ start: 119, end: 120 });
    expect(moveEdge(time, "end", 10, 600)).toEqual({ start: 60, end: 61 });
    expect(moveEdge(time, "start", -5, 600)).toEqual({ start: 0, end: 120 });
    expect(moveEdge(time, "end", 900, 600)).toEqual({ start: 60, end: 600 });
  });
});

it("ticks span the view evenly", () => {
  expect(ticks({ start: 0, end: 100 }, 5)).toEqual([0, 25, 50, 75, 100]);
});
