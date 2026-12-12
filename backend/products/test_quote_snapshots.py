"""Snapshot tests: pin the exact prices of a few known carts.

Each case posts a cart to /api/orders/quote/ and compares every amount with a
JSON file in products/snapshots/. A refactor of the pricing code must leave
these numbers unchanged; a deliberate price change regenerates them with

    UPDATE_SNAPSHOTS=1 venv/bin/python manage.py test products.test_quote_snapshots

and the diff of the JSON files shows exactly which prices moved.

The cases build their own catalogue (species, products, shipping, tax and the
exchange rate) so edits made in Django admin never affect them.
"""
import json
import os
from decimal import Decimal
from pathlib import Path

from django.core.cache import cache
from rest_framework.test import APITestCase

from .models import Category, ExchangeRateCache, PricingSettings, Product, ShippingRule, WoodSpecies

SNAPSHOT_DIR = Path(__file__).resolve().parent / "snapshots"
UPDATE = os.environ.get("UPDATE_SNAPSHOTS") == "1"


def amount(value):
    """An amount as a decimal string, whether the API sends "1.00" or {"amount": "1.00", ...}."""
    if isinstance(value, dict):
        value = value["amount"]
    return str(Decimal(str(value)))


def currency_of(value, fallback):
    return value.get("currency", fallback) if isinstance(value, dict) else fallback


def summarize(quote):
    """The parts of a quote that are prices, in a format-independent shape."""
    currency = quote["currency"]
    lines = []
    for line in quote["items"]:
        entry = {
            "name": line["name"],
            "quantity": line["quantity"],
            "unit_price": amount(line["unit_price"]),
            "line_total": amount(line["line_total"]),
        }
        if "board_feet" in line:
            entry["board_feet"] = line["board_feet"]
        lines.append(entry)
        for key in ("unit_price", "line_total"):
            assert currency_of(line[key], currency) == currency, f"{key} is not in {currency}"
    for key in ("subtotal", "shipping", "tax", "total"):
        assert currency_of(quote[key], currency) == currency, f"{key} is not in {currency}"
    return {
        "currency": currency,
        "items": lines,
        "subtotal": amount(quote["subtotal"]),
        "shipping": amount(quote["shipping"]),
        "tax": amount(quote["tax"]),
        "total": amount(quote["total"]),
    }


class QuoteSnapshotTests(APITestCase):
    maxDiff = None

    def setUp(self):
        cache.clear()
        category = Category.objects.create(name="Snapshot", slug="snapshot")
        self.plank = Product.objects.create(
            name="Snapshot Plank", slug="snapshot-plank", category=category,
            wood_type="hardwood", description="x", price=Decimal("33.30"), stock=50,
        )
        WoodSpecies.objects.create(key="snap-oak", name="Snapshot Oak", price_per_board_foot=Decimal("10.80"))
        WoodSpecies.objects.create(key="snap-walnut", name="Snapshot Walnut", price_per_board_foot=Decimal("15.00"))
        ExchangeRateCache.objects.update_or_create(pair="USD_INR", defaults={"rate": Decimal("83.123456")})
        self.set_up_pricing()

    def set_up_pricing(self):
        """The shop-wide pricing the snapshots were recorded with: $18 flat, 7% tax."""
        settings = PricingSettings.load()
        settings.tax_rate = Decimal("0.0700")
        settings.save()
        ShippingRule.objects.all().delete()
        ShippingRule.objects.create(name="Snapshot flat rate", amount_usd=Decimal("18.00"))

    def check(self, name, items, currency="USD"):
        response = self.client.post("/api/orders/quote/", {"items": items, "currency": currency}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        actual = summarize(response.json())
        path = SNAPSHOT_DIR / f"{name}.json"
        if UPDATE or not path.exists():
            SNAPSHOT_DIR.mkdir(exist_ok=True)
            path.write_text(json.dumps(actual, indent=2) + "\n")
            if not UPDATE:
                self.fail(f"Wrote new snapshot {path.name}; check it and run again.")
        self.assertEqual(actual, json.loads(path.read_text()), f"Quote {name} changed")

    def test_product_line_quantity_three(self):
        self.check("product_x3_usd", [{"product_id": self.plank.id, "quantity": 3}])

    def test_rect_line_with_waste(self):
        self.check("rect_waste_usd", [{
            "kind": "custom", "species": "snap-oak", "waste_percent": 15, "source": "calculator",
            "label": "Shelves",
            "pieces": [
                {"shape": "rect", "name": "Shelf", "length_ft": 3.5, "width_in": 11.25, "thickness_in": 0.75, "quantity": 6},
                {"shape": "rect", "name": "Side", "length_ft": 6, "width_in": 11.25, "thickness_in": 0.75, "quantity": 2},
            ],
        }])

    def test_whole_log(self):
        self.check("log_usd", [{
            "kind": "custom", "species": "snap-walnut", "source": "configurator",
            "pieces": [{"shape": "log", "length_ft": 8, "diameter_in": 14}],
        }])

    def test_log_piece_and_polygon(self):
        self.check("log_piece_polygon_usd", [{
            "kind": "custom", "species": "snap-walnut", "quantity": 2, "source": "configurator",
            "pieces": [
                {"shape": "log_piece", "diameter_in": 14, "points": [[0, 0], [14, 0], [14, 40], [0, 60]]},
                {"shape": "polygon", "thickness_in": 2, "points": [[0, 0], [10, 0], [7, 30]]},
            ],
        }])

    def test_multi_line_cart_usd(self):
        self.check("multi_line_usd", self.multi_line_cart())

    def test_multi_line_cart_inr(self):
        self.check("multi_line_inr", self.multi_line_cart(), currency="INR")

    def multi_line_cart(self):
        return [
            {"product_id": self.plank.id, "quantity": 7},
            {"kind": "custom", "species": "snap-oak", "quantity": 3,
             "pieces": [{"shape": "rect", "length_ft": 2.333, "width_in": 5.5, "thickness_in": 1.25, "quantity": 4}]},
            {"kind": "custom", "species": "snap-walnut",
             "pieces": [{"shape": "log", "length_ft": 5, "diameter_in": 9.5}]},
        ]
