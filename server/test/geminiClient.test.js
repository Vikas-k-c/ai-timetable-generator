import test from "node:test";
import assert from "node:assert/strict";
import { parseGeminiJson, requestGemini } from "../src/services/geminiClient.js";

test("Gemini missing key is an explicit optional-service response", async () => {
  await assert.rejects(requestGemini("test", { apiKey: "", fetchImpl: async () => { throw new Error("must not call"); } }), (error) => error.status === 503 && error.code === "AI_UNAVAILABLE");
});
test("Gemini API failures and invalid JSON are reported safely", async () => {
  await assert.rejects(requestGemini("test", { apiKey: "secret", fetchImpl: async () => ({ ok: false, status: 500 }) }), (error) => error.status === 502 && !error.message.includes("secret"));
  await assert.rejects(requestGemini("test", { apiKey: "secret", fetchImpl: async () => { throw new Error("network"); } }), (error) => error.code === "AI_REQUEST_FAILED");
  assert.throws(() => parseGeminiJson("not json"), (error) => error.code === "AI_INVALID_RESPONSE");
});
test("Gemini provider errors identify quota, key access, and model configuration safely", async () => {
  const response = (status, message) => ({ ok: false, status, json: async () => ({ error: { message } }) });
  await assert.rejects(requestGemini("test", { apiKey: "secret", fetchImpl: async () => response(429, "quota exceeded") }), (error) => error.status === 429 && /quota/i.test(error.message));
  await assert.rejects(requestGemini("test", { apiKey: "secret", fetchImpl: async () => response(403, "key restricted") }), (error) => error.status === 502 && /API key/i.test(error.message) && !error.message.includes("secret"));
  await assert.rejects(requestGemini("test", { apiKey: "secret", fetchImpl: async () => response(404, "model not found") }), (error) => error.status === 502 && /model/i.test(error.message));
});
test("Gemini content text is extracted without exposing credentials", async () => {
  const answer = await requestGemini("test", { apiKey: "secret", fetchImpl: async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "hello" }] } }] }) }) });
  assert.equal(answer, "hello");
});
