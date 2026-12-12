"""Signed, expiring tokens for emailed links."""
from django.conf import settings
from django.contrib.auth.tokens import PasswordResetTokenGenerator
from django.utils.crypto import constant_time_compare
from django.utils.http import base36_to_int

from .models import AccountProfile


class EmailVerificationTokenGenerator(PasswordResetTokenGenerator):
    """Like the password-reset generator, but its tokens only verify email.

    A different key_salt signs them, so a verification token is never
    accepted as a password-reset token (or the other way round). The hash
    covers the email address and the verified time, so the link stops working
    once it has been used or the address changes.
    """

    key_salt = "products.tokens.EmailVerificationTokenGenerator"

    def check_token(self, user, token):
        """Django's check, but expiring after EMAIL_VERIFICATION_TIMEOUT.

        The parent class compares against PASSWORD_RESET_TIMEOUT directly
        (Django 6.0), so the age check is done here and the rest copied.
        """
        if not (user and token):
            return False
        try:
            ts_b36, _ = token.split("-")
            ts = base36_to_int(ts_b36)
        except ValueError:
            return False
        for secret in [self.secret, *self.secret_fallbacks]:
            if constant_time_compare(self._make_token_with_timestamp(user, ts, secret), token):
                break
        else:
            return False
        return (self._num_seconds(self._now()) - ts) <= settings.EMAIL_VERIFICATION_TIMEOUT

    def _make_hash_value(self, user, timestamp):
        verified_at = AccountProfile.for_user(user).email_verified_at
        verified = "" if verified_at is None else verified_at.replace(microsecond=0, tzinfo=None)
        return f"{user.pk}{user.email}{verified}{timestamp}"


email_verification_token = EmailVerificationTokenGenerator()
