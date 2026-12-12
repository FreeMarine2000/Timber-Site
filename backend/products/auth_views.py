"""Accounts: sign-up, sign-in and sign-out with Django sessions.

Signing in sets an httpOnly session cookie, so JavaScript never sees a login
token. Unsafe requests carry a CSRF token that the frontend gets from
GET /auth/csrf/ and keeps in memory (the CSRF cookie is httpOnly too).

Views that work without a session (sign-up, sign-in) are still CSRF-checked
with csrf_protect, since DRF only checks requests it authenticated.
"""
from django.contrib.auth import authenticate, login, logout
from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .serializers import LoginSerializer, RegisterSerializer, UserSerializer


def session_response(request, user, status_code=status.HTTP_200_OK):
    """The signed-in user, plus the CSRF token (login rotates it)."""
    return Response(
        {"user": UserSerializer(user).data if user else None, "csrfToken": get_token(request)},
        status=status_code,
    )


class PublicAuthView(APIView):
    """No session needed, but CSRF-checked and rate limited."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'

    @method_decorator(csrf_protect)
    def dispatch(self, request, *args, **kwargs):
        return super().dispatch(request, *args, **kwargs)


@method_decorator(ensure_csrf_cookie, name='dispatch')
class CsrfView(APIView):
    """Hand the frontend a CSRF token (and set the matching httpOnly cookie)."""

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return Response({"csrfToken": get_token(request)})


class RegisterView(PublicAuthView):
    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        login(request, user, backend='django.contrib.auth.backends.ModelBackend')
        return session_response(request, user, status.HTTP_201_CREATED)


class LoginView(PublicAuthView):
    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = authenticate(
            request,
            username=serializer.validated_data['email'].strip().lower(),
            password=serializer.validated_data['password'],
        )
        if user is None:
            return Response(
                {"detail": "Email or password is incorrect."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        login(request, user)
        return session_response(request, user)


class LogoutView(APIView):
    # Anyone may sign out; a signed-in caller must send the CSRF token.
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        logout(request)
        return session_response(request, None)


@method_decorator(ensure_csrf_cookie, name='dispatch')
class MeView(APIView):
    """Who is signed in: {user: null} for guests, so page loads never error."""

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return session_response(request, request.user if request.user.is_authenticated else None)
