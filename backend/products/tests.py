import json
import os
import re
import subprocess
import sys
from datetime import timedelta
from decimal import Decimal
from io import StringIO
from pathlib import Path
from unittest import mock

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.management import CommandError, call_command
from django.conf import settings
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from . import fx
from .money import Money
from .models import (
    AccountProfile,
    Category,
    ExchangeRateCache,
    InvalidTransition,
    OrderSnapshot,
    OrderStatusChange,
    PricingSettings,
    Product,
    ShippingRule,
    WoodSpecies,
)
from .pricing import (
    PricingError,
    board_feet_log,
    board_feet_log_piece,
    board_feet_polygon,
    board_feet_rect,
    price_order,
)

CUSTOMER = {
    "customer_name": "Asha Rao",
    "email": "asha@example.com",
    "address_line1": "12 Mill Road",
    "city": "Pune",
    "postal_code": "411001",
    "country": "India",
}


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class BaseCase(APITestCase):
    def setUp(self):
        cache.clear()  # throttle counters live here
        category = Category.objects.create(name="Planks", slug="planks")
        self.oak = Product.objects.create(
            name="Oak Planks", slug="oak-planks", category=category,
            wood_type="hardwood", description="x", price=Decimal("125.00"), stock=1000,
        )
        self.odd = Product.objects.create(
            name="Odd Price", slug="odd", category=category,
            wood_type="softwood", description="x", price=Decimal("33.30"), stock=5,
        )
        self.walnut = WoodSpecies.objects.get(key="walnut")  # seeded: $15.00 / bf

    def order(self, items, currency="USD", **extra):
        body = {"items": items, "currency": currency, **CUSTOMER, **extra}
        return self.client.post("/api/orders/", body, format="json")


class BoardFeetTests(BaseCase):
    def test_rect(self):
        self.assertEqual(board_feet_rect(8, 6, 1), Decimal(4))

    def test_polygon_matches_rect(self):
        # 6 in wide, 96 in long, 1 in thick is the same 4 board feet.
        points = [(Decimal(0), Decimal(0)), (Decimal(6), Decimal(0)),
                  (Decimal(6), Decimal(96)), (Decimal(0), Decimal(96))]
        self.assertEqual(board_feet_polygon(points, 1), Decimal(4))

    def test_log(self):
        # 12 in diameter, 4 ft long: pi * 36 * 48 / 144 = 37.699 bf
        self.assertAlmostEqual(float(board_feet_log(4, 12)), 37.699, places=3)


    def test_uncut_log_piece_equals_cylinder(self):
        points = [(Decimal(0), Decimal(0)), (Decimal(12), Decimal(0)),
                  (Decimal(12), Decimal(48)), (Decimal(0), Decimal(48))]
        self.assertAlmostEqual(float(board_feet_log_piece(points, 12)), float(board_feet_log(4, 12)), places=6)


class PricingTests(BaseCase):
    def test_totals_add_up_and_tax_is_to_the_cent(self):
        priced = price_order([{"product_id": self.oak.id, "quantity": 1}])
        self.assertEqual(priced["subtotal"].amount, Decimal("125.00"))
        self.assertEqual(priced["tax"].amount, Decimal("8.75"))
        self.assertEqual(priced["total"].amount, Decimal("151.75"))

    def test_custom_line_uses_species_rate(self):
        priced = price_order([{
            "kind": "custom", "species": "walnut", "quantity": 2,
            "pieces": [{"shape": "rect", "length_ft": 8, "width_in": 6, "thickness_in": 1, "quantity": 3}],
        }])
        line = priced["items"][0]
        self.assertEqual(line["board_feet"], "12.000")
        self.assertEqual(line["unit_price"], "180.00")  # 12 bf * $15
        self.assertEqual(priced["subtotal"].amount, Decimal("360.00"))

    def test_waste_allowance(self):
        priced = price_order([{
            "kind": "custom", "species": "walnut", "waste_percent": 10,
            "pieces": [{"shape": "rect", "length_ft": 10, "width_in": 12, "thickness_in": 1}],
        }])
        self.assertEqual(priced["items"][0]["board_feet"], "11.000")

    def test_cutting_a_board_does_not_change_its_price(self):
        whole = [{"shape": "polygon", "thickness_in": 2,
                  "points": [[0, 0], [24, 0], [24, 48], [0, 48]]}]
        halves = [
            {"shape": "polygon", "thickness_in": 2, "points": [[0, 0], [24, 0], [24, 20], [0, 30]]},
            {"shape": "polygon", "thickness_in": 2, "points": [[0, 30], [24, 20], [24, 48], [0, 48]]},
        ]
        a = price_order([{"kind": "custom", "species": "walnut", "pieces": whole}])
        b = price_order([{"kind": "custom", "species": "walnut", "pieces": halves}])
        self.assertEqual(a["subtotal"], b["subtotal"])

    def test_converted_parts_add_up(self):
        priced = price_order([{"product_id": self.odd.id, "quantity": 3}], "INR", Decimal("90.951234"))
        self.assertEqual(priced["total"], priced["subtotal"] + priced["shipping"] + priced["tax"])
        self.assertEqual(priced["subtotal"].amount, Decimal(priced["items"][0]["line_total"]))

    def test_rejects_bad_input(self):
        bad = [
            [],
            [{"product_id": 999999}],
            [{"product_id": self.oak.id, "quantity": 0}],
            [{"product_id": self.oak.id, "quantity": -3}],
            [{"product_id": self.oak.id, "quantity": 1.5}],
            [{"product_id": "1"}],
            [{"kind": "custom", "species": "unobtainium", "pieces": [{"length_ft": 1, "width_in": 1, "thickness_in": 1}]}],
            [{"kind": "custom", "species": "walnut", "pieces": []}],
            [{"kind": "custom", "species": "walnut", "pieces": [{"length_ft": -1, "width_in": 1, "thickness_in": 1}]}],
            [{"kind": "custom", "species": "walnut", "pieces": [{"length_ft": 1000, "width_in": 1, "thickness_in": 1}]}],
            [{"kind": "custom", "species": "walnut", "pieces": [{"length_ft": "NaN", "width_in": 1, "thickness_in": 1}]}],
            [{"kind": "custom", "species": "walnut", "pieces": [{"shape": "polygon", "thickness_in": 1, "points": [[0, 0], [1, 1]]}]}],
            [{"kind": "mystery"}],
        ]
        for items in bad:
            with self.subTest(items=items), self.assertRaises(PricingError):
                price_order(items)


class PricingDataTests(BaseCase):
    """Shipping and tax come from the database, editable in admin."""

    def cart(self):
        return [{"product_id": self.oak.id, "quantity": 1}]  # $125.00

    def test_seeded_values_are_the_old_ones(self):
        self.assertEqual(PricingSettings.load().tax_rate, Decimal("0.0700"))
        priced = price_order(self.cart())
        self.assertEqual(priced["shipping"].amount, Decimal("18.00"))
        self.assertEqual(priced["tax"].amount, Decimal("8.75"))

    def test_tax_rate_is_read_from_settings(self):
        settings = PricingSettings.load()
        settings.tax_rate = Decimal("0.1800")
        settings.save()
        self.assertEqual(price_order(self.cart())["tax"].amount, Decimal("22.50"))

    def test_first_matching_shipping_rule_wins(self):
        ShippingRule.objects.create(name="Free over $100", amount_usd=Decimal("0.00"),
                                    min_subtotal_usd=Decimal("100.00"))
        ShippingRule.objects.filter(name="Flat rate").update(sort_order=1)
        self.assertEqual(price_order(self.cart())["shipping"].amount, Decimal("0.00"))
        small = [{"product_id": self.odd.id, "quantity": 1}]  # $33.30: below the free threshold
        self.assertEqual(price_order(small)["shipping"].amount, Decimal("18.00"))

    def test_free_shipping_threshold_uses_the_usd_subtotal(self):
        ShippingRule.objects.create(name="Free over $100", amount_usd=Decimal("0.00"),
                                    min_subtotal_usd=Decimal("100.00"))
        ShippingRule.objects.filter(name="Flat rate").update(sort_order=1)
        # $33.30 is far more than 100 in rupees, but still under $100.
        small = [{"product_id": self.odd.id, "quantity": 1}]
        self.assertEqual(price_order(small, "INR", Decimal("90"))["shipping"].amount, Decimal("1620.00"))

    def test_no_shipping_rule_is_an_error_not_free_shipping(self):
        ShippingRule.objects.update(is_active=False)
        with self.assertRaises(PricingError):
            price_order(self.cart())

    def test_pricing_settings_stay_a_single_row(self):
        PricingSettings(tax_rate=Decimal("0.0500"), exchange_rate_max_age_hours=24).save()
        self.assertEqual(PricingSettings.objects.count(), 1)
        self.assertEqual(PricingSettings.load().tax_rate, Decimal("0.0500"))


class OrderApiTests(BaseCase):
    def test_client_prices_are_ignored(self):
        response = self.order(
            [{"product_id": self.oak.id, "quantity": 2, "price": "0.01", "unit_price": "0.01"}],
            subtotal="-5", total="0", tax="0", shipping="0",
        )
        self.assertEqual(response.status_code, 201, response.data)
        order = OrderSnapshot.objects.get(reference=response.data["reference"])
        self.assertEqual(order.subtotal, Decimal("250.00"))
        self.assertEqual(order.total, Decimal("250.00") + Decimal("18.00") + Decimal("17.50"))
        self.assertEqual(order.status, "received")
        self.assertEqual(order.email, "asha@example.com")

    def test_fractional_prices_are_accepted(self):
        response = self.order([{"product_id": self.odd.id, "quantity": 3}])
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["subtotal"], {"amount": "99.90", "currency": "USD"})

    def test_order_uses_the_currency_the_customer_saw(self):
        ExchangeRateCache.objects.create(pair="USD_INR", rate=Decimal("90"))
        # Headers say India, but the customer was shown USD.
        response = self.client.post(
            "/api/orders/",
            {"items": [{"product_id": self.oak.id}], "currency": "USD", **CUSTOMER},
            format="json", HTTP_X_COUNTRY_CODE="IN",
        )
        self.assertEqual(response.data["currency"], "USD")
        self.assertEqual(response.data["subtotal"], {"amount": "125.00", "currency": "USD"})

        response = self.order([{"product_id": self.oak.id}], currency="INR")
        self.assertEqual(response.data["currency"], "INR")
        self.assertEqual(response.data["subtotal"], {"amount": "11250.00", "currency": "INR"})
        order = OrderSnapshot.objects.get(reference=response.data["reference"])
        self.assertEqual(order.exchange_rate, Decimal("90"))

    def test_invalid_orders_are_rejected(self):
        self.assertEqual(self.order([]).status_code, 400)
        self.assertEqual(self.order([{"product_id": 424242}]).status_code, 400)
        self.assertEqual(self.order([{"product_id": self.oak.id}], currency="EUR").status_code, 400)
        self.assertEqual(self.order([{"product_id": self.oak.id}], email="nope").status_code, 400)
        self.assertEqual(self.order([{"product_id": self.oak.id}] * 51).status_code, 400)
        self.assertEqual(OrderSnapshot.objects.count(), 0)

    def test_quote_matches_order(self):
        items = [{"product_id": self.oak.id, "quantity": 2}]
        quote = self.client.post("/api/orders/quote/", {"items": items, "currency": "USD"}, format="json")
        self.assertEqual(quote.status_code, 200, quote.data)
        self.assertEqual(quote.data["total"], self.order(items).data["total"])
        self.assertEqual(OrderSnapshot.objects.count(), 1)

    def test_one_email_per_order(self):
        response = self.order([{"product_id": self.oak.id}])
        self.assertTrue(response.data["email_sent"])
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ["asha@example.com"])
        self.assertEqual(message.bcc, [])
        self.assertIn(response.data["reference"], message.body)
        self.assertIn("Oak Planks", message.body)
        self.assertIn("151.75", message.body)
        self.assertEqual(message.alternatives[0][1], "text/html")

    def test_the_shop_gets_its_own_copy(self):
        with self.settings(ORDER_NOTIFY_EMAIL="shop@example.com"):
            self.order([{"product_id": self.oak.id}])
        customer, shop = mail.outbox
        self.assertEqual((customer.to, customer.bcc), (["asha@example.com"], []))
        self.assertEqual(shop.to, ["shop@example.com"])
        self.assertEqual(shop.reply_to, ["asha@example.com"])
        self.assertTrue(shop.subject.startswith("[Copy to shop] "))
        self.assertEqual(shop.body, customer.body)

    def test_mail_failure_does_not_lose_the_order(self):
        with mock.patch("products.emails.EmailMultiAlternatives.send", side_effect=OSError("smtp down")):
            with self.assertLogs("products.emails", level="ERROR"):
                response = self.order([{"product_id": self.oak.id}])
        self.assertEqual(response.status_code, 201)
        self.assertFalse(response.data["email_sent"])
        self.assertEqual(OrderSnapshot.objects.count(), 1)

    def test_public_lookup_hides_address(self):
        reference = self.order([{"product_id": self.oak.id}], phone="12345").data["reference"]
        response = self.client.get(f"/api/orders/{reference}/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total"], {"amount": "151.75", "currency": "USD"})
        self.assertNotIn("address_line1", response.data)
        self.assertNotIn("phone", response.data)
        self.assertEqual(self.client.get("/api/orders/").status_code, 405)

    def test_order_creation_is_rate_limited(self):
        codes = [self.order([{"product_id": self.oak.id}]).status_code for _ in range(21)]
        self.assertEqual(codes[:20], [201] * 20)
        self.assertEqual(codes[20], 429)


class AccountTests(BaseCase):
    def register(self, email="asha@example.com", password="sawdust-and-glue-42", client=None):
        return (client or self.client).post(
            "/api/auth/register/",
            {"name": "Asha", "email": email, "password": password}, format="json",
        )

    def test_register_login_me_logout(self):
        response = self.register()
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["user"]["email"], "asha@example.com")
        self.assertEqual(self.client.get("/api/auth/me/").data["user"]["name"], "Asha")  # signed in
        self.client.post("/api/auth/logout/")

        self.assertEqual(self.register(email="ASHA@example.com").status_code, 400)  # duplicate
        self.assertEqual(self.register(email="b@example.com", password="123").status_code, 400)  # weak

        bad = self.client.post("/api/auth/login/", {"email": "asha@example.com", "password": "wrong"}, format="json")
        self.assertEqual(bad.status_code, 400)
        self.assertIsNone(self.client.get("/api/auth/me/").data["user"])
        login = self.client.post(
            "/api/auth/login/", {"email": "Asha@Example.com", "password": "sawdust-and-glue-42"}, format="json",
        )
        self.assertEqual(login.status_code, 200, login.data)
        self.assertEqual(self.client.get("/api/auth/me/").data["user"]["name"], "Asha")
        self.assertEqual(self.client.post("/api/auth/logout/").status_code, 200)
        self.assertIsNone(self.client.get("/api/auth/me/").data["user"])

    def test_no_login_token_reaches_javascript(self):
        for response in (self.register(), self.client.post(
            "/api/auth/login/", {"email": "asha@example.com", "password": "sawdust-and-glue-42"}, format="json",
        )):
            self.assertNotIn("token", response.data)
            self.assertIn("csrfToken", response.data)  # not a credential: useless without the cookie
            session = response.cookies["sessionid"]
            self.assertTrue(session["httponly"])
            self.assertEqual(session["samesite"], "Lax")
        self.assertTrue(self.client.get("/api/auth/csrf/").cookies["csrftoken"]["httponly"])

    def test_signed_in_requests_need_the_csrf_token(self):
        client = APIClient(enforce_csrf_checks=True)
        csrf = client.get("/api/auth/csrf/").data["csrfToken"]
        self.assertEqual(self.register(client=client).status_code, 403)  # sign-up is CSRF-checked too
        signed_up = client.post(
            "/api/auth/register/", {"name": "Asha", "email": "asha@example.com", "password": "sawdust-and-glue-42"},
            format="json", HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(signed_up.status_code, 201)
        rotated = signed_up.data["csrfToken"]  # login rotates the token
        verify(get_user_model().objects.get(username="asha@example.com"))

        body = {"items": [{"product_id": self.oak.id}], "currency": "USD", **CUSTOMER}
        self.assertEqual(client.post("/api/orders/", body, format="json").status_code, 403)
        self.assertEqual(client.post("/api/orders/", body, format="json", HTTP_X_CSRFTOKEN=rotated).status_code, 201)

    def test_csrf_failures_are_json(self):
        client = APIClient(enforce_csrf_checks=True)
        client.get("/api/auth/csrf/")
        response = client.post(
            "/api/auth/login/", {"email": "a@example.com", "password": "x"}, format="json", HTTP_X_CSRFTOKEN="stale",
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response["Content-Type"], "application/json")
        self.assertIn("CSRF", response.json()["detail"])

    def test_forms_from_other_sites_cannot_post(self):
        response = self.client.post("/api/auth/login/", {"email": "a@example.com", "password": "x"})  # form-encoded
        self.assertEqual(response.status_code, 415)

    def test_order_history_is_private_to_each_account(self):
        self.register("a@example.com")
        self.register("b@example.com", client=APIClient())
        user_a = get_user_model().objects.get(username="a@example.com")
        user_b = get_user_model().objects.get(username="b@example.com")
        verify(user_a)
        self.client.logout()

        self.order([{"product_id": self.oak.id}])  # guest order
        self.client.force_login(user_a)
        mine = self.order([{"product_id": self.oak.id, "quantity": 2}]).data["reference"]

        history = self.client.get("/api/orders/mine/")
        self.assertEqual([o["reference"] for o in history.data], [mine])
        self.assertIn("address_line1", self.client.get(f"/api/orders/{mine}/").data)

        self.client.force_login(user_b)
        self.assertEqual(self.client.get("/api/orders/mine/").data, [])
        self.assertNotIn("address_line1", self.client.get(f"/api/orders/{mine}/").data)

        self.client.logout()
        self.assertEqual(self.client.get("/api/orders/mine/").status_code, 403)
        user_a.delete()
        self.assertEqual(OrderSnapshot.objects.count(), 2)  # orders outlive accounts


def verify(user):
    profile = AccountProfile.for_user(user)
    profile.email_verified_at = timezone.now()
    profile.save()


def link_params(message):
    """uid and token from the link in an account email."""
    match = re.search(r"\?uid=([\w-]+)&token=([\w-]+)", message.body)
    return {"uid": match.group(1), "token": match.group(2)}


class PasswordResetTests(BaseCase):
    def setUp(self):
        super().setUp()
        self.user = get_user_model().objects.create_user(
            username="asha@example.com", email="asha@example.com",
            password="sawdust-and-glue-42", first_name="Asha",
        )

    def request_reset(self, email):
        return self.client.post("/api/auth/password-reset/", {"email": email}, format="json")

    def confirm(self, password="planed-and-sanded-7", **link):
        return self.client.post("/api/auth/password-reset/confirm/", {**link, "password": password}, format="json")

    def can_login(self, password):
        return self.client.post(
            "/api/auth/login/", {"email": "asha@example.com", "password": password}, format="json",
        ).status_code == 200

    def test_reset_by_emailed_link(self):
        known, unknown = self.request_reset("Asha@Example.com"), self.request_reset("nobody@example.com")
        self.assertEqual((known.status_code, known.data), (unknown.status_code, unknown.data))  # no account probing
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("http://localhost:3000/reset-password?uid=", mail.outbox[0].body)
        link = link_params(mail.outbox[0])

        self.assertEqual(self.confirm(password="123", **link).status_code, 400)  # still validated
        self.assertEqual(self.confirm(**link).status_code, 200)
        self.assertTrue(self.can_login("planed-and-sanded-7"))
        self.assertFalse(self.can_login("sawdust-and-glue-42"))
        self.assertEqual(self.confirm(password="another-new-one-9", **link).status_code, 400)  # used once

    def test_reset_ends_other_sessions(self):
        other_device = APIClient()
        other_device.force_login(self.user)
        self.request_reset("asha@example.com")
        self.assertEqual(self.confirm(**link_params(mail.outbox[0])).status_code, 200)
        self.assertIsNone(other_device.get("/api/auth/me/").data["user"])

    def test_bad_links_are_refused(self):
        self.request_reset("asha@example.com")
        link = link_params(mail.outbox[0])
        self.assertEqual(self.confirm(uid=link["uid"], token="nope-123").status_code, 400)
        self.assertEqual(self.confirm(uid="bm9wZQ", token=link["token"]).status_code, 400)
        with mock.patch("django.contrib.auth.tokens.PasswordResetTokenGenerator._now",
                        return_value=timezone.now().replace(tzinfo=None) + timedelta(hours=4)):
            self.assertEqual(self.confirm(**link).status_code, 400)  # expired after 3 h

    def test_inactive_accounts_get_no_email(self):
        self.user.is_active = False
        self.user.save()
        self.assertEqual(self.request_reset("asha@example.com").status_code, 200)
        self.assertEqual(mail.outbox, [])


class EmailVerificationTests(BaseCase):
    def sign_up(self):
        response = self.client.post(
            "/api/auth/register/",
            {"name": "Asha", "email": "asha@example.com", "password": "sawdust-and-glue-42"}, format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertFalse(response.data["user"]["email_verified"])
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("http://localhost:3000/verify-email?uid=", mail.outbox[0].body)
        return link_params(mail.outbox[0])

    def verify_link(self, link, client=None):
        return (client or self.client).post("/api/auth/verify-email/", link, format="json")

    def test_unverified_accounts_browse_but_cannot_order(self):
        self.sign_up()
        self.assertEqual(self.client.get("/api/products/").status_code, 200)
        quote = self.client.post("/api/orders/quote/", {"items": [{"product_id": self.oak.id}], "currency": "USD"}, format="json")
        self.assertEqual(quote.status_code, 200)
        refused = self.order([{"product_id": self.oak.id}])
        self.assertEqual(refused.status_code, 403)
        self.assertEqual(refused.data["code"], "email_unverified")
        self.assertEqual(OrderSnapshot.objects.count(), 0)

        self.client.logout()  # guest checkout is not an account and is unchanged
        self.assertEqual(self.order([{"product_id": self.oak.id}]).status_code, 201)

    def test_link_verifies_once_from_any_browser(self):
        link = self.sign_up()
        self.assertEqual(self.verify_link({**link, "token": "bad-token"}).status_code, 400)
        self.assertEqual(self.verify_link(link, client=APIClient()).status_code, 200)  # another device, signed out
        self.assertTrue(self.client.get("/api/auth/me/").data["user"]["email_verified"])
        self.assertEqual(self.order([{"product_id": self.oak.id}]).status_code, 201)
        again = self.verify_link(link)
        self.assertEqual(again.status_code, 200)
        self.assertIn("already", again.data["detail"])

    def test_verification_and_reset_tokens_are_not_interchangeable(self):
        link = self.sign_up()
        reset = self.client.post(
            "/api/auth/password-reset/confirm/", {**link, "password": "planed-and-sanded-7"}, format="json",
        )
        self.assertEqual(reset.status_code, 400)
        user = get_user_model().objects.get(username="asha@example.com")
        from django.contrib.auth.tokens import default_token_generator
        reset_token = {"uid": link["uid"], "token": default_token_generator.make_token(user)}
        self.assertEqual(self.verify_link(reset_token).status_code, 400)

    def test_link_lasts_three_days_not_the_reset_timeout(self):
        link = self.sign_up()
        later = lambda hours: mock.patch(  # noqa: E731
            "django.contrib.auth.tokens.PasswordResetTokenGenerator._now",
            return_value=timezone.now().replace(tzinfo=None) + timedelta(hours=hours),
        )
        with later(73):
            self.assertEqual(self.verify_link(link).status_code, 400)  # expired
        with later(4):  # past the 3-hour reset timeout, well within 3 days
            self.assertEqual(self.verify_link(link).status_code, 200)

    def test_resend(self):
        self.assertEqual(self.client.post("/api/auth/verify-email/resend/").status_code, 403)  # signed out
        self.sign_up()
        response = self.client.post("/api/auth/verify-email/resend/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual(self.verify_link(link_params(mail.outbox[1])).status_code, 200)
        self.assertIn("already", self.client.post("/api/auth/verify-email/resend/").data["detail"])
        self.assertEqual(len(mail.outbox), 2)

    def test_accounts_from_before_verification_count_as_verified(self):
        from importlib import import_module
        from django.apps import apps
        old = get_user_model().objects.create_user(username="old@example.com", email="old@example.com", password="x")
        import_module("products.migrations.0010_existing_accounts_verified").mark_existing_accounts_verified(apps, None)
        self.assertTrue(AccountProfile.for_user(old).email_verified)


class AccountRateLimitTests(BaseCase):
    def setUp(self):
        super().setUp()
        get_user_model().objects.create_user(
            username="asha@example.com", email="asha@example.com", password="sawdust-and-glue-42",
        )

    def login(self, email="asha@example.com", ip="10.0.0.1"):
        return self.client.post(
            "/api/auth/login/", {"email": email, "password": "wrong-guess"}, format="json", REMOTE_ADDR=ip,
        )

    def test_login_is_limited_per_client(self):
        codes = [self.login(email=f"user{i}@example.com").status_code for i in range(11)]
        self.assertEqual(codes[:10], [400] * 10)
        self.assertEqual(codes[10], 429)
        self.assertEqual(self.login(ip="10.0.0.2").status_code, 400)  # another client is unaffected

    def test_login_is_limited_per_account_across_clients(self):
        codes = [self.login(ip=f"10.0.1.{i}").status_code for i in range(21)]
        self.assertEqual(codes[-1], 429)
        self.assertEqual(self.login(email="other@example.com", ip="10.0.2.1").status_code, 400)

    def test_reset_emails_are_limited_per_address(self):
        for i in range(4):
            response = self.client.post(
                "/api/auth/password-reset/", {"email": "asha@example.com"}, format="json", REMOTE_ADDR=f"10.0.3.{i}",
            )
        self.assertEqual(response.status_code, 429)
        self.assertEqual(len(mail.outbox), 3)

    def test_reset_requests_and_confirms_are_limited_per_client(self):
        reset = [self.client.post("/api/auth/password-reset/", {"email": f"u{i}@example.com"}, format="json").status_code
                 for i in range(6)]
        self.assertEqual(reset[-1], 429)
        confirm = [self.client.post(
            "/api/auth/password-reset/confirm/", {"uid": "x", "token": "y", "password": "z"}, format="json",
        ).status_code for _ in range(11)]
        self.assertEqual(confirm[-1], 429)

    def test_resend_is_limited_per_account(self):
        user = get_user_model().objects.create_user(username="new@example.com", email="new@example.com", password="x")
        self.client.force_login(user)
        codes = [self.client.post("/api/auth/verify-email/resend/").status_code for _ in range(4)]
        self.assertEqual(codes, [200, 200, 200, 429])

    def test_rate_limit_tells_the_client_when_to_retry(self):
        for _ in range(11):
            response = self.login()
        self.assertEqual(response.status_code, 429)
        self.assertIn("Retry-After", response.headers)


# Production: visitor -> Vercel -> Render -> Django. Vercel sets X-Forwarded-For
# to the visitor; Render may append the address it got the request from.
BEHIND_VERCEL_AND_RENDER = {**settings.REST_FRAMEWORK, "NUM_PROXIES": 2}


class BehindTheFrontendProxyTests(BaseCase):
    """The browser reaches the API through the frontend's /api (Next.js rewrites)."""

    FRONTEND = "https://timber.vercel.app"
    BACKEND_HOST = "timber-api.onrender.com"

    def setUp(self):
        super().setUp()
        get_user_model().objects.create_user(
            username="asha@example.com", email="asha@example.com", password="sawdust-and-glue-42",
        )

    def proxied(self, client, path, data=None, origin=FRONTEND, **extra):
        """A request as the proxy delivers it: the browser's Origin, the backend's Host, HTTPS."""
        kwargs = {"HTTP_HOST": self.BACKEND_HOST, "HTTP_ORIGIN": origin, "secure": True, **extra}
        if data is None:
            return client.get(path, **kwargs)
        return client.post(path, data, format="json", **kwargs)

    @override_settings(CSRF_TRUSTED_ORIGINS=[FRONTEND], ALLOWED_HOSTS=[BACKEND_HOST])
    def test_sign_in_and_a_csrf_protected_post_from_the_frontend_origin(self):
        client = APIClient(enforce_csrf_checks=True)
        csrf = self.proxied(client, "/api/auth/csrf/")
        self.assertEqual(csrf.cookies["csrftoken"]["domain"], "")  # host-only: the frontend's host

        login = self.proxied(
            client, "/api/auth/login/", {"email": "asha@example.com", "password": "sawdust-and-glue-42"},
            HTTP_X_CSRFTOKEN=csrf.data["csrfToken"],
        )
        self.assertEqual(login.status_code, 200, login.content)
        session = login.cookies["sessionid"]
        self.assertEqual(session["domain"], "")
        self.assertEqual(session["samesite"], "Lax")
        self.assertTrue(session["httponly"])
        self.assertEqual(self.proxied(client, "/api/auth/me/").data["user"]["email"], "asha@example.com")

        token = login.data["csrfToken"]
        self.assertEqual(self.proxied(client, "/api/auth/logout/", {}).status_code, 403)  # no token
        evil = self.proxied(client, "/api/auth/logout/", {}, origin="https://evil.example", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(evil.status_code, 403)  # another site's Origin
        self.assertIn("Origin", evil.json()["detail"])
        self.assertEqual(self.proxied(client, "/api/auth/logout/", {}, HTTP_X_CSRFTOKEN=token).status_code, 200)
        self.assertIsNone(self.proxied(client, "/api/auth/me/").data["user"])

    def test_api_responses_are_never_cached(self):
        for path in ("/api/auth/csrf/", "/api/auth/me/", "/api/products/"):
            self.assertEqual(self.client.get(path)["Cache-Control"], "no-store", path)

    @override_settings(REST_FRAMEWORK=BEHIND_VERCEL_AND_RENDER)
    def test_rate_limits_key_on_the_visitor_behind_both_proxies(self):
        def login(forwarded_for):
            return self.client.post(
                "/api/auth/login/", {"email": "x@example.com", "password": "wrong"}, format="json",
                REMOTE_ADDR="10.9.9.9", HTTP_X_FORWARDED_FOR=forwarded_for,
            ).status_code

        # Render appends Vercel's address: one visitor through different Vercel servers.
        codes = [login(f"203.0.113.7, 76.76.21.{i}") for i in range(11)]
        self.assertEqual(codes[-1], 429)
        # Or Render passes the header on as Vercel set it: still that visitor.
        self.assertEqual(login("203.0.113.7"), 429)
        # Another visitor through the same Vercel server is unaffected.
        self.assertEqual(login("198.51.100.4, 76.76.21.0"), 400)



def resend_reply(status, body):
    import requests
    response = requests.Response()
    response.status_code = status
    response._content = json.dumps(body).encode()
    response.headers["Content-Type"] = "application/json"
    return response


@override_settings(
    EMAIL_BACKEND="anymail.backends.resend.EmailBackend",
    ANYMAIL={"RESEND_API_KEY": "re_test_not_a_real_key"},
    DEFAULT_FROM_EMAIL="TimberCraft <onboarding@resend.dev>",
)
class ResendEmailTests(BaseCase):
    """Email through Resend's HTTP API, as on Render (no real request is made)."""

    def register(self):
        return self.client.post(
            "/api/auth/register/",
            {"name": "Asha", "email": "asha@example.com", "password": "sawdust-and-glue-42"}, format="json",
        )

    def test_verification_email_goes_to_resend_from_the_configured_sender(self):
        with mock.patch("requests.Session.request", return_value=resend_reply(200, {"id": "abc"})) as send:
            self.assertEqual(self.register().status_code, 201)
        self.assertEqual(send.call_count, 1)
        call = dict(zip(("method", "url"), send.call_args.args), **send.call_args.kwargs)
        self.assertEqual((call["method"].upper(), call["url"]), ("POST", "https://api.resend.com/emails"))
        self.assertEqual(call["headers"]["Authorization"], "Bearer re_test_not_a_real_key")
        payload = json.loads(call["data"])
        self.assertEqual(payload["from"], "TimberCraft <onboarding@resend.dev>")
        self.assertEqual(payload["to"], ["asha@example.com"])
        self.assertIn("/verify-email?uid=", payload["text"])

    @override_settings(ORDER_NOTIFY_EMAIL="owner@example.com")
    def test_the_shop_hears_of_an_order_even_when_the_customer_email_is_refused(self):
        # Resend's test sender: only the account owner's address is accepted.
        def resend(method, url, **kwargs):
            to = json.loads(kwargs["data"])["to"]
            if to == ["owner@example.com"]:
                return resend_reply(200, {"id": "ok"})
            return resend_reply(403, {"statusCode": 403, "name": "validation_error",
                                      "message": "You can only send testing emails to your own email address"})
        with mock.patch("requests.Session.request", side_effect=resend) as send, \
                self.assertLogs("products.emails", "ERROR"):
            response = self.order([{"product_id": self.oak.id}])  # guest, asha@example.com
        self.assertEqual(response.status_code, 201)
        self.assertFalse(response.data["email_sent"])  # the customer's was refused
        recipients = [json.loads(c.kwargs["data"])["to"] for c in send.call_args_list]
        self.assertEqual(recipients, [["asha@example.com"], ["owner@example.com"]])

    def test_a_refused_email_does_not_break_sign_up_or_orders(self):
        # Resend's test sender only delivers to the account owner's address.
        refused = resend_reply(403, {"statusCode": 403, "name": "validation_error",
                                     "message": "You can only send testing emails to your own email address"})
        with mock.patch("requests.Session.request", return_value=refused), self.assertLogs("products.emails", "ERROR"):
            self.assertEqual(self.register().status_code, 201)
            self.client.logout()
            self.assertEqual(self.order([{"product_id": self.oak.id}]).status_code, 201)  # guest order


class StarterCatalogueTests(TestCase):
    def test_catalogue_fixture_loads_into_a_fresh_database(self):
        call_command("loaddata", "catalogue", verbosity=0)
        self.assertEqual(Product.objects.count(), 3)
        self.assertTrue(all(p.stock > 0 and p.price > 0 for p in Product.objects.all()))
        # Next ids continue after the fixture's (Postgres sequences were reset).
        self.assertGreater(Category.objects.create(name="New", slug="new").pk, 3)


class HealthCheckTests(BaseCase):
    @override_settings(ALLOWED_HOSTS=["timber-api.onrender.com"], SECURE_SSL_REDIRECT=True)
    def test_healthz_answers_any_host_over_plain_http_without_the_database(self):
        with self.assertNumQueries(0):
            response = self.client.get("/healthz", HTTP_HOST="10.0.0.5:10000")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, b"ok")
        # The same request to the API is refused: the settings did apply.
        self.assertEqual(self.client.get("/api/products/", HTTP_HOST="10.0.0.5:10000").status_code, 400)


S = OrderSnapshot.Status


class OrderStatusTests(BaseCase):
    def setUp(self):
        super().setUp()
        self.staff = get_user_model().objects.create_superuser(
            username="staff@example.com", email="staff@example.com", password="sawdust-and-glue-42",
        )

    def new_order(self):
        response = self.order([{"product_id": self.oak.id}])
        self.assertEqual(response.status_code, 201, response.data)
        return OrderSnapshot.objects.get(reference=response.data["reference"])

    def test_the_happy_path_is_recorded(self):
        order = self.new_order()
        for status in (S.CONFIRMED, S.READY, S.COMPLETED):
            order.transition_to(status, by=self.staff)
        order.refresh_from_db()
        self.assertEqual(order.status, S.COMPLETED)
        history = list(order.status_changes.values_list("from_status", "to_status", "changed_by"))
        self.assertEqual(history, [
            (S.RECEIVED, S.CONFIRMED, self.staff.id),
            (S.CONFIRMED, S.READY, self.staff.id),
            (S.READY, S.COMPLETED, self.staff.id),
        ])

    def test_every_transition_follows_the_table(self):
        for start in S:
            for target in S:
                order = OrderSnapshot.objects.create(
                    status=start, payload={"items": []}, subtotal=0, shipping=0, tax=0, total=0,
                )
                allowed = target in OrderSnapshot.TRANSITIONS[start]
                with self.subTest(start=start, target=target):
                    if allowed:
                        order.transition_to(target)
                    else:
                        with self.assertRaises(InvalidTransition):
                            order.transition_to(target)
                    order.refresh_from_db()
                    self.assertEqual(order.status, target if allowed else start)
        for final in (S.COMPLETED, S.CANCELLED):
            self.assertEqual(OrderSnapshot.TRANSITIONS[final], set())

    def test_a_stale_copy_cannot_apply_a_second_change(self):
        order = self.new_order()
        stale = OrderSnapshot.objects.get(pk=order.pk)
        order.transition_to(S.CANCELLED)
        with self.assertRaises(InvalidTransition):
            stale.transition_to(S.CANCELLED)  # rechecked against the locked row
        self.assertEqual(OrderStatusChange.objects.filter(order=order).count(), 1)

    def test_the_order_page_shows_progress_without_staff_details(self):
        order = self.new_order()
        order.transition_to(S.CONFIRMED, by=self.staff, note="internal: checked the yard")
        data = self.client.get(f"/api/orders/{order.reference}/").data
        self.assertEqual(data["status"], S.CONFIRMED)
        self.assertEqual([step["status"] for step in data["status_history"]], [S.RECEIVED, S.CONFIRMED])
        self.assertNotIn("checked the yard", json.dumps(data))
        self.assertNotIn("staff@example.com", json.dumps(data))

    def test_admin_changes_status_only_through_actions(self):
        first, second = self.new_order(), self.new_order()
        second.transition_to(S.CANCELLED)
        self.client.force_login(self.staff)
        response = self.client.post(
            "/admin/products/ordersnapshot/",
            {"action": "mark_confirmed", "_selected_action": [first.pk, second.pk]},
            follow=True,
        )
        self.assertEqual(response.status_code, 200)
        first.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual((first.status, second.status), (S.CONFIRMED, S.CANCELLED))
        messages_text = " ".join(str(m) for m in response.context["messages"])
        self.assertIn("Mark confirmed: 1 order(s).", messages_text)
        self.assertIn("Skipped.", messages_text)

        page = self.client.get(f"/admin/products/ordersnapshot/{first.pk}/change/")
        self.assertNotContains(page, 'name="status"')  # read-only on the form
        self.assertNotContains(page, 'name="stock_reserved"')
        self.assertContains(page, "Confirmed")

        # Orders cannot be deleted (that would lose their stock); cancel instead.
        self.assertEqual(self.client.get(f"/admin/products/ordersnapshot/{first.pk}/delete/").status_code, 403)
        self.client.post("/admin/products/ordersnapshot/", {"action": "delete_selected", "_selected_action": [first.pk]})
        self.assertTrue(OrderSnapshot.objects.filter(pk=first.pk).exists())


class OrderStatusEmailTests(BaseCase):
    def new_order(self, **extra):
        response = self.order([{"product_id": self.oak.id}], **extra)
        self.assertEqual(response.status_code, 201, response.data)
        mail.outbox.clear()  # drop the order-received email
        return OrderSnapshot.objects.get(reference=response.data["reference"])

    def move(self, order, status, **kwargs):
        with self.captureOnCommitCallbacks(execute=True):
            return order.transition_to(status, **kwargs)

    def test_each_change_emails_the_customer(self):
        order = self.new_order()
        expected = {
            S.CONFIRMED: "confirmed your order",
            S.READY: "ready",
            S.COMPLETED: "complete",
        }
        for status, phrase in expected.items():
            change = self.move(order, status)
            message = mail.outbox[-1]
            self.assertEqual(message.to, ["asha@example.com"])
            self.assertIn(phrase, message.body)
            self.assertIn(f"/order-confirmation?ref={order.reference}", message.body)  # unescaped link
            self.assertIn("text/html", message.alternatives[0][1])
            change.refresh_from_db()
            self.assertTrue(change.email_sent)
        self.assertEqual(len(mail.outbox), 3)

    def test_cancellation_includes_the_note(self):
        order = self.new_order()
        self.move(order, S.CANCELLED, note="We are out of oak until March.")
        self.assertIn("cancelled", mail.outbox[0].subject)
        self.assertIn("We are out of oak until March.", mail.outbox[0].body)

    def test_no_email_address_no_email(self):
        order = self.new_order()
        OrderSnapshot.objects.filter(pk=order.pk).update(email="")
        order.refresh_from_db()
        change = self.move(order, S.CONFIRMED)
        self.assertEqual(mail.outbox, [])
        change.refresh_from_db()
        self.assertFalse(change.email_sent)

    def test_a_mail_failure_keeps_the_change(self):
        order = self.new_order()
        with mock.patch("django.core.mail.EmailMultiAlternatives.send", side_effect=OSError("smtp down")):
            change = self.move(order, S.CONFIRMED)
        order.refresh_from_db()
        change.refresh_from_db()
        self.assertEqual(order.status, S.CONFIRMED)
        self.assertFalse(change.email_sent)

    def test_a_refused_change_sends_nothing(self):
        order = self.new_order()
        with self.assertRaises(InvalidTransition):
            self.move(order, S.COMPLETED)
        self.assertEqual(mail.outbox, [])


class StockTests(BaseCase):
    def setUp(self):
        super().setUp()
        Product.objects.filter(pk=self.oak.pk).update(stock=5)
        Product.objects.filter(pk=self.odd.pk).update(stock=2)

    def stock(self, product):
        product.refresh_from_db()
        return product.stock

    def test_an_order_takes_stock(self):
        response = self.order([{"product_id": self.oak.id, "quantity": 3}])
        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.stock(self.oak), 2)
        self.assertTrue(OrderSnapshot.objects.get().stock_reserved)

    def test_the_same_product_on_two_lines_is_totalled(self):
        response = self.order([{"product_id": self.oak.id, "quantity": 3}, {"product_id": self.oak.id, "quantity": 3}])
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data["available"], 5)
        self.assertEqual(self.stock(self.oak), 5)

    def test_one_short_line_takes_nothing(self):
        response = self.order([{"product_id": self.oak.id, "quantity": 2}, {"product_id": self.odd.id, "quantity": 3}])
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data["code"], "out_of_stock")
        self.assertIn("Only 2 of Odd Price left", response.data["detail"])
        self.assertEqual((self.stock(self.oak), self.stock(self.odd)), (5, 2))
        self.assertEqual(OrderSnapshot.objects.count(), 0)
        self.assertEqual(len(mail.outbox), 0)

    def test_sold_out(self):
        self.assertEqual(self.order([{"product_id": self.odd.id, "quantity": 2}]).status_code, 201)
        response = self.order([{"product_id": self.odd.id}])
        self.assertEqual(response.status_code, 409)
        self.assertIn("out of stock", response.data["detail"])

    def test_cancelling_returns_stock_once(self):
        self.order([{"product_id": self.oak.id, "quantity": 4}])
        order = OrderSnapshot.objects.get()
        order.transition_to(S.CONFIRMED)
        self.assertEqual(self.stock(self.oak), 1)
        order.transition_to(S.CANCELLED)
        self.assertEqual(self.stock(self.oak), 5)
        order.refresh_from_db()
        self.assertFalse(order.stock_reserved)

    def test_completing_keeps_stock_taken(self):
        self.order([{"product_id": self.oak.id, "quantity": 4}])
        order = OrderSnapshot.objects.get()
        for status in (S.CONFIRMED, S.READY, S.COMPLETED):
            order.transition_to(status)
        self.assertEqual(self.stock(self.oak), 1)

    def test_cancelling_an_order_from_before_stock_tracking_returns_nothing(self):
        self.order([{"product_id": self.oak.id, "quantity": 4}])
        order = OrderSnapshot.objects.get()
        OrderSnapshot.objects.filter(pk=order.pk).update(stock_reserved=False)  # as migrated orders are
        order.transition_to(S.CANCELLED)
        self.assertEqual(self.stock(self.oak), 1)

    def test_custom_cuts_and_quotes_take_no_stock(self):
        custom = {"kind": "custom", "species": "walnut", "pieces": [
            {"shape": "rect", "length_ft": 2, "width_in": 6, "thickness_in": 1, "quantity": 1}]}
        quote = self.client.post("/api/orders/quote/", {
            "currency": "USD", "items": [{"product_id": self.oak.id, "quantity": 9}, custom]}, format="json")
        self.assertEqual(quote.status_code, 200)  # quotes never fail on stock
        product_line, custom_line = quote.data["items"]
        self.assertEqual((product_line["available"], product_line["in_stock"]), (5, False))
        self.assertEqual((custom_line["available"], custom_line["in_stock"]), (None, True))
        self.assertEqual(self.order([custom]).status_code, 201)
        self.assertEqual(self.stock(self.oak), 5)

    def test_unverified_accounts_are_refused_before_stock_is_touched(self):
        user = get_user_model().objects.create_user(username="new@example.com", email="new@example.com", password="x")
        self.client.force_login(user)
        self.assertEqual(self.order([{"product_id": self.oak.id, "quantity": 5}]).status_code, 403)
        self.assertEqual(self.stock(self.oak), 5)

    def test_admin_save_keeps_orders_placed_meanwhile(self):
        staff = get_user_model().objects.create_superuser(
            username="staff@example.com", email="staff@example.com", password="sawdust-and-glue-42",
        )
        self.client.force_login(staff)
        url = f"/admin/products/product/{self.oak.pk}/change/"
        page = self.client.get(url)  # shows stock 5
        self.assertNotContains(page, 'name="stock"')  # read-only once the product exists
        self.client.logout()
        self.assertEqual(self.order([{"product_id": self.oak.id, "quantity": 3}]).status_code, 201)  # now 2

        self.client.force_login(staff)
        form = {
            "name": "Oak Planks", "slug": "oak-planks", "category": self.oak.category_id,
            "wood_type": "hardwood", "description": "Now with a better description", "price": "125.00",
            "unit": "per board foot", "stock_change": "0",
        }
        self.assertEqual(self.client.post(url, form).status_code, 302)
        self.oak.refresh_from_db()
        self.assertEqual((self.oak.stock, self.oak.description), (2, "Now with a better description"))

        self.assertEqual(self.client.post(url, {**form, "stock_change": "10"}).status_code, 302)
        self.assertEqual(self.stock(self.oak), 12)
        refused = self.client.post(url, {**form, "stock_change": "-13"})
        self.assertEqual(refused.status_code, 200)  # form error, nothing saved
        self.assertContains(refused, "Only 12 in stock")
        self.assertEqual(self.stock(self.oak), 12)

        added = self.client.post("/admin/products/product/add/", {**form, "name": "Ash", "slug": "ash", "stock": "7"})
        self.assertEqual(added.status_code, 302)
        self.assertEqual(Product.objects.get(slug="ash").stock, 7)  # starting stock is set on the add form

    def test_product_list_order_does_not_follow_stock_changes(self):
        before = [p["id"] for p in self.client.get("/api/products/").data]
        self.assertEqual(before, sorted(before))
        self.order([{"product_id": before[0]}])  # updates that product's row
        self.assertEqual([p["id"] for p in self.client.get("/api/products/").data], before)

    def test_stock_cannot_go_negative(self):
        from django.db import IntegrityError, transaction
        with self.assertRaises(IntegrityError), transaction.atomic():
            Product.objects.filter(pk=self.oak.pk).update(stock=-1)


class CurrencyTests(BaseCase):
    def test_species_endpoint(self):
        response = self.client.get("/api/species/")
        self.assertEqual(len(response.data), 10)
        self.assertIn("grain", response.data[0])

    def test_india_detection_accepts_both_zone_names(self):
        ExchangeRateCache.objects.create(pair="USD_INR", rate=Decimal("90"))
        for zone in ("Asia/Kolkata", "Asia/Calcutta"):
            response = self.client.get("/api/location/currency/", HTTP_X_TIMEZONE=zone)
            self.assertEqual(response.data["currency"], "INR")
        response = self.client.get("/api/location/currency/", HTTP_X_TIMEZONE="Europe/Paris")
        self.assertEqual(response.data["currency"], "USD")



class ExchangeRateTests(BaseCase):
    """The rate is stored in the database and refreshed only by a command."""

    def quote_inr(self):
        return self.client.post("/api/orders/quote/", {
            "items": [{"product_id": self.oak.id}], "currency": "INR",
        }, format="json")

    def store_rate(self, rate, age_hours=0):
        row = ExchangeRateCache.objects.create(pair="USD_INR", rate=Decimal(rate))
        ExchangeRateCache.objects.filter(pk=row.pk).update(
            fetched_at=timezone.now() - timedelta(hours=age_hours))

    def test_refresh_command_stores_the_live_rate(self):
        with mock.patch.object(fx, "fetch_live_usd_to_inr_rate", return_value=Decimal("91.500000")):
            call_command("refresh_exchange_rate", stdout=StringIO())
        self.assertEqual(ExchangeRateCache.objects.get(pair="USD_INR").rate, Decimal("91.500000"))

    def test_failed_refresh_fails_loudly_and_keeps_the_stored_rate(self):
        self.store_rate("90", age_hours=500)
        before = ExchangeRateCache.objects.get(pair="USD_INR").fetched_at
        with mock.patch.object(fx, "fetch_live_usd_to_inr_rate", side_effect=ConnectionResetError):
            with self.assertRaises(CommandError):
                call_command("refresh_exchange_rate", stdout=StringIO())
        row = ExchangeRateCache.objects.get(pair="USD_INR")
        self.assertEqual((row.rate, row.fetched_at), (Decimal("90"), before))

    def test_requests_never_fetch_rates(self):
        self.store_rate("90")
        with mock.patch.object(fx, "fetch_live_usd_to_inr_rate", side_effect=AssertionError("network")):
            response = self.quote_inr()
            self.client.get("/api/location/currency/", HTTP_X_COUNTRY_CODE="IN")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["rate"], "90.000000")
        self.assertFalse(response.data["rate_stale"])

    def test_an_old_rate_is_used_but_marked_stale(self):
        self.store_rate("90", age_hours=PricingSettings.load().exchange_rate_max_age_hours + 1)
        response = self.quote_inr()
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["rate_stale"])
        location = self.client.get("/api/location/currency/", HTTP_X_COUNTRY_CODE="IN")
        self.assertEqual(location.data["currency"], "INR")
        self.assertTrue(location.data["rate_stale"])

    def test_without_a_stored_rate_inr_is_unavailable_not_guessed(self):
        response = self.quote_inr()
        self.assertEqual(response.status_code, 400)
        self.assertIn("currency", response.data)
        self.assertEqual(self.order([{"product_id": self.oak.id}], currency="INR").status_code, 400)
        location = self.client.get("/api/location/currency/", HTTP_X_COUNTRY_CODE="IN")
        self.assertEqual(location.data["currency"], "USD")
        self.assertEqual(location.data["unavailable_currency"], "INR")

    def test_usd_needs_no_rate(self):
        response = self.client.post("/api/orders/quote/", {
            "items": [{"product_id": self.oak.id}], "currency": "USD",
        }, format="json")
        self.assertEqual((response.status_code, response.data["rate"], response.data["rate_stale"]), (200, "1", False))


class MoneyTests(SimpleTestCase):
    def test_converts_to_the_cent_half_up(self):
        self.assertEqual(Money(Decimal("33.30"), "USD").convert("INR", Decimal("83.123456")),
                         Money(Decimal("2768.01"), "INR"))
        self.assertEqual(Money(Decimal("0.125"), "USD").rounded().amount, Decimal("0.13"))

    def test_refuses_mixed_currencies_and_floats(self):
        with self.assertRaises(ValueError):
            Money(Decimal("1"), "USD") + Money(Decimal("1"), "INR")
        with self.assertRaises(TypeError):
            Money(1.5, "USD")
        with self.assertRaises(TypeError):
            Money(Decimal("1"), "USD") * 1.5
        with self.assertRaises(ValueError):
            Money(Decimal("1"), "EUR")

    def test_wire_format_uses_strings(self):
        self.assertEqual(Money(Decimal("7"), "INR").as_json(), {"amount": "7.00", "currency": "INR"})


class MoneyOnTheWireTests(BaseCase):
    def setUp(self):
        super().setUp()
        ExchangeRateCache.objects.create(pair="USD_INR", rate=Decimal("90"))

    def test_quote_lines_carry_their_currency(self):
        response = self.client.post("/api/orders/quote/", {"currency": "INR", "items": [{
            "kind": "custom", "species": "walnut",
            "pieces": [{"shape": "rect", "length_ft": 8, "width_in": 6, "thickness_in": 1}],
        }]}, format="json")
        line = response.data["items"][0]
        self.assertEqual(line["unit_price"], {"amount": "5400.00", "currency": "INR"})  # 4 bf * $15 * 90
        self.assertEqual(line["rate_per_board_foot"], {"amount": "1350.00", "currency": "INR"})
        self.assertEqual(line["rate_per_board_foot_usd"], {"amount": "15.00", "currency": "USD"})
        self.assertEqual(response.data["total"]["currency"], "INR")
        self.assertEqual(response.data["tax_rate"], "0.0700")

    def test_catalogue_prices_in_the_requested_currency(self):
        species = self.client.get("/api/species/?currency=INR").data
        walnut = next(s for s in species if s["key"] == "walnut")
        self.assertEqual(walnut["price_per_board_foot"], {"amount": "1350.00", "currency": "INR"})
        product = self.client.get(f"/api/products/{self.oak.id}/").data
        self.assertEqual(product["price"], {"amount": "125.00", "currency": "USD"})
        self.assertEqual(self.client.get("/api/products/?currency=EUR").status_code, 400)

    def test_inr_catalogue_without_a_rate_is_refused(self):
        ExchangeRateCache.objects.all().delete()
        self.assertEqual(self.client.get("/api/species/?currency=INR").status_code, 400)

    def test_orders_saved_before_money_objects_still_read(self):
        order = OrderSnapshot.objects.create(
            payload={"items": [{"kind": "product", "name": "Old", "quantity": 1,
                                "unit_price": "10.00", "line_total": "10.00"}]},
            subtotal=Decimal("10.00"), shipping=Decimal("18.00"), tax=Decimal("0.70"),
            total=Decimal("28.70"), currency="USD",
        )
        data = self.client.get(f"/api/orders/{order.reference}/").data
        self.assertEqual(data["items"][0]["line_total"], {"amount": "10.00", "currency": "USD"})
        self.assertEqual(data["total"], {"amount": "28.70", "currency": "USD"})


class SettingsFromEnvironmentTests(SimpleTestCase):
    """Settings are read once at import, so load them in a fresh interpreter."""

    SCRIPT = (
        "import json, django; from django.conf import settings; django.setup(); "
        "print(json.dumps({'debug': settings.DEBUG, 'ssl': settings.SECURE_SSL_REDIRECT, "
        "'hsts': settings.SECURE_HSTS_SECONDS, 'cookie': settings.SESSION_COOKIE_SECURE, "
        "'db': settings.DATABASES['default']['ENGINE'], 'csrf': settings.CSRF_TRUSTED_ORIGINS, "
        "'cookie_domain': settings.SESSION_COOKIE_DOMAIN, "
        "'cache': settings.CACHES['default']['BACKEND'], 'hosts': settings.ALLOWED_HOSTS, "
        "'static': settings.STORAGES['staticfiles']['BACKEND'], "
        "'proxies': settings.REST_FRAMEWORK['NUM_PROXIES']}))"
    )

    def load(self, **env):
        # Real environment variables beat backend/.env, so these override it.
        full_env = {**os.environ, "DJANGO_SETTINGS_MODULE": "timber_backend.settings", **env}
        return subprocess.run(
            [sys.executable, "-c", self.SCRIPT],
            cwd=Path(__file__).resolve().parent.parent,
            env=full_env, capture_output=True, text=True, timeout=60,
        )

    def test_production_refuses_to_start_without_secret_key(self):
        result = self.load(DJANGO_DEBUG="False", DJANGO_SECRET_KEY="")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("DJANGO_SECRET_KEY must be set", result.stderr)

    def test_production_turns_on_https_settings_and_reads_database_url(self):
        result = self.load(
            DJANGO_DEBUG="False",
            DJANGO_SECRET_KEY="test-only-not-a-real-key-" + "x" * 40,
            DATABASE_URL="postgres://u:p@db.example.com:5432/timber",
            CSRF_TRUSTED_ORIGINS="https://api.example.com",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        loaded = json.loads(result.stdout)
        self.assertFalse(loaded["debug"])
        self.assertTrue(loaded["ssl"])
        self.assertTrue(loaded["cookie"])
        self.assertGreater(loaded["hsts"], 0)
        self.assertEqual(loaded["db"], "django.db.backends.postgresql")
        self.assertEqual(loaded["csrf"], ["https://api.example.com"])

    def test_frontend_on_a_subdomain(self):
        result = self.load(
            DJANGO_DEBUG="False",
            DJANGO_SECRET_KEY="test-only-not-a-real-key-" + "x" * 40,
            FRONTEND_URL="https://timber.vercel.app/",
            CSRF_TRUSTED_ORIGINS="",
            CACHE_BACKEND="db",
            NUM_PROXIES="2",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        loaded = json.loads(result.stdout)
        self.assertEqual(loaded["csrf"], ["https://timber.vercel.app"])  # defaults to the frontend's origin
        self.assertIsNone(loaded["cookie_domain"])  # host-only: the cookie stays on the frontend's host
        self.assertTrue(loaded["cookie"])
        self.assertEqual(loaded["cache"], "django.core.cache.backends.db.DatabaseCache")
        self.assertEqual(loaded["proxies"], 2)

    def test_email_backend_follows_the_environment(self):
        script = "import django; from django.conf import settings; django.setup(); print(settings.EMAIL_BACKEND)"
        def backend(**env):
            full_env = {**os.environ, "DJANGO_SETTINGS_MODULE": "timber_backend.settings", "DJANGO_DEBUG": "True",
                        "RESEND_API_KEY": "", "EMAIL_HOST": "", **env}
            return subprocess.run([sys.executable, "-c", script], cwd=Path(__file__).resolve().parent.parent,
                                  env=full_env, capture_output=True, text=True, timeout=60, check=True).stdout.strip()
        self.assertEqual(backend(RESEND_API_KEY="re_x", EMAIL_HOST="smtp.example.com"),
                         "anymail.backends.resend.EmailBackend")
        self.assertEqual(backend(EMAIL_HOST="smtp.example.com"), "django.core.mail.backends.smtp.EmailBackend")
        self.assertEqual(backend(), "django.core.mail.backends.console.EmailBackend")

    def test_render_host_is_allowed_and_static_files_are_hashed(self):
        result = self.load(
            DJANGO_DEBUG="False",
            DJANGO_SECRET_KEY="test-only-not-a-real-key-" + "x" * 40,
            DJANGO_ALLOWED_HOSTS="timber.vercel.app",
            RENDER_EXTERNAL_HOSTNAME="timber-api.onrender.com",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        loaded = json.loads(result.stdout)
        self.assertEqual(loaded["hosts"], ["timber.vercel.app", "timber-api.onrender.com"])
        self.assertEqual(loaded["static"], "whitenoise.storage.CompressedManifestStaticFilesStorage")

    def test_development_boots_without_secret_key(self):
        result = self.load(DJANGO_DEBUG="True", DJANGO_SECRET_KEY="", DATABASE_URL="")
        self.assertEqual(result.returncode, 0, result.stderr)
        loaded = json.loads(result.stdout)
        self.assertFalse(loaded["ssl"])
        self.assertEqual(loaded["db"], "django.db.backends.sqlite3")
