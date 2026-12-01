"""
ASGI config for Jimamet project.
Supports HTTP + WebSocket (Django Channels).
"""

import os
import re
from urllib.parse import urlparse

from django.conf import settings
from django.core.asgi import get_asgi_application
from channels.routing import ProtocolTypeRouter, URLRouter
from channels.security.websocket import OriginValidator, WebsocketDenier

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

django_asgi_app = get_asgi_application()

from api.routing import websocket_urlpatterns


class WebSocketOriginValidator:
    """
    Validate browser Origin headers against CORS_ALLOWED_ORIGINS + ALLOWED_HOSTS
    while allowing native mobile clients that omit Origin (every WS consumer
    enforces signed single-use ?ws_token= tickets instead of cookies).
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        raw_origin = None
        for name, value in scope.get("headers", []):
            if name == b"origin":
                raw_origin = value.decode("latin1").strip()
                break

        if raw_origin is None:
            return await self.app(scope, receive, send)

        if not raw_origin:
            return await WebsocketDenier()(scope, receive, send)

        allowed = list(getattr(settings, "CORS_ALLOWED_ORIGINS", [])) + list(getattr(settings, "ALLOWED_HOSTS", []))
        validator = OriginValidator(self.app, allowed)
        try:
            parsed = urlparse(raw_origin)
            if validator.valid_origin(parsed):
                return await self.app(scope, receive, send)
        except ValueError:
            return await WebsocketDenier()(scope, receive, send)

        if settings.DEBUG:
            for pattern in getattr(settings, "CORS_ALLOWED_ORIGIN_REGEXES", []):
                if re.match(pattern, raw_origin):
                    return await self.app(scope, receive, send)

        return await WebsocketDenier()(scope, receive, send)


application = ProtocolTypeRouter({
    "http": django_asgi_app,
    "websocket": WebSocketOriginValidator(
        URLRouter(websocket_urlpatterns)
    ),
})
