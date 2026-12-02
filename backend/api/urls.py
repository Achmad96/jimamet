"""
Jimamet API URL Configuration.
"""

from django.urls import path
from api import controllers as views

urlpatterns = [
    # Health & Readiness
    path('health/', views.health_check, name='health_check'),
    path('ready/', views.readiness_check, name='readiness_check'),

    # Auth
    path('auth/register/', views.register_user, name='register'),
    path('auth/login/', views.login_user, name='login'),
    path('auth/logout/', views.logout_user, name='logout'),
    path('auth/me/', views.get_current_user, name='current_user'),
    path('auth/ws-token/', views.get_ws_token, name='ws_token'),

    # User Profile
    path('profile/', views.get_profile, name='get_profile'),
    path('profile/update/', views.update_profile, name='update_profile'),

    # Food Records & Validated Food Catalog
    path('food/', views.list_food_records, name='list_food_records'),
    path('food/create/', views.create_food_record, name='create_food_record'),
    path('food/<uuid:record_id>/update/', views.update_food_record, name='update_food_record'),
    path('food/<uuid:record_id>/delete/', views.delete_food_record, name='delete_food_record'),
    path('food/catalog/search/', views.search_food_catalog, name='search_food_catalog'),
    path('food/requests/', views.food_requests_list_create, name='food_requests_list_create'),
    path('food/requests/<uuid:item_id>/', views.food_request_detail, name='food_request_detail'),

    # Dashboard
    path('dashboard/summary/', views.dashboard_summary, name='dashboard_summary'),

    # Consultations (CoachBot → Nutritionist referral)
    path('consultations/', views.list_consultations, name='list_consultations'),
    path('consultations/create/', views.create_consultation, name='create_consultation'),
    path('consultations/<uuid:consultation_id>/update/', views.update_consultation, name='update_consultation'),
    path('consultations/<uuid:consultation_id>/delete/', views.delete_consultation, name='delete_consultation'),
    path('consultations/<uuid:consultation_id>/patient/', views.get_patient_details, name='get_patient_details'),

    # Consultation Chat (User ↔ Nutritionist)
    path('consultations/<uuid:consultation_id>/chat/', views.list_chat, name='list_chat'),
    path('consultations/<uuid:consultation_id>/chat/send/', views.send_chat, name='send_chat'),
    path('consultations/<uuid:consultation_id>/chat/status/', views.mark_chat_status, name='mark_chat_status'),
    path('chat/<uuid:chat_id>/edit/', views.edit_chat, name='edit_chat'),
    path('chat/<uuid:chat_id>/delete/', views.delete_chat, name='delete_chat'),

    # NutriCoach AI Chat (Session-based)
    path('coach/sessions/', views.list_sessions, name='list_sessions'),
    path('coach/sessions/create/', views.create_session, name='create_session'),
    path('coach/sessions/<uuid:session_id>/', views.get_session, name='get_session'),
    path('coach/sessions/<uuid:session_id>/delete/', views.delete_session, name='delete_session'),
    path('coach/sessions/<uuid:session_id>/chat/', views.coachbot_chat, name='coachbot_chat'),

    # ML YOLO Detection (Image, Real-time Frame, Video)
    path('detect-food/', views.detect_food_api, name='detect_food_api'),
    path('detect-frame/', views.detect_frame_api, name='detect_frame_api'),
    path('detect-video/', views.detect_video_api, name='detect_video_api'),

    # Hybrid RAG (Status, Search, Vector Sync)
    path('rag/status/', views.rag_status_api, name='rag_status_api'),
    path('rag/search/', views.rag_search_api, name='rag_search_api'),
    path('rag/sync/', views.rag_sync_api, name='rag_sync_api'),
]
