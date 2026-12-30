from django.urls import path
from . import views

urlpatterns = [
    path("api/search/", views.search, name="search"),
    path("api/artist-tracks/", views.artist_tracks, name="artist-tracks"),
    path("api/recommendations/", views.recommendations, name="recommendations"),
    path("api/preview/", views.preview, name="preview"),
]
