"""DRF rate throttles for sensitive, expensive, and public endpoints."""

from rest_framework.throttling import AnonRateThrottle, UserRateThrottle


class LoginRateThrottle(AnonRateThrottle):
    scope = "auth_login"


class RegisterRateThrottle(AnonRateThrottle):
    scope = "auth_register"


class CoachChatRateThrottle(UserRateThrottle):
    scope = "coach_chat"


class ConsultationCreateRateThrottle(UserRateThrottle):
    scope = "consultation_create"


class ConsultationChatRateThrottle(UserRateThrottle):
    scope = "consultation_chat"


class DetectFoodRateThrottle(UserRateThrottle):
    scope = "detect_food"


class DetectFrameRateThrottle(UserRateThrottle):
    scope = "detect_frame"


class DetectVideoRateThrottle(UserRateThrottle):
    scope = "detect_video"
