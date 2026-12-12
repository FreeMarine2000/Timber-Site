from decimal import Decimal

from django.db import migrations

# The values the shop has charged so far, moved here from products/pricing.py.
# Change them in Django admin (Pricing settings, Shipping rules), not here:
# the currency and the real tax rate are still to be decided.
TAX_RATE = Decimal("0.0700")
EXCHANGE_RATE_MAX_AGE_HOURS = 168  # one week, the old refresh interval
FLAT_SHIPPING_USD = Decimal("18.00")


def seed(apps, schema_editor):
    PricingSettings = apps.get_model("products", "PricingSettings")
    ShippingRule = apps.get_model("products", "ShippingRule")
    PricingSettings.objects.get_or_create(
        pk=1,
        defaults={
            "tax_rate": TAX_RATE,
            "exchange_rate_max_age_hours": EXCHANGE_RATE_MAX_AGE_HOURS,
        },
    )
    if not ShippingRule.objects.exists():
        ShippingRule.objects.create(name="Flat rate", amount_usd=FLAT_SHIPPING_USD, sort_order=0)


def unseed(apps, schema_editor):
    apps.get_model("products", "PricingSettings").objects.filter(pk=1).delete()
    apps.get_model("products", "ShippingRule").objects.filter(name="Flat rate").delete()


class Migration(migrations.Migration):
    dependencies = [("products", "0007_pricing_settings_shipping_rules")]
    operations = [migrations.RunPython(seed, unseed)]
