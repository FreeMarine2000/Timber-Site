import logging

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.template.loader import render_to_string

logger = logging.getLogger(__name__)

CURRENCY_SYMBOLS = {"USD": "$", "INR": "₹"}


def send_order_received_email(order):
    """Email the customer (and optionally the shop) that an order arrived.

    Never raises: a mail outage must not lose an order that is already saved.
    Returns True when the message was handed to the mail backend.
    """
    if not order.email:
        return False
    payload = order.payload if isinstance(order.payload, dict) else {}
    context = {
        "order": order,
        "items": payload.get("items", []),
        "symbol": CURRENCY_SYMBOLS.get(order.currency, ""),
        "site_name": settings.SITE_NAME,
        "order_url": f"{settings.FRONTEND_URL}/order-confirmation?ref={order.reference}",
    }
    try:
        message = EmailMultiAlternatives(
            subject=f"{settings.SITE_NAME}: we received your order {str(order.reference)[:8].upper()}",
            body=render_to_string("emails/order_received.txt", context),
            from_email=settings.DEFAULT_FROM_EMAIL,
            to=[order.email],
            bcc=[settings.ORDER_NOTIFY_EMAIL] if settings.ORDER_NOTIFY_EMAIL else None,
        )
        message.attach_alternative(render_to_string("emails/order_received.html", context), "text/html")
        message.send()
        return True
    except Exception:
        logger.exception("Could not send order email for %s", order.reference)
        return False


def send_account_email(user, subject, template, link, **extra):
    """Email an account holder a link (password reset, email verification).

    Never raises; returns True when the message was handed to the mail backend.
    """
    context = {
        "name": user.first_name or user.email,
        "site_name": settings.SITE_NAME,
        "link": link,
        **extra,
    }
    try:
        message = EmailMultiAlternatives(
            subject=f"{settings.SITE_NAME}: {subject}",
            body=render_to_string(f"emails/{template}.txt", context),
            from_email=settings.DEFAULT_FROM_EMAIL,
            to=[user.email],
        )
        message.attach_alternative(render_to_string(f"emails/{template}.html", context), "text/html")
        message.send()
        return True
    except Exception:
        logger.exception("Could not send %s email to user %s", template, user.pk)
        return False
