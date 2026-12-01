"""DRF rate throttles for sensitive, expensive, and public endpoints."""

import hashlib
import hmac

from django.conf import settings
from rest_framework.settings import api_settings
from rest_framework.throttling import AnonRateThrottle, SimpleRateThrottle, UserRateThrottle


class TrustedAnonRateThrottle(AnonRateThrottle):
    """
    Resolve client IP without letting direct callers spoof X-Forwarded-For.
    Trusts X-Forwarded-For only from a verified internal proxy secret, explicit NUM_PROXIES,
    or loopback in DEBUG mode (local Next.js dev server).
    """

    def get_ident(self, request):
        remote_addr = request.META.get("REMOTE_ADDR")
        xff = request.headers.get("X-Forwarded-For", "").strip()
        proxy_secret = getattr(settings, "TRUSTED_PROXY_SECRET", "")

        if proxy_secret:
            req_secret = request.headers.get("X-Proxy-Secret", "")
            if xff and req_secret and hmac.compare_digest(req_secret, proxy_secret):
                return xff.split(",")[-1].strip() or remote_addr
            if api_settings.NUM_PROXIES:
                return super().get_ident(request)
            return remote_addr

        if api_settings.NUM_PROXIES:
            return super().get_ident(request)

        if settings.DEBUG and xff and remote_addr in ("127.0.0.1", "::1"):
            return xff.split(",")[-1].strip() or remote_addr

        return remote_addr


class LoginRateThrottle(TrustedAnonRateThrottle):
    scope = "auth_login"


class LoginAccountRateThrottle(SimpleRateThrottle):
    """Cap login attempts per target username even across rotating IPs."""

    scope = "auth_login_account"

    def get_cache_key(self, request, view):
        raw = request.data.get("username") if hasattr(request, "data") else ""
        ident = str(raw or "").strip().lower()
        if not ident:
            return None
        digest = hashlib.sha256(ident.encode("utf-8")).hexdigest()[:16]
        return self.cache_format % {"scope": self.scope, "ident": digest}


class RegisterRateThrottle(TrustedAnonRateThrottle):
    scope = "auth_register"


class CoachChatRateThrottle(UserRateThrottle):
    scope = "coach_chat"


class ConsultationCreateRateThrottle(UserRateThrottle):
    scope = "consultation_create"


class ConsultationChatRateThrottle(UserRateThrottle):
    scope = "consultation_chat"


class FoodCreateRateThrottle(UserRateThrottle):
    scope = "food_create"


class FoodRequestCreateRateThrottle(UserRateThrottle):
    scope = "food_request_create"


class DetectFoodRateThrottle(UserRateThrottle):
    scope = "detect_food"


class DetectFrameRateThrottle(UserRateThrottle):
    scope = "detect_frame"


class DetectVideoRateThrottle(UserRateThrottle):
    scope = "detect_video"
