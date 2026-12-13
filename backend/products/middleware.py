"""Middleware for the API."""

from django.http import HttpResponse


class HealthCheckMiddleware:
    """Answer ``GET /healthz`` with 200 "ok", before anything else runs.

    Render probes this every few seconds. It sits first in MIDDLEWARE, so the
    host check and the HTTPS redirect never see the probe, whatever Host and
    scheme it uses. It never touches the database: a query on every probe
    would keep Neon's compute awake all month.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path == "/healthz":
            return HttpResponse("ok", content_type="text/plain")
        return self.get_response(request)


class NoStoreApiMiddleware:
    """Mark API responses ``Cache-Control: no-store`` unless a view set its own.

    The API is reached through the frontend's CDN (Vercel), which caches
    proxied responses when their headers allow it. Answers such as
    /api/auth/me/ or /api/auth/csrf/ belong to one visitor and must never be
    served to another.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path.startswith("/api/") and not response.has_header("Cache-Control"):
            response["Cache-Control"] = "no-store"
        return response
