"""Rate limits for the account endpoints.

Per-client limits (ScopedRateThrottle, keyed on the client address, or the
account when signed in) slow down guessing from one place. The per-email
limits below also cap what many addresses together can do to one account:
password guesses against it, or reset emails sent to it.

Counts live in the cache (settings.CACHE_BACKEND); rates are in
REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"].
"""
import hashlib

from rest_framework.throttling import SimpleRateThrottle


class EmailRateThrottle(SimpleRateThrottle):
    """Count requests per email address in the request body."""

    def get_cache_key(self, request, view):
        email = request.data.get("email") if hasattr(request.data, "get") else None
        if not isinstance(email, str) or not email.strip():
            return None  # nothing to count; the serializer rejects the request
        ident = hashlib.sha256(email.strip().lower().encode()).hexdigest()
        return self.cache_format % {"scope": self.scope, "ident": ident}


class LoginEmailThrottle(EmailRateThrottle):
    scope = "login_email"


class PasswordResetEmailThrottle(EmailRateThrottle):
    scope = "password_reset_email"
