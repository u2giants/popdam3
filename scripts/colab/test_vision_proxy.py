"""Exercise the notebook proxy without starting Colab or its model server."""
import ast
import hmac
import json
import posixpath
import time
import unittest
import urllib.request
from pathlib import Path
from unittest.mock import MagicMock, patch


class VisionProxyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        notebook = json.loads(Path(__file__).with_name("popdam_vision_server.ipynb").read_text())
        source = next("".join(cell["source"]) for cell in notebook["cells"]
                      if "class PopdamProxyHandler" in "".join(cell["source"]))
        definitions = ast.parse(source[source.index("def authorized("):])
        definitions.body = [node for node in definitions.body
                            if getattr(node, "name", "") in {"authorized", "PopdamProxyHandler"}]
        scope = dict(globals(), BaseHTTPRequestHandler=object, API_KEY="test",
                     last_activity={}, VLLM_PORT=8000)
        exec(compile(definitions, "<notebook>", "exec"), scope)
        cls.handler = scope["PopdamProxyHandler"]

    def request(self, path, token=None):
        request = MagicMock(path=path, command="GET")
        request.headers = {"Authorization": token} if token else {}
        self.handler.do_GET(request)
        return request

    @patch("urllib.request.urlopen")
    def test_health_requires_authentication(self, upstream):
        self.request("/health")._send_json.assert_called_once_with(401, {"error": "unauthorized"})
        upstream.assert_not_called()
        self.request("/health", "Bearer test")
        self.assertEqual(upstream.call_args.args[0].full_url, "http://127.0.0.1:8000/health")

    @patch("urllib.request.urlopen")
    def test_only_normalized_api_paths_are_forwarded(self, upstream):
        self.request("/metrics", "Bearer test")._send_json.assert_called_once_with(404, {"error": "not found"})
        self.request("/v1/../metrics", "Bearer test")._send_json.assert_called_once_with(404, {"error": "not found"})
        upstream.assert_not_called()
        self.request("/v1//models?page=2", "Bearer test")
        self.assertEqual(upstream.call_args.args[0].full_url, "http://127.0.0.1:8000/v1/models?page=2")
