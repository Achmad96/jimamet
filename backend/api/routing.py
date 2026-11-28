"""
WebSocket URL routing for Django Channels.
"""

from django.urls import re_path
from api.consumers import ConsultationChatConsumer, DetectionStreamConsumer

UUID_RE = r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"

websocket_urlpatterns = [
    re_path(rf"ws/consultation/(?P<consultation_id>{UUID_RE})/$", ConsultationChatConsumer.as_asgi()),
    re_path(r"ws/detect-stream/?$", DetectionStreamConsumer.as_asgi()),
]
