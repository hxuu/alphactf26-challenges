import { expect, test } from "@playwright/test";
import { deriveWsUrl } from "../../src/net/api";

test.describe("WebSocket URL derivation (mapped ports and TLS)", () => {
  test("https with an explicit mapped port upgrades to wss and preserves the port", () => {
    expect(deriveWsUrl({ protocol: "https:", host: "games.example.test:8443" }, "/ws", { client_id: "tab-uuid" })).toBe(
      "wss://games.example.test:8443/ws?client_id=tab-uuid",
    );
  });

  test("http stays ws and preserves an explicit port", () => {
    expect(deriveWsUrl({ protocol: "http:", host: "games.example.test:8081" }, "/ws", { client_id: "abc" })).toBe(
      "ws://games.example.test:8081/ws?client_id=abc",
    );
  });

  test("no host is hard-coded: the page host is always used", () => {
    const url = deriveWsUrl({ protocol: "https:", host: "a.example" }, "/ws", { client_id: "id" });
    expect(url.startsWith("wss://a.example/ws?")).toBe(true);
  });

  test("query values are URL-encoded and additional query parameters survive", () => {
    const url = deriveWsUrl({ protocol: "https:", host: "example.org" }, "/ws", {
      client_id: "id with spaces&symbols",
      extra: "1",
    });
    expect(url).toBe("wss://example.org/ws?client_id=id+with+spaces%26symbols&extra=1");
  });
});
