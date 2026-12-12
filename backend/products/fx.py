"""Exchange rates: stored in the database, refreshed only by a management command.

Requests never touch the network. They read the stored USD -> INR rate and
report how old it is; a rate older than PricingSettings.exchange_rate_max_age_hours
is still used but flagged as stale, so the shop and the customer can see it.
There is no built-in fallback number: without a stored rate, INR prices are
simply unavailable.
"""
import json
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from urllib import request as urlrequest

from django.utils import timezone

from .models import ExchangeRateCache, OrderSnapshot, PricingSettings

USD = OrderSnapshot.Currency.USD
INR = OrderSnapshot.Currency.INR
USD_INR = "USD_INR"
FX_URL = "https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR"
SIXPLACES = Decimal("0.000001")


class RateUnavailable(Exception):
    """No exchange rate is stored for the requested currency."""


@dataclass(frozen=True)
class RateInfo:
    """USD -> `currency` rate, with when it was fetched and whether it is stale."""

    currency: str
    rate: Decimal
    fetched_at: datetime | None
    stale: bool

    def as_json(self):
        return {
            "rate": str(self.rate),
            "rate_fetched_at": self.fetched_at.isoformat() if self.fetched_at else None,
            "rate_stale": self.stale,
        }


def fetch_live_usd_to_inr_rate():
    """Ask the public rates service for today's USD -> INR rate."""
    req = urlrequest.Request(FX_URL, headers={"User-Agent": "timber-backend/1.0"})
    with urlrequest.urlopen(req, timeout=10) as response:
        payload = json.loads(response.read().decode("utf-8"))
    rate = payload.get("rates", {}).get("INR")
    if rate is None:
        raise ValueError("INR rate missing in FX response.")
    rate = Decimal(str(rate)).quantize(SIXPLACES, rounding=ROUND_HALF_UP)
    if rate <= 0:
        raise ValueError(f"Implausible USD/INR rate {rate}.")
    return rate


def refresh_usd_to_inr_rate():
    """Fetch and store the live rate. Raises on any failure, leaving the stored rate as it was."""
    rate = fetch_live_usd_to_inr_rate()
    row, _ = ExchangeRateCache.objects.update_or_create(pair=USD_INR, defaults={"rate": rate})
    return row


def rate_info(currency):
    """The rate to price in `currency`. Raises RateUnavailable when none is stored."""
    if currency == USD:
        return RateInfo(USD, Decimal("1"), None, False)
    if currency != INR:
        raise RateUnavailable(f"Prices in {currency} are not supported.")
    row = ExchangeRateCache.objects.filter(pair=USD_INR).first()
    if row is None:
        raise RateUnavailable("Prices in INR are not available yet: no exchange rate is stored.")
    max_age = timedelta(hours=PricingSettings.load().exchange_rate_max_age_hours)
    stale = timezone.now() - row.fetched_at > max_age
    return RateInfo(INR, Decimal(row.rate), row.fetched_at, stale)
