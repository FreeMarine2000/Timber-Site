from django.core.management.base import BaseCommand, CommandError

from products.fx import refresh_usd_to_inr_rate


class Command(BaseCommand):
    help = "Fetch today's USD -> INR rate and store it. Run after migrate, then on a schedule (e.g. daily)."

    def handle(self, *args, **options):
        try:
            row = refresh_usd_to_inr_rate()
        except Exception as exc:  # network errors, bad JSON, implausible values
            raise CommandError(f"Could not refresh the USD/INR rate; the stored rate is unchanged. {exc}") from exc
        self.stdout.write(self.style.SUCCESS(f"USD/INR rate is now {row.rate} (fetched {row.fetched_at:%Y-%m-%d %H:%M} UTC)."))
