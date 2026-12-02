"""
api/controllers/__init__.py
Re-exports semua controller views sehingga api/urls.py bisa pakai `from api import controllers`.
"""
from api.controllers.auth_controller import (
    health_check,
    readiness_check,
    register_user,
    login_user,
    logout_user,
    get_current_user,
    get_ws_token,
)
from api.controllers.profile_controller import (
    get_profile,
    update_profile,
)
from api.controllers.analysis_controller import (
    list_food_records,
    create_food_record,
    update_food_record,
    delete_food_record,
    dashboard_summary,
)
from api.controllers.consultation_controller import (
    create_consultation,
    list_consultations,
    update_consultation,
    delete_consultation,
    get_patient_details,
)
from api.controllers.coach_chat_controller import (
    list_chat,
    send_chat,
    mark_chat_status,
    edit_chat,
    delete_chat,
)
from api.controllers.prediction_controller import (
    coachbot_chat,
    list_sessions,
    create_session,
    get_session,
    delete_session,
)
from api.controllers.detection_controller import (
    detect_food_api,
    detect_frame_api,
    detect_video_api,
)
from api.controllers.rag_controller import (
    rag_status_api,
    rag_search_api,
    rag_sync_api,
)
from api.controllers.food_catalog_controller import (
    search_food_catalog,
    food_requests_list_create,
    food_request_detail,
)

__all__ = [
    'health_check', 'readiness_check',
    'register_user', 'login_user', 'logout_user', 'get_current_user', 'get_ws_token',
    'get_profile', 'update_profile',
    'list_food_records', 'create_food_record', 'update_food_record', 'delete_food_record',
    'dashboard_summary',
    'create_consultation', 'list_consultations', 'update_consultation', 'delete_consultation', 'get_patient_details',
    'list_chat', 'send_chat', 'mark_chat_status', 'edit_chat', 'delete_chat',
    'coachbot_chat', 'list_sessions', 'create_session', 'get_session', 'delete_session',
    'detect_food_api', 'detect_frame_api', 'detect_video_api',
    'rag_status_api', 'rag_search_api', 'rag_sync_api',
    'search_food_catalog', 'food_requests_list_create', 'food_request_detail',
]
