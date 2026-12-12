"""Accounts: sign-up, sign-in and sign-out with Django sessions.

Signing in sets an httpOnly session cookie, so JavaScript never sees a login
token. Unsafe requests carry a CSRF token that the frontend gets from
GET /auth/csrf/ and keeps in memory (the CSRF cookie is httpOnly too).

Views that work without a session (sign-up, sign-in) are still CSRF-checked
with csrf_protect, since DRF only checks requests it authenticated.
"""
from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils import timezone
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .throttles import LoginEmailThrottle, PasswordResetEmailThrottle
from .tokens import email_verification_token

from .emails import send_account_email
from .models import AccountProfile
from .serializers import (
    EmailLinkSerializer,
    LoginSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    RegisterSerializer,
    UserSerializer,
)

User = get_user_model()


def encode_uid(user):
    return urlsafe_base64_encode(force_bytes(user.pk))


def user_from_uid(uid):
    try:
        return User.objects.get(pk=force_str(urlsafe_base64_decode(uid)), is_active=True)
    except (TypeError, ValueError, OverflowError, User.DoesNotExist):
        return None


def csrf_failure(request, reason=""):
    """CSRF rejections as JSON, like every other API error (see CSRF_FAILURE_VIEW).

    The frontend recognises "CSRF" in the detail, fetches a fresh token and
    retries once.
    """
    return JsonResponse({"detail": f"CSRF Failed: {reason}"}, status=403)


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
        AccountProfile.for_user(user)  # starts unverified
        send_verification_email(user)
        login(request, user, backend='django.contrib.auth.backends.ModelBackend')
        return session_response(request, user, status.HTTP_201_CREATED)


class LoginView(PublicAuthView):
    throttle_scope = 'login'
    throttle_classes = [ScopedRateThrottle, LoginEmailThrottle]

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


def send_verification_email(user):
    link = (
        f"{settings.FRONTEND_URL}/verify-email"
        f"?uid={encode_uid(user)}&token={email_verification_token.make_token(user)}"
    )
    return send_account_email(
        user, "confirm your email", "verify_email", link,
        valid_days=settings.EMAIL_VERIFICATION_TIMEOUT // 86400,
    )


RESET_SENT = "If an account uses that email, we have sent it a link to reset the password."
LINK_INVALID = "This link is invalid or has expired. Ask for a new one."


class PasswordResetRequestView(PublicAuthView):
    """Email a reset link. The answer is the same whether or not the account exists."""

    throttle_scope = 'password_reset'
    throttle_classes = [ScopedRateThrottle, PasswordResetEmailThrottle]

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data['email'].strip().lower()
        user = User.objects.filter(username__iexact=email, is_active=True).first()
        if user and user.has_usable_password():
            link = (
                f"{settings.FRONTEND_URL}/reset-password"
                f"?uid={encode_uid(user)}&token={default_token_generator.make_token(user)}"
            )
            send_account_email(
                user, "reset your password", "password_reset", link,
                valid_hours=settings.PASSWORD_RESET_TIMEOUT // 3600,
            )
        return Response({"detail": RESET_SENT})


class PasswordResetConfirmView(PublicAuthView):
    """Set a new password from an emailed link.

    Changing the password changes the hash the token was made from, so the
    link stops working, and every existing session of the account ends.
    """

    throttle_scope = 'password_reset_confirm'

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user = user_from_uid(data['uid'])
        if user is None or not default_token_generator.check_token(user, data['token']):
            return Response({"detail": LINK_INVALID}, status=status.HTTP_400_BAD_REQUEST)
        try:
            validate_password(data['password'], user=user)
        except DjangoValidationError as exc:
            return Response({"password": list(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
        user.set_password(data['password'])
        user.save(update_fields=['password'])
        return Response({"detail": "Your password has been changed. Sign in with the new one."})


class VerifyEmailView(PublicAuthView):
    """Confirm an address from the link emailed at sign-up.

    The page the link opens posts here, so a mail scanner that only fetches
    the link verifies nothing. Works whether or not the browser is signed in.
    """

    def post(self, request):
        serializer = EmailLinkSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = user_from_uid(serializer.validated_data['uid'])
        if user is None:
            return Response({"detail": LINK_INVALID}, status=status.HTTP_400_BAD_REQUEST)
        profile = AccountProfile.for_user(user)
        if profile.email_verified:
            return Response({"detail": "Your email address is already confirmed."})
        if not email_verification_token.check_token(user, serializer.validated_data['token']):
            return Response({"detail": LINK_INVALID}, status=status.HTTP_400_BAD_REQUEST)
        profile.email_verified_at = timezone.now()
        profile.save(update_fields=['email_verified_at'])
        return Response({"detail": "Thanks, your email address is confirmed."})


class ResendVerificationView(APIView):
    """Send the signed-in customer a fresh verification link."""

    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'verify_resend'

    def post(self, request):
        if AccountProfile.for_user(request.user).email_verified:
            return Response({"detail": "Your email address is already confirmed."})
        if not send_verification_email(request.user):
            return Response(
                {"detail": "We could not send the email just now. Please try again later."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response({"detail": f"We sent a new link to {request.user.email}."})
