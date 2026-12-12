"""Signed, expiring tokens for emailed links."""
from django.conf import settings
from django.contrib.auth.tokens import PasswordResetTokenGenerator

from .models import AccountProfile


class EmailVerificationTokenGenerator(PasswordResetTokenGenerator):
    """Like the password-reset generator, but its tokens only verify email.

    A different key_salt signs them, so a verification token is never
    accepted as a password-reset token (or the other way round). The hash
    covers the email address and the verified time, so the link stops working
    once it has been used or the address changes.
    """

    key_salt = "products.tokens.EmailVerificationTokenGenerator"

    def __init__(self):
        super().__init__()
        self.timeout = settings.EMAIL_VERIFICATION_TIMEOUT

    def _make_hash_value(self, user, timestamp):
        verified_at = AccountProfile.for_user(user).email_verified_at
        verified = "" if verified_at is None else verified_at.replace(microsecond=0, tzinfo=None)
        return f"{user.pk}{user.email}{verified}{timestamp}"


email_verification_token = EmailVerificationTokenGenerator()
