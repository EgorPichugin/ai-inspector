"""Verify actual Pydantic AI / Meta chat wire format without network access."""
import json
import unittest
from types import SimpleNamespace

import httpx

from ai_inspector.agent import TOOLS
from ai_inspector.chat_router import CHAT_INSTRUCTIONS, EmberChatRouter
from ai_inspector.errors import APIError


class EmberProviderTests(unittest.TestCase):
    def chat(self, handler, *, on_text=None):
        settings = SimpleNamespace(meta_api_key="offline", meta_base_url="https://offline.invalid/v1", meta_timeout_s=5)
        router = EmberChatRouter(settings, transport=httpx.MockTransport(handler))
        return router.complete([{"role": "developer", "content": CHAT_INSTRUCTIONS},
                                {"role": "user", "content": "user input"}],
                               [t for t in TOOLS if t["function"]["name"] == "ifc_view"], "muse-ember-1.0", on_text=on_text)

    def completion(self, request, message, reason):
        body = json.loads(request.content)
        self.assertNotIn("response_format", body)
        self.assertEqual([t["function"]["name"] for t in body["tools"]], ["ifc_view"])
        self.assertEqual(body.get("tool_choice", "auto"), "auto")
        self.assertEqual(body["model"], "muse-ember-1.0")
        self.assertEqual(body["messages"][0]["content"], CHAT_INSTRUCTIONS)
        return httpx.Response(200, json={"id": "test", "object": "chat.completion", "created": 1,
            "model": body["model"], "choices": [{"index": 0, "finish_reason": reason, "message": message}]})

    def test_text(self):
        message = {"role": "assistant", "content": "Yes, I'm here."}
        self.assertEqual(self.chat(lambda r: self.completion(r, message, "stop")), message)

    def test_stream_only_publishes_answer_text(self):
        def handler(request):
            self.assertTrue(json.loads(request.content)["stream"])
            frames = []
            for delta, finish in [({"role": "assistant", "reasoning_content": "private"}, None),
                                  ({"content": "Привет"}, None), ({"content": "!"}, None), ({}, "stop")]:
                chunk = {"id": "test", "object": "chat.completion.chunk", "created": 1, "model": "muse-ember-1.0",
                         "choices": [{"index": 0, "finish_reason": finish, "delta": delta}]}
                frames.append("data: " + json.dumps(chunk) + "\n\n")
            return httpx.Response(200, headers={"content-type": "text/event-stream"},
                                  content="".join(frames) + "data: [DONE]\n\n")

        parts = []
        reply = self.chat(handler, on_text=parts.append)
        self.assertEqual(parts, ["Привет", "!"])
        self.assertEqual(reply["content"], "".join(parts))

    def test_real_tool_call(self):
        call = {"id": "call1", "type": "function", "function": {"name": "ifc_view",
                "arguments": json.dumps({"mode": "room_3d", "room_id": "B01"})}}
        message = {"role": "assistant", "tool_calls": [call]}
        self.assertEqual(self.chat(lambda r: self.completion(r, message, "tool_calls")), message)

    def test_unoffered_tool_cannot_execute(self):
        message = {"role": "assistant", "tool_calls": [{"id": "1", "type": "function",
                   "function": {"name": "session_create", "arguments": "{}"}}]}
        with self.assertRaises(APIError) as exc:
            self.chat(lambda r: self.completion(r, message, "tool_calls"))
        self.assertEqual(exc.exception.body["code"], "unknown_model_tool")

    def test_retryable_error_has_no_sdk_retry_or_private_body(self):
        requests = []
        def handler(request):
            requests.append(request)
            return httpx.Response(429, json={"error": {"message": "private detail"}})
        with self.assertRaises(APIError) as exc:
            self.chat(handler)
        self.assertEqual(len(requests), 1)
        self.assertTrue(exc.exception.body["retryable"])
        self.assertNotIn("private detail", repr(exc.exception.body))
