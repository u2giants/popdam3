import { describe, expect, it } from "vitest";
import { generatePairingCode } from "./pairing-code";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

describe("agent pairing code", () => {
  it("formats as four groups of four", () => {
    expect(generatePairingCode()).toMatch(/^[A-Z2-9]{4}(?:-[A-Z2-9]{4}){3}$/);
  });

  it("uses only the 32-character alphabet over 500 draws", () => {
    for (let i = 0; i < 500; i++) {
      const code = generatePairingCode().replaceAll("-", "");
      expect(code).toHaveLength(16);
      expect([...code].every((char) => ALPHABET.includes(char))).toBe(true);
    }
  });

  it("never emits 0, O, 1 or I", () => {
    for (let i = 0; i < 500; i++) {
      expect(generatePairingCode()).not.toMatch(/[0O1I]/);
    }
  });
});
