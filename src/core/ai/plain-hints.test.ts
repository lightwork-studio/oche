import { describe, expect, it } from "vitest";
import { createBoardGeometry } from "../board/geometry";
import { findCheckout } from "./checkout";

/**
 * Every checkout hint of the plain game, by the darts in hand: what is left, then the darts to throw. Players
 * learn these by heart and other games show most of them too, so a change to the solver for the sake of a twist
 * must leave them as they are.
 */
const PLAIN: Readonly<Record<number, string>> = {
  1: `
    2 D1, 4 D2, 6 D3, 8 D4, 10 D5, 12 D6, 14 D7, 16 D8, 18 D9, 20 D10, 22 D11, 24 D12, 26 D13, 28 D14,
    30 D15, 32 D16, 34 D17, 36 D18, 38 D19, 40 D20, 50 Bull`,
  2: `
    2 D1, 3 S1 D1, 4 D2, 5 S1 D2, 6 D3, 7 S3 D2, 8 D4, 9 S1 D4, 10 D5, 11 S3 D4, 12 D6, 13 S5 D4, 14 D7,
    15 S7 D4, 16 D8, 17 S1 D8, 18 D9, 19 S3 D8, 20 D10, 21 S5 D8, 22 D11, 23 S7 D8, 24 D12, 25 S9 D8,
    26 D13, 27 S11 D8, 28 D14, 29 S13 D8, 30 D15, 31 S15 D8, 32 D16, 33 S1 D16, 34 D17, 35 S3 D16,
    36 D18, 37 S5 D16, 38 D19, 39 S7 D16, 40 D20, 41 S1 D20, 42 S2 D20, 43 S3 D20, 44 S4 D20, 45 S5 D20,
    46 S6 D20, 47 S7 D20, 48 S8 D20, 49 S9 D20, 50 S10 D20, 51 S11 D20, 52 S12 D20, 53 S13 D20,
    54 S14 D20, 55 S15 D20, 56 S16 D20, 57 S17 D20, 58 S18 D20, 59 S19 D20, 60 S20 D20, 61 T15 D8,
    62 T10 D16, 63 T17 D6, 64 T16 D8, 65 25 D20, 66 T18 D6, 67 T17 D8, 68 T12 D16, 69 T19 D6, 70 T18 D8,
    71 T13 D16, 72 T20 D6, 73 T19 D8, 74 T14 D16, 75 T17 D12, 76 T20 D8, 77 T15 D16, 78 T18 D12,
    79 T13 D20, 80 T16 D16, 81 T19 D12, 82 T14 D20, 83 T17 D16, 84 T20 D12, 85 T15 D20, 86 T18 D16,
    87 T17 D18, 88 T16 D20, 89 T19 D16, 90 T18 D18, 91 T17 D20, 92 T20 D16, 93 T19 D18, 94 T18 D20,
    95 T19 D19, 96 T20 D18, 97 T19 D20, 98 T20 D19, 100 T20 D20, 101 T17 Bull, 104 T18 Bull,
    107 T19 Bull, 110 T20 Bull`,
  3: `
    2 D1, 3 S1 D1, 4 D2, 5 S1 D2, 6 D3, 7 S3 D2, 8 D4, 9 S1 D4, 10 D5, 11 S3 D4, 12 D6, 13 S5 D4, 14 D7,
    15 S7 D4, 16 D8, 17 S1 D8, 18 D9, 19 S3 D8, 20 D10, 21 S5 D8, 22 D11, 23 S7 D8, 24 D12, 25 S9 D8,
    26 D13, 27 S11 D8, 28 D14, 29 S13 D8, 30 D15, 31 S15 D8, 32 D16, 33 S1 D16, 34 D17, 35 S3 D16,
    36 D18, 37 S5 D16, 38 D19, 39 S7 D16, 40 D20, 41 S1 D20, 42 S2 D20, 43 S3 D20, 44 S4 D20, 45 S5 D20,
    46 S6 D20, 47 S7 D20, 48 S8 D20, 49 S9 D20, 50 S10 D20, 51 S11 D20, 52 S12 D20, 53 S13 D20,
    54 S14 D20, 55 S15 D20, 56 S16 D20, 57 S17 D20, 58 S18 D20, 59 S19 D20, 60 S20 D20, 61 T15 D8,
    62 T10 D16, 63 T17 D6, 64 T16 D8, 65 25 D20, 66 T18 D6, 67 T17 D8, 68 T12 D16, 69 T19 D6, 70 T18 D8,
    71 T13 D16, 72 T20 D6, 73 T19 D8, 74 T14 D16, 75 T17 D12, 76 T20 D8, 77 T15 D16, 78 T18 D12,
    79 T13 D20, 80 T16 D16, 81 T19 D12, 82 T14 D20, 83 T17 D16, 84 T20 D12, 85 T15 D20, 86 T18 D16,
    87 T17 D18, 88 T16 D20, 89 T19 D16, 90 T18 D18, 91 T17 D20, 92 T20 D16, 93 T19 D18, 94 T18 D20,
    95 T19 D19, 96 T20 D18, 97 T19 D20, 98 T20 D19, 99 T19 S2 D20, 100 T20 D20, 101 T20 S1 D20,
    102 T20 S2 D20, 103 T20 S3 D20, 104 T20 S4 D20, 105 T20 S5 D20, 106 T20 S6 D20, 107 T20 S7 D20,
    108 T20 S8 D20, 109 T20 S9 D20, 110 T20 S10 D20, 111 T20 S11 D20, 112 T20 S12 D20, 113 T20 S13 D20,
    114 T20 S14 D20, 115 T20 S15 D20, 116 T20 S16 D20, 117 T20 S17 D20, 118 T20 S18 D20,
    119 T20 S19 D20, 120 T20 S20 D20, 121 T20 T15 D8, 122 T19 25 D20, 123 T20 T17 D6, 124 T20 T16 D8,
    125 T20 25 D20, 126 T20 T18 D6, 127 T20 T17 D8, 128 T20 T12 D16, 129 T20 T19 D6, 130 T20 T18 D8,
    131 T20 T13 D16, 132 T20 T20 D6, 133 T20 T19 D8, 134 T20 T14 D16, 135 T20 T17 D12, 136 T20 T20 D8,
    137 T20 T15 D16, 138 T20 T18 D12, 139 T20 T13 D20, 140 T20 T16 D16, 141 T20 T19 D12,
    142 T20 T14 D20, 143 T20 T17 D16, 144 T20 T20 D12, 145 T20 T15 D20, 146 T20 T18 D16,
    147 T20 T17 D18, 148 T20 T16 D20, 149 T20 T19 D16, 150 T20 T18 D18, 151 T20 T17 D20,
    152 T20 T20 D16, 153 T20 T19 D18, 154 T20 T18 D20, 155 T20 T19 D19, 156 T20 T20 D18,
    157 T20 T19 D20, 158 T20 T20 D19, 160 T20 T20 D20, 161 T20 T17 Bull, 164 T20 T18 Bull,
    167 T20 T19 Bull, 170 T20 T20 Bull`,
};

const BOARD = createBoardGeometry();

describe("the checkout hints of the plain game", () => {
  it.each([1, 2, 3])("are what they have always been with %i darts in hand", (darts) => {
    const shown: string[] = [];
    for (let left = 1; left <= 200; left++) {
      const route = findCheckout(left, darts, BOARD);
      if (route !== null) shown.push([left, ...route.darts.map((d) => d.label)].join(" "));
    }
    expect(shown).toEqual((PLAIN[darts] ?? "").trim().split(/,\s+/));
  });
});
