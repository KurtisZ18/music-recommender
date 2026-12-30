from functools import wraps
from uuid import UUID
from django.http import JsonResponse
from django.views.decorators.http import require_GET
from .utils import PreviewClient, ProviderError
from .discovery import DiscoveryClient


def api_view(view):
    @wraps(view)
    @require_GET
    def wrapped(request):
        try:
            return JsonResponse(view(request))
        except ProviderError as exc:
            return JsonResponse({"error": str(exc)}, status=exc.status)
        except ValueError as exc:
            return JsonResponse({"error": str(exc)}, status=400)

    return wrapped


def parameter(request, name):
    value = request.GET.get(name, "").strip()
    if not value or len(value) > 250:
        raise ValueError(f"{name} must contain between 1 and 250 characters.")
    return value


def identifier(request, name):
    try:
        return str(UUID(parameter(request, name)))
    except ValueError:
        raise ValueError(f"{name} must be a valid UUID.") from None


@api_view
def search(request):
    query = parameter(request, "q")
    kind = request.GET.get("type", "tracks")
    if kind == "artists":
        return {"artists": DiscoveryClient().search_artists(query)}
    if kind != "tracks":
        raise ValueError("type must be tracks or artists.")
    return {"tracks": DiscoveryClient().search_tracks(query)}


@api_view
def recommendations(request):
    track_id = identifier(request, "track_id")
    mode = request.GET.get("mode", "familiar")
    if mode not in ("familiar", "explore"):
        raise ValueError("mode must be familiar or explore.")
    return DiscoveryClient().recommendations(track_id, mode)


@api_view
def preview(request):
    return PreviewClient().find(
        parameter(request, "artist"), parameter(request, "track")
    )


@api_view
def artist_tracks(request):
    artist_id = identifier(request, "artist_id")
    try:
        page = int(request.GET.get("page", "0"))
        if not 0 <= page <= 1000:
            raise ValueError()
    except ValueError:
        raise ValueError("page must be an integer between 0 and 1000.") from None
    return DiscoveryClient().artist_tracks(artist_id, page)
