from django.conf import settings
from django.db import migrations
from django.utils import timezone


def mark_existing_accounts_verified(apps, schema_editor):
    """Accounts made before email verification existed count as verified.

    They signed up when no check was asked of them, and some already have
    orders; locking them out of checkout until they verify would be a
    surprise. Every account created from now on starts unverified.
    """
    User = apps.get_model(*settings.AUTH_USER_MODEL.split("."))
    AccountProfile = apps.get_model("products", "AccountProfile")
    now = timezone.now()
    AccountProfile.objects.bulk_create(
        [AccountProfile(user_id=pk, email_verified_at=now) for pk in User.objects.values_list("pk", flat=True)],
        ignore_conflicts=True,
    )


class Migration(migrations.Migration):
    dependencies = [
        ("products", "0009_account_profile"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.RunPython(mark_existing_accounts_verified, migrations.RunPython.noop),
    ]
